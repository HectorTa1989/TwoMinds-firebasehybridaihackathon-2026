import { AppError } from '../core/errors.js';
import type { CoverBox } from '../state/session.js';
import type { ImageMime } from '../state/types.js';

/** Longest side, in pixels, of the bitmap both models read. Keeps the on-device context small. */
export const MAX_SIDE = 1400;

export interface Bitmap {
  canvas: HTMLCanvasElement;
  mime: ImageMime;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function fitSize(w: number, h: number, maxSide = MAX_SIDE): { width: number; height: number } {
  const s = Math.min(1, maxSide / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

function paintWhite(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext('2d');
  if (!ctx) throw new AppError('input', 'This browser cannot draw images.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  return ctx;
}

/** Decodes a photo or screenshot and scales it down to MAX_SIDE. PNG stays PNG, everything else becomes JPEG. */
export async function loadImage(file: Blob, kind: 'png' | 'jpeg'): Promise<Bitmap> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new AppError('input', 'This image could not be decoded.');
  }
  const { width, height } = fitSize(bmp.width, bmp.height);
  const canvas = makeCanvas(width, height);
  const ctx = paintWhite(canvas);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return { canvas, mime: kind === 'png' ? 'image/png' : 'image/jpeg' };
}

export function newPageCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = makeCanvas(width, height);
  return { canvas, ctx: paintWhite(canvas) };
}

const toBlob = (c: HTMLCanvasElement, mime: ImageMime, quality: number): Promise<Blob> =>
  new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new AppError('input', 'The page could not be encoded.'))), mime, quality));

export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

export function base64ToBlob(b64: string, mime: string): Blob {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return new Blob([out], { type: mime });
}

export interface EncodedPage {
  base64: string;
  mime: ImageMime;
  width: number;
  height: number;
  previewUrl: string;
}

/** The one bitmap both models will read, plus an object URL for the thumbnail. */
export async function encodePage(bitmap: Bitmap, quality = 0.88): Promise<EncodedPage> {
  const blob = await toBlob(bitmap.canvas, bitmap.mime, quality);
  return {
    base64: await blobToBase64(blob),
    mime: bitmap.mime,
    width: bitmap.canvas.width,
    height: bitmap.canvas.height,
    previewUrl: URL.createObjectURL(blob),
  };
}

/** Re-encodes a page with solid black boxes burned in, for the consent sheet's "cover" tool. */
export async function coverPage(base64: string, mime: ImageMime, boxes: CoverBox[], quality = 0.88): Promise<{ base64: string; mimeType: ImageMime }> {
  const bmp = await createImageBitmap(base64ToBlob(base64, mime));
  const canvas = makeCanvas(bmp.width, bmp.height);
  const ctx = paintWhite(canvas);
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  ctx.fillStyle = '#000000';
  for (const b of boxes) {
    const x = Math.max(0, Math.min(1, b.x)) * canvas.width;
    const y = Math.max(0, Math.min(1, b.y)) * canvas.height;
    const w = Math.max(0, Math.min(1 - b.x, b.w)) * canvas.width;
    const h = Math.max(0, Math.min(1 - b.y, b.h)) * canvas.height;
    ctx.fillRect(x, y, w, h);
  }
  return { base64: await blobToBase64(await toBlob(canvas, mime, quality)), mimeType: mime };
}
