export type FileKind = 'pdf' | 'png' | 'jpeg';

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** Identifies a file by its first bytes, not its name or the type the browser guessed. */
export function sniffBytes(b: Uint8Array): FileKind | null {
  if (b.length >= 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return 'pdf';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  return null;
}

export async function sniffFile(file: Blob): Promise<FileKind | null> {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  // Some PDFs have a few bytes of junk before the header; the spec allows it within the first 1024 bytes.
  const kind = sniffBytes(head);
  if (kind) return kind;
  const more = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const text = new TextDecoder('latin1').decode(more);
  return text.includes('%PDF-') ? 'pdf' : null;
}
