/** What the browser says about the built-in model. `unsupported` means there is no Prompt API at all. */
export type DeviceAvailability = 'unsupported' | 'unavailable' | 'downloadable' | 'downloading' | 'available' | 'unknown';

interface LanguageModelStatic {
  availability(options?: unknown): Promise<string>;
}

export interface DeviceCreateOptions {
  expectedInputs: Array<{ type: 'text' | 'image'; languages?: string[] }>;
  expectedOutputs: Array<{ type: 'text'; languages: string[] }>;
}

/** The options TwoMinds creates its session with: text in and out, plus an image when the call carries a page. */
export const deviceCreateOptions = (withImage: boolean): DeviceCreateOptions => ({
  expectedInputs: withImage ? [{ type: 'text', languages: ['en'] }, { type: 'image' }] : [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
});

export function hasPromptApi(): boolean {
  return typeof (globalThis as { LanguageModel?: unknown }).LanguageModel !== 'undefined';
}

export async function checkDevice(): Promise<DeviceAvailability> {
  const lm = (globalThis as { LanguageModel?: LanguageModelStatic }).LanguageModel;
  if (!lm || typeof lm.availability !== 'function') return 'unsupported';
  try {
    const a = await lm.availability(deviceCreateOptions(true));
    return a === 'unavailable' || a === 'downloadable' || a === 'downloading' || a === 'available' ? a : 'unknown';
  } catch {
    return 'unknown';
  }
}

export const deviceReady = (a: DeviceAvailability): boolean => a === 'available';

export function describeDevice(a: DeviceAvailability): { title: string; body: string } {
  switch (a) {
    case 'available':
      return { title: 'On-device model is ready.', body: 'Pages are read on this device first. Nothing leaves it.' };
    case 'downloadable':
      return { title: 'The on-device model has not been downloaded yet.', body: 'Download it once to read documents privately on this device. This can take a few minutes.' };
    case 'downloading':
      return { title: 'The on-device model is still downloading.', body: 'You can wait, or continue with the cloud model alone.' };
    case 'unavailable':
      return { title: 'This device cannot run the on-device model.', body: 'You can continue with the cloud model alone. It will be marked as unverified by a second model.' };
    case 'unsupported':
      return { title: 'This browser has no built-in model.', body: 'Use desktop Chrome 139 or newer for private on-device reading. You can continue with the cloud model alone.' };
    default:
      return { title: 'Could not check the on-device model.', body: 'You can try again, or continue with the cloud model alone.' };
  }
}
