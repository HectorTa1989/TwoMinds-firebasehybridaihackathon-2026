import type { Classified } from '../core/errors.js';
import type { Extraction, QuestionsResult, Transcript } from '../core/schema.js';

export type ImageMime = 'image/jpeg' | 'image/png';

export interface RetryNotice {
  /** The attempt that just failed. */
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  /** Date.now() when the notice was issued, so the UI can count down. */
  at: number;
}

/** Pass A: on-device only. */
export type PassAState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; value: Extraction; dropped: number; callId: number }
  | { status: 'error'; error: Classified }
  /** The person chose to continue with the cloud model alone. */
  | { status: 'skipped' };

/** Pass B: cloud only, and only after the person tapped Send on the consent sheet. */
export type PassBState =
  | { status: 'idle' }
  | { status: 'running'; retry: RetryNotice | null }
  /** Offline: the second opinion waits until the device is back online and the person consents. */
  | { status: 'pending' }
  | { status: 'done'; value: Extraction; dropped: number; sent: 'image' | 'text'; callId: number }
  | { status: 'error'; error: Classified }
  /** Remote Config kill switch. */
  | { status: 'off' };

export interface PageState {
  index: number;
  mime: ImageMime;
  width: number;
  height: number;
  /** The exact bitmap both models read. Held in memory only; never stored. */
  base64: string;
  /** Decoded size in bytes. */
  byteSize: number;
  previewUrl: string;
  a: PassAState;
  b: PassBState;
  /** Set only if the person chose to send redacted text instead of the image. */
  transcript: Transcript | null;
}

export type QuestionsState =
  | { status: 'idle' }
  | { status: 'running'; where: 'cloud' | 'device'; retry: RetryNotice | null }
  | { status: 'done'; where: 'cloud' | 'device'; value: QuestionsResult; callId: number }
  | { status: 'error'; where: 'cloud' | 'device'; error: Classified };

export type SaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved'; id: string }
  | { status: 'error'; message: string };

export interface DocState {
  phase: 'empty' | 'rasterizing' | 'reading' | 'ready';
  fileKind: 'image' | 'pdf' | null;
  /** Pages in the file, which can be more than were loaded. */
  totalPages: number;
  /** How many pages were cut off by the page limit. */
  skippedPages: number;
  pages: PageState[];
  /** The person chose to read with the cloud model alone: nothing is verified by a second model. */
  cloudOnly: boolean;
  questions: QuestionsState;
  /** Set when the file itself could not be read. */
  loadError: Classified | null;
  saved: SaveState;
  /** Increments whenever a new document replaces the old one, so stale async work can be ignored. */
  epoch: number;
}

export const emptyDoc = (epoch = 0): DocState => ({
  phase: 'empty',
  fileKind: null,
  totalPages: 0,
  skippedPages: 0,
  pages: [],
  cloudOnly: false,
  questions: { status: 'idle' },
  loadError: null,
  saved: { status: 'idle' },
  epoch,
});

export type SendMode = 'image' | 'text';

/** Exactly what one page sends to the cloud. */
export interface PagePayload {
  pageIndex: number;
  mode: SendMode;
  image: { base64: string; mimeType: ImageMime; bytes: number } | null;
  /** The transcript as it will be sent (redacted when the toggle is on). */
  text: string | null;
  /** The complete prompt text that will be sent alongside the image, or containing the text. */
  prompt: string;
  /** Estimate of the request payload. */
  bytesOut: number;
}

export interface PassBPlan {
  kind: 'pass-b';
  pages: PagePayload[];
  totalBytes: number;
  model: string;
  promptVersion: string;
  /** Plain-words description of what was hidden, or null when no redaction ran. */
  redactions: string | null;
}

export interface QuestionsPlan {
  kind: 'questions';
  /** The complete prompt text, including the digest. */
  prompt: string;
  digest: string;
  bytesOut: number;
  model: string;
  redactions: string | null;
}
