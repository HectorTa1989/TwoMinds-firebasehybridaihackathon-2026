import { AppError, classifyError, type Classified } from '../core/errors.js';
import { buildDigest, digestJson } from '../core/digest.js';
import { estimateBytesOut, decodedSize } from '../core/payload.js';
import { extractionPrompt, questionsPrompt, TRANSCRIPT_PROMPT } from '../core/prompts.js';
import type { Settings } from '../core/rc.js';
import { reconcileDocument, type DocumentReconciliation } from '../core/reconcile.js';
import { describeRedactions, Redactor, type RedactSpan } from '../core/redact.js';
import { serializeAnalysis, type SaveInput } from '../core/save.js';
import { parseExtraction, parseQuestions, parseTranscript, type DocumentType, type Extraction } from '../core/schema.js';
import { mapExtractionText, mapQuestionsText } from '../core/strings.js';
import type { Router } from '../ai/router.js';
import { createStore, type Store } from './store.js';
import {
  emptyDoc,
  type DocState,
  type ImageMime,
  type PagePayload,
  type PageState,
  type PassBPlan,
  type QuestionsPlan,
  type RetryNotice,
  type SendMode,
} from './types.js';

/** A rectangle over a page, in fractions of its width and height. */
export interface CoverBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PageInput {
  mime: ImageMime;
  width: number;
  height: number;
  base64: string;
  previewUrl: string;
}

export interface SessionDeps {
  router: Router;
  settings: () => Settings;
  online: () => boolean;
  deviceReady: () => boolean;
  /** Re-encodes a page with the boxes painted over it. */
  cover: (page: PageState, boxes: CoverBox[]) => Promise<{ base64: string; mimeType: ImageMime }>;
}

export interface PlanOptions {
  mode: SendMode;
  /** Text mode only: hide names, addresses and ID-like numbers. */
  redact: boolean;
  /** Image mode only. */
  covers?: Record<number, CoverBox[]>;
}

export const MAX_PAGES = 12;

const HARD_STOP = new Set(['appcheck', 'not-enabled', 'killed']);

/**
 * Everything that happens to a document, in order, with no knowledge of the DOM.
 *
 * Pass A runs on this device as soon as a page is ready. Pass B only ever runs from a plan the
 * person has seen and approved: `buildPassBPlan` produces the exact payloads, and `runPassB`
 * refuses any plan it did not build. Nothing here sends anything on its own.
 */
export class Session {
  readonly store: Store<DocState> = createStore(emptyDoc());
  private prepared: { plan: PassBPlan; redactor: Redactor | null } | null = null;
  private preparedQuestions: { plan: QuestionsPlan; redactor: Redactor | null; where: 'cloud' | 'device' } | null = null;
  private approved: { plan: PassBPlan; redactor: Redactor | null } | null = null;

  constructor(private readonly deps: SessionDeps) {}

  private get doc(): DocState {
    return this.store.get();
  }

  private page(i: number): PageState {
    const p = this.doc.pages[i];
    if (!p) throw new AppError('unknown', `No page ${i + 1}.`);
    return p;
  }

  // ---- loading ------------------------------------------------------------------------------

  /** Starts a new document and invalidates anything still running for the old one. */
  begin(kind: 'image' | 'pdf', totalPages: number): void {
    const epoch = this.doc.epoch + 1;
    for (const p of this.doc.pages) if (p.previewUrl.startsWith('blob:')) URL.revokeObjectURL(p.previewUrl);
    this.prepared = null;
    this.approved = null;
    this.preparedQuestions = null;
    this.store.replace({
      ...emptyDoc(epoch),
      phase: 'rasterizing',
      fileKind: kind,
      totalPages,
      skippedPages: Math.max(0, totalPages - MAX_PAGES),
    });
  }

  reset(): void {
    this.begin('image', 0);
    this.store.update((d) => {
      d.phase = 'empty';
      d.fileKind = null;
    });
  }

  fail(error: Classified): void {
    this.store.update((d) => {
      d.phase = 'empty';
      d.loadError = error;
    });
  }

  get epoch(): number {
    return this.doc.epoch;
  }

  /**
   * Adds the next page and, if the on-device model is ready and the person has not chosen the
   * cloud alone, reads it on this device before returning. Loading one page at a time keeps the
   * on-device context small.
   */
  async addPage(input: PageInput): Promise<number> {
    const epoch = this.doc.epoch;
    let index = -1;
    this.store.update((d) => {
      index = d.pages.length;
      d.pages.push({
        index,
        mime: input.mime,
        width: input.width,
        height: input.height,
        base64: input.base64,
        byteSize: decodedSize(input.base64),
        previewUrl: input.previewUrl,
        a: d.cloudOnly ? { status: 'skipped' } : { status: 'idle' },
        b: { status: 'idle' },
        transcript: null,
      });
      d.phase = 'reading';
    });
    if (!this.doc.cloudOnly && this.deps.deviceReady()) await this.readPage(index, epoch);
    return index;
  }

  finishLoading(): void {
    this.store.update((d) => {
      if (d.phase === 'reading' || d.phase === 'rasterizing') d.phase = 'ready';
    });
    this.markPendingIfOffline();
  }

  // ---- Pass A: on-device only ---------------------------------------------------------------

  /**
   * Reads one page on this device. A page that is already being read is not read again: the
   * second caller waits for the first. (The page list changes while loading, and the app starts
   * reading from a store subscription, so two callers can arrive for the same page.)
   */
  readPage(i: number, epoch = this.doc.epoch): Promise<void> {
    const key = `${epoch}:${i}`;
    const running = this.reading.get(key);
    if (running) return running;
    let done!: () => void;
    const gate = new Promise<void>((resolve) => (done = resolve));
    this.reading.set(key, gate);
    return this.readPageNow(i, epoch).finally(() => {
      this.reading.delete(key);
      done();
    });
  }

  private readonly reading = new Map<string, Promise<void>>();

  private async readPageNow(i: number, epoch: number): Promise<void> {
    const page = this.page(i);
    const st = this.deps.settings();
    this.store.update(() => {
      page.a = { status: 'running' };
    });
    try {
      const { text, record } = await this.deps.router.run({
        kind: 'pass-a',
        where: 'device',
        label: `Pass A · page ${i + 1}`,
        schema: 'extraction',
        prompt: extractionPrompt(st.promptVersion, { mode: 'image', page: i + 1, pages: Math.max(this.doc.totalPages, this.doc.pages.length) }),
        image: { base64: page.base64, mimeType: page.mime },
        cloudModel: st.cloudModel,
        cloudEnabled: st.cloudPassEnabled,
      });
      const parsed = parseExtraction(text);
      if (!parsed.ok) throw new AppError('bad-output', parsed.error);
      if (epoch !== this.doc.epoch) return;
      this.store.update(() => {
        page.a = { status: 'done', value: parsed.value, dropped: parsed.dropped, callId: record.id };
      });
    } catch (e) {
      if (epoch !== this.doc.epoch) return;
      const error = classifyError(e);
      this.store.update(() => {
        page.a = { status: 'error', error };
      });
    }
  }

  /** Reads every page that has not been read on this device yet, one at a time. */
  async readAll(): Promise<void> {
    const epoch = this.doc.epoch;
    this.store.update((d) => {
      d.cloudOnly = false;
    });
    for (const p of [...this.doc.pages]) {
      if (epoch !== this.doc.epoch) return;
      if (p.a.status !== 'done') await this.readPage(p.index, epoch);
    }
    this.markPendingIfOffline();
  }

  /** The person chose to continue without the on-device model. Pass B then carries the "unverified" badge. */
  chooseCloudOnly(): void {
    this.store.update((d) => {
      d.cloudOnly = true;
      for (const p of d.pages) if (p.a.status !== 'done') p.a = { status: 'skipped' };
    });
  }

  /** With Pass A done and no network, the second opinion is shown as pending instead of as an error. */
  markPendingIfOffline(): void {
    if (this.deps.online() || !this.deps.settings().cloudPassEnabled) return;
    this.store.update((d) => {
      for (const p of d.pages) if (p.a.status === 'done' && p.b.status === 'idle') p.b = { status: 'pending' };
    });
  }

  // ---- Pass B: cloud only, from an approved plan --------------------------------------------

  private async transcribe(page: PageState): Promise<void> {
    const st = this.deps.settings();
    const { text } = await this.deps.router.run({
      kind: 'transcript',
      where: 'device',
      label: `Transcript · page ${page.index + 1}`,
      schema: 'transcript',
      prompt: TRANSCRIPT_PROMPT,
      image: { base64: page.base64, mimeType: page.mime },
      cloudModel: st.cloudModel,
      cloudEnabled: st.cloudPassEnabled,
    });
    const parsed = parseTranscript(text);
    if (!parsed.ok) throw new AppError('bad-output', parsed.error);
    this.store.update(() => {
      page.transcript = parsed.value;
    });
  }

  /**
   * Builds the exact payloads for the consent sheet. In text mode this runs an on-device
   * transcription first (0 bytes leave the device). The plan holds the final strings and the final
   * image bytes, so what the person approves is what is sent.
   */
  async buildPassBPlan(opts: PlanOptions): Promise<PassBPlan> {
    const st = this.deps.settings();
    const pages = this.doc.pages;
    const total = Math.max(this.doc.totalPages, pages.length);
    const payloads: PagePayload[] = [];
    let redactor: Redactor | null = null;

    if (opts.mode === 'text') {
      for (const p of pages) if (!p.transcript) await this.transcribe(p);
      const spans: RedactSpan[] = [];
      for (const p of pages) {
        for (const s of p.transcript?.sensitive ?? []) spans.push({ text: s.text, kind: s.kind });
        if (p.a.status === 'done') for (const n of p.a.value.parties) spans.push({ text: n, kind: 'party' });
      }
      redactor = opts.redact ? new Redactor(spans) : null;
      for (const p of pages) {
        const raw = p.transcript?.text ?? '';
        const text = redactor ? redactor.apply(raw) : raw;
        const prompt = extractionPrompt(st.promptVersion, { mode: 'text', page: p.index + 1, pages: total, transcript: text });
        payloads.push({ pageIndex: p.index, mode: 'text', image: null, text, prompt, bytesOut: estimateBytesOut([prompt], []) });
      }
    } else {
      for (const p of pages) {
        const boxes = opts.covers?.[p.index] ?? [];
        const img = boxes.length ? await this.deps.cover(p, boxes) : { base64: p.base64, mimeType: p.mime };
        const prompt = extractionPrompt(st.promptVersion, { mode: 'image', page: p.index + 1, pages: total });
        payloads.push({
          pageIndex: p.index,
          mode: 'image',
          image: { base64: img.base64, mimeType: img.mimeType, bytes: decodedSize(img.base64) },
          text: null,
          prompt,
          bytesOut: estimateBytesOut([prompt], [img.base64]),
        });
      }
    }

    const plan: PassBPlan = {
      kind: 'pass-b',
      pages: payloads,
      totalBytes: payloads.reduce((n, x) => n + x.bytesOut, 0),
      model: st.cloudModel,
      promptVersion: st.promptVersion,
      redactions: redactor ? describeRedactions(redactor.counts) : null,
    };
    this.prepared = { plan, redactor };
    return plan;
  }

  /** Sends an approved plan, one page at a time. Calling this is the person's tap on Send. */
  async runPassB(plan: PassBPlan, only?: number[]): Promise<void> {
    if (!this.prepared || this.prepared.plan !== plan) {
      throw new AppError('unknown', 'This plan was not shown to the person. Nothing was sent.');
    }
    const epoch = this.doc.epoch;
    const { redactor } = this.prepared;
    this.approved = this.prepared;
    const st = this.deps.settings();
    const targets = plan.pages.filter((p) => !only || only.includes(p.pageIndex));

    if (!st.cloudPassEnabled) {
      this.store.update((d) => {
        for (const t of targets) d.pages[t.pageIndex]!.b = { status: 'off' };
      });
      return;
    }

    let stop: Classified | null = null;
    for (const payload of targets) {
      if (epoch !== this.doc.epoch) return;
      const page = this.page(payload.pageIndex);
      if (stop) {
        const hard = stop;
        this.store.update(() => {
          page.b = hard.kind === 'killed' ? { status: 'off' } : hard.kind === 'offline' ? { status: 'pending' } : { status: 'error', error: hard };
        });
        continue;
      }
      this.store.update(() => {
        page.b = { status: 'running', retry: null };
      });
      try {
        const { text, record } = await this.deps.router.run({
          kind: 'pass-b',
          where: 'cloud',
          label: `Pass B · page ${payload.pageIndex + 1}`,
          schema: 'extraction',
          prompt: payload.prompt,
          image: payload.image ? { base64: payload.image.base64, mimeType: payload.image.mimeType } : undefined,
          cloudModel: plan.model,
          cloudEnabled: st.cloudPassEnabled,
          onRetry: (info) => {
            const retry: RetryNotice = { attempt: info.attempt, maxAttempts: info.maxAttempts, delayMs: info.delayMs, at: Date.now() };
            this.store.update(() => {
              if (page.b.status === 'running') page.b = { status: 'running', retry };
            });
          },
        });
        const parsed = parseExtraction(text);
        if (!parsed.ok) throw new AppError('bad-output', parsed.error);
        if (epoch !== this.doc.epoch) return;
        const value = redactor ? mapExtractionText(parsed.value, (s) => redactor.restore(s)) : parsed.value;
        this.store.update(() => {
          page.b = { status: 'done', value, dropped: parsed.dropped, sent: payload.mode, callId: record.id };
        });
      } catch (e) {
        if (epoch !== this.doc.epoch) return;
        const error = classifyError(e);
        this.store.update(() => {
          page.b = error.kind === 'offline' ? { status: 'pending' } : error.kind === 'killed' ? { status: 'off' } : { status: 'error', error };
        });
        if (HARD_STOP.has(error.kind)) stop = error;
        if (error.kind === 'offline') stop = error;
      }
    }
  }

  /** Re-sends the pages that failed, with exactly the payload the person already approved. */
  async retryPassB(): Promise<void> {
    if (!this.approved) throw new AppError('unknown', 'There is no approved request to retry.');
    const failed = this.doc.pages.filter((p) => p.b.status === 'error').map((p) => p.index);
    if (!failed.length) return;
    this.prepared = this.approved;
    await this.runPassB(this.approved.plan, failed);
  }

  // ---- derived -------------------------------------------------------------------------------

  reconciliation(): DocumentReconciliation | null {
    const d = this.doc;
    if (!d.pages.some((p) => p.a.status === 'done' && p.b.status === 'done')) return null;
    return reconcileDocument(
      d.pages.map((p) => ({ device: p.a.status === 'done' ? p.a.value : null, cloud: p.b.status === 'done' ? p.b.value : null })),
      { tolerance: this.deps.settings().disagreementTolerance },
    );
  }

  documentType(): DocumentType {
    for (const p of this.doc.pages) {
      if (p.a.status === 'done') return p.a.value.documentType;
      if (p.b.status === 'done') return p.b.value.documentType;
    }
    return 'other';
  }

  // ---- call 2: questions and summary ---------------------------------------------------------

  private partySpans(): RedactSpan[] {
    const spans: RedactSpan[] = [];
    for (const p of this.doc.pages) {
      for (const s of p.transcript?.sensitive ?? []) spans.push({ text: s.text, kind: s.kind });
      for (const e of [p.a.status === 'done' ? p.a.value : null, p.b.status === 'done' ? p.b.value : null]) {
        for (const n of e?.parties ?? []) spans.push({ text: n, kind: 'party' });
      }
    }
    return spans;
  }

  /** The exact text the questions call would send. `where: 'device'` never redacts, since nothing leaves. */
  planQuestions(opts: { redact: boolean; where: 'cloud' | 'device' }): QuestionsPlan {
    const rec = this.reconciliation();
    if (!rec) throw new AppError('unknown', 'Run the second opinion first.');
    const st = this.deps.settings();
    const redactor = opts.where === 'cloud' && opts.redact ? new Redactor(this.partySpans()) : null;
    const type = this.documentType();
    const digest = digestJson(buildDigest(type, rec, redactor ?? undefined));
    const prompt = questionsPrompt(st.promptVersion, type, digest);
    const plan: QuestionsPlan = {
      kind: 'questions',
      prompt,
      digest,
      bytesOut: opts.where === 'cloud' ? estimateBytesOut([prompt], []) : 0,
      model: st.cloudModel,
      redactions: redactor ? describeRedactions(redactor.counts) : null,
    };
    this.preparedQuestions = { plan, redactor, where: opts.where };
    return plan;
  }

  async runQuestions(plan: QuestionsPlan, where: 'cloud' | 'device'): Promise<void> {
    if (!this.preparedQuestions || this.preparedQuestions.plan !== plan || this.preparedQuestions.where !== where) {
      throw new AppError('unknown', 'This request was not shown to the person. Nothing was sent.');
    }
    const epoch = this.doc.epoch;
    const { redactor } = this.preparedQuestions;
    const st = this.deps.settings();
    this.store.update((d) => {
      d.questions = { status: 'running', where, retry: null };
    });
    try {
      const { text, record } = await this.deps.router.run({
        kind: 'questions',
        where,
        label: where === 'cloud' ? 'Questions · cloud' : 'Questions · on this device',
        schema: 'questions',
        prompt: plan.prompt,
        cloudModel: plan.model,
        cloudEnabled: st.cloudPassEnabled,
        onRetry: (info) => {
          const retry: RetryNotice = { attempt: info.attempt, maxAttempts: info.maxAttempts, delayMs: info.delayMs, at: Date.now() };
          this.store.update((d) => {
            if (d.questions.status === 'running') d.questions = { status: 'running', where, retry };
          });
        },
      });
      const parsed = parseQuestions(text);
      if (!parsed.ok) throw new AppError('bad-output', parsed.error);
      if (epoch !== this.doc.epoch) return;
      const value = redactor ? mapQuestionsText(parsed.value, (s) => redactor.restore(s)) : parsed.value;
      this.store.update((d) => {
        d.questions = { status: 'done', where, value, callId: record.id };
      });
    } catch (e) {
      if (epoch !== this.doc.epoch) return;
      const error = classifyError(e);
      this.store.update((d) => {
        d.questions = { status: 'error', where, error };
      });
    }
  }

  // ---- saving --------------------------------------------------------------------------------

  /** Null until every page has an on-device reading. */
  saveInput(redact: boolean): SaveInput | null {
    const d = this.doc;
    if (!d.pages.length || d.pages.some((p) => p.a.status !== 'done')) return null;
    const st = this.deps.settings();
    return {
      pages: d.pages.map((p) => ({
        device: (p.a as { value: Extraction }).value,
        cloud: p.b.status === 'done' ? p.b.value : null,
      })),
      promptVersion: st.promptVersion,
      cloudModel: d.pages.some((p) => p.b.status === 'done') ? st.cloudModel : null,
      tolerance: st.disagreementTolerance,
      questions: d.questions.status === 'done' ? d.questions.value : null,
      redact,
    };
  }

  /** Validates what would be stored, without storing it. The save button uses this to explain itself. */
  canSave(): { ok: true } | { ok: false; reason: string } {
    const d = this.doc;
    if (!d.pages.length) return { ok: false, reason: 'There is nothing to save yet.' };
    if (d.pages.some((p) => p.a.status !== 'done')) {
      return { ok: false, reason: 'Saving needs every page read on this device first.' };
    }
    try {
      const input = this.saveInput(false)!;
      serializeAnalysis(input);
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: e instanceof Error ? e.message : 'This analysis cannot be saved.' };
    }
  }
}
