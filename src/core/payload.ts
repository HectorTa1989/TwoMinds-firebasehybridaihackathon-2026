const encoder = new TextEncoder();

export const utf8Bytes = (s: string): number => encoder.encode(s).length;

/**
 * What a cloud request weighs on the wire, roughly: the UTF-8 bytes of every text part plus the
 * length of every base64 image string. It leaves out HTTP and JSON framing, so the HUD calls it an
 * estimate. On-device calls always report 0.
 */
export function estimateBytesOut(textParts: readonly string[], base64Images: readonly string[]): number {
  return textParts.reduce((n, t) => n + utf8Bytes(t), 0) + base64Images.reduce((n, b) => n + b.length, 0);
}

export function formatBytes(n: number): string {
  if (n < 1) return '0 B';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Size of the decoded image behind a base64 string, for showing "212 KB photo" on the consent sheet. */
export function decodedSize(base64: string): number {
  const pad = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - pad;
}
