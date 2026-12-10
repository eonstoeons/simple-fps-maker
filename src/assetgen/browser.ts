/** Between the Asset Studio's RGBA pictures and the browser's canvases and files. Browser only. */
import { decodeImage, encodePng, makeCanvas } from '../editor/art';
import type { RGBAImage } from './image';

export function toCanvas(img: RGBAImage): HTMLCanvasElement {
  const c = makeCanvas(img.width, img.height);
  const g = c.getContext('2d')!;
  const d = g.createImageData(img.width, img.height);
  d.data.set(img.data);
  g.putImageData(d, 0, 0);
  return c;
}

export function fromCanvas(c: HTMLCanvasElement): RGBAImage {
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const d = g.getImageData(0, 0, c.width, c.height);
  return { width: c.width, height: c.height, data: new Uint8ClampedArray(d.data) };
}

/** Picture bytes (PNG, JPEG, WebP…) to RGBA; null if they cannot be read. */
export async function decodeBytes(bytes: Uint8Array): Promise<RGBAImage | null> {
  const mime = bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : bytes[0] === 0x52 && bytes[1] === 0x49 ? 'image/webp' : 'image/png';
  const c = await decodeImage(bytes, mime);
  return c ? fromCanvas(c) : null;
}

export async function toPng(img: RGBAImage): Promise<Uint8Array> {
  return encodePng(toCanvas(img));
}

export function downloadBytes(bytes: Uint8Array, name: string, type = 'image/png'): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
