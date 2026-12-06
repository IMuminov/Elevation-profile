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
