/**
 * Browser only: turning a model's texture images (PNG, JPEG, WebP… still encoded,
 * see ModelImage) into pixels for the sprite renderer. Node has no image decoder,
 * so these refuse to run there (tests give the renderer pixels directly).
 */
import { ModelError, type ModelData, type ModelImage, type RGBAImage } from './types';

/** True where images can be decoded (a browser, or a worker with OffscreenCanvas). */
export function canDecodeImages(): boolean {
  return typeof createImageBitmap === 'function' && (typeof OffscreenCanvas === 'function' || typeof document !== 'undefined');
}

/** One image's pixels, or null when it is missing or can't be decoded. */
export async function decodeImage(img: ModelImage): Promise<RGBAImage | null> {
  if (!canDecodeImages()) throw new ModelError('Texture pictures can only be decoded in a browser.');
  if (img.missing || !img.bytes.length) return null;
  try {
    const blob = new Blob([img.bytes.slice().buffer as ArrayBuffer], { type: img.mime || 'application/octet-stream' });
    const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const { width, height } = bmp;
    let ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    if (typeof OffscreenCanvas === 'function') ctx = new OffscreenCanvas(width, height).getContext('2d');
    else {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      ctx = c.getContext('2d');
    }
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    const data = ctx.getImageData(0, 0, width, height).data;
    return { width, height, data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength) };
  } catch {
    return null;
  }
}

/** Every texture of a model, in the order of m.images (null where one can't be decoded). */
export async function decodeTextures(m: ModelData): Promise<(RGBAImage | null)[]> {
  if (!canDecodeImages()) throw new ModelError('Texture pictures can only be decoded in a browser.');
  return Promise.all(m.images.map((img) => decodeImage(img)));
}
