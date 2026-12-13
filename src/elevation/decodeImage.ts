import { decodePng, PngUnsupported, streamInflate } from './decodePng';

export interface DecodedImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

let fallbackCanvas: HTMLCanvasElement | null = null;

/** Decode a Terrarium PNG blob to raw RGBA without color management altering values. */
export async function decodeImage(blob: Blob): Promise<DecodedImage> {
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  try {
    const { width, height } = bmp;
    let ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    if (typeof OffscreenCanvas !== 'undefined') {
      ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    } else {
      fallbackCanvas ??= document.createElement('canvas');
      fallbackCanvas.width = width;
      fallbackCanvas.height = height;
      ctx = fallbackCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!ctx) throw new Error('2D canvas unavailable');
    ctx.drawImage(bmp, 0, 0);
    const img = ctx.getImageData(0, 0, width, height);
    return { data: img.data, width, height };
  } finally {
    bmp.close();
  }
}

/**
 * An elevation tile's pixels: from the PNG's own bytes (`decodePng`), so a browser's anti-fingerprinting noise on canvas
 * readback never reaches an elevation. The canvas is used only where the browser has no inflate or the file is a kind
 * `decodePng` does not handle.
 */
export async function decodeElevationTile(blob: Blob): Promise<DecodedImage> {
  const inflate = streamInflate();
  if (inflate) {
    try {
      return await decodePng(new Uint8Array(await blob.arrayBuffer()), inflate);
    } catch (err) {
      if (!(err instanceof PngUnsupported)) throw err;
    }
  }
  return decodeImage(blob);
}
