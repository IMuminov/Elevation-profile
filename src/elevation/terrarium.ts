/** Terrarium decode: meters = (R*256 + G + B/256) - 32768 */
export function decodeTerrarium(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

export function decodeTerrariumImage(rgba: Uint8ClampedArray, width = 256, height = 256): Float32Array {
  const out = new Float32Array(width * height);
  for (let i = 0, o = 0; i < out.length; i++, o += 4) {
    out[i] = rgba[o + 3] === 0 ? NaN : decodeTerrarium(rgba[o]!, rgba[o + 1]!, rgba[o + 2]!);
  }
  return out;
}
