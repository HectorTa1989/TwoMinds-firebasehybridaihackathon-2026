/**
 * DEVELOPMENT ONLY. This module is imported only behind `import.meta.env.DEV` and `?mock=1`, so
 * it is absent from production builds (the build check greps for it). It exists so every screen
 * of the app, including the degraded ones, can be looked at without a model or a network.
 *
 * Everything here is scripted test data. It is never presented as real model output: the page
 * carries a banner for as long as the mock is on.
 */
import type { DeviceAvailability } from '../ai/device.js';
import type { ModelBackend, ModelHandle, Where } from '../ai/router.js';
import type { SchemaKey } from '../ai/schemas.js';
import type { AppContext, MockControls } from '../ui/context.js';
import { h } from '../ui/dom.js';
import './mock.css';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function extraction(where: Where): string {
  const device = where === 'device';
  return JSON.stringify({
    documentType: 'medical_bill',
    parties: ['Riverside Medical Center', 'Alex Sample'],
    amounts: [
      { label: 'Patient responsibility', value: device ? 1245 : 1215, currency: 'USD', evidence: device ? 'Patient responsibility $1,245.00' : 'Patient responsibility $1,215.00' },
      { label: 'Lab panel', value: 45, currency: 'USD', evidence: 'Lab panel (CPT 80053) $45.00' },
      ...(device ? [{ label: 'Lab panel', value: 45, currency: 'USD', evidence: 'Lab panel (CPT 80053) $45.00' }] : []),
      { label: 'Insurance adjustment', value: 310, currency: 'USD', evidence: 'Ins. adj. -$310.00' },
    ],
    dates: [
      { label: 'Date of service', isoDate: device ? '2026-03-04' : '2026-04-03', evidence: 'Service date 03/04/2026' },
      { label: 'Payment due', isoDate: '2026-12-01', evidence: 'Pay by 12/01/2026' },
    ],
    obligations: ['Pay the patient responsibility by December 1, 2026'],
    redFlags: [
      { type: 'unreadable_text', evidence: 'Patient responsibility $1,2?5.00' },
      ...(device ? [] : [{ type: 'late_fee' as const, evidence: 'A 1.5% monthly fee applies after the due date' }]),
    ],
    plainSummary: 'A hospital statement for lab work. It lists what the insurer adjusted and what you are asked to pay by December 1.',
  });
}

export function createMock(): {
  backend: ModelBackend;
  controls: MockControls;
  panel: (ctx: AppContext) => HTMLElement;
  checkDevice: () => Promise<DeviceAvailability>;
  prepare: (onProgress: (f: number) => void, set: (a: DeviceAvailability) => void) => Promise<void>;
} {
  const controls: MockControls = { failCloud: 'none', device: 'available' };

  const backend: ModelBackend = {
    model(where, schema: SchemaKey): ModelHandle {
      return {
        async generate() {
          await wait(where === 'device' ? 700 : 1100);
          if (where === 'device' && controls.device !== 'available') throw new Error('The on-device model is not available');
          if (where === 'cloud') {
            if (controls.failCloud === 'quota') throw { message: '429 quota exceeded for this project' };
            if (controls.failCloud === 'server') throw { message: '[503 ] The model is overloaded' };
            if (controls.failCloud === 'appcheck') throw { message: 'App Check token is invalid' };
          }
          if (schema === 'transcript') {
            return {
              source: where,
              text: JSON.stringify({
                transcript: 'Riverside Medical Center\nStatement for Alex Sample\n123 Elm Street, Springfield, IL 62704\nAccount 0012345678\nLab panel $45.00\nPatient responsibility $1,245.00\nPay by 12/01/2026',
                sensitive: [{ text: 'Alex Sample', kind: 'name' }, { text: '123 Elm Street', kind: 'address' }],
              }),
            };
          }
          if (schema === 'questions') {
            return {
              source: where,
              text: JSON.stringify({
                questions: [
                  { question: 'Which figure is the amount I owe: $1,245.00 or $1,215.00?', why: 'The two readings of that line differ.' },
                  { question: 'Is the lab panel on this statement charged once or twice?', why: 'One reading lists it twice.' },
                  { question: 'Is the date of service March 4 or April 3?', why: 'The two readings swap day and month.' },
                ],
                summary: 'This statement is for lab work at Riverside Medical Center.\n\nTwo figures and one date were read differently. Worth double-checking: the amount owed, whether the lab panel appears twice, and the date of service.',
              }),
            };
          }
          return { source: where, text: extraction(where) };
        },
      };
    },
    async prepareDevice() {
      await wait(10);
    },
  };

  return {
    backend,
    controls,
    checkDevice: async () => controls.device,
    async prepare(onProgress, set) {
      for (let i = 1; i <= 10; i += 1) {
        await wait(180);
        onProgress(i / 10);
      }
      controls.device = 'available';
      set('available');
    },
    panel(ctx) {
      const select = <T extends string>(label: string, value: T, options: Array<[T, string]>, onChange: (v: T) => void) => {
        const s = h('select', {}, ...options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
        s.addEventListener('change', () => onChange((s as HTMLSelectElement).value as T));
        return h('label', { class: 'mock-field' }, label, s);
      };
      return h(
        'div',
        { class: 'mock-banner', role: 'note' },
        h('strong', {}, 'MOCK MODE.'),
        ' Model answers here are scripted test data, not real model output. This panel exists only in development builds.',
        h(
          'div',
          { class: 'row' },
          select('On-device model', controls.device, [['available', 'Ready'], ['downloadable', 'Not downloaded'], ['downloading', 'Downloading'], ['unavailable', 'Cannot run here'], ['unsupported', 'No Prompt API']], (v) => {
            controls.device = v;
            void ctx.refreshDevice();
          }),
          select('Cloud', controls.failCloud, [['none', 'Works'], ['quota', 'Quota error'], ['server', 'Server error'], ['appcheck', 'App Check rejection']], (v) => {
            controls.failCloud = v;
          }),
        ),
      );
    },
  };
}
