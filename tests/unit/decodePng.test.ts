// Elevation tiles decoded from the PNG's own bytes (src/elevation/decodePng.ts): no canvas, so no anti-fingerprinting
// noise. The fixture tiles decode to their known elevations; every scanline filter and colour type round-trips; what the
// decoder does not handle is reported as PngUnsupported so the caller can fall back to the canvas.
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodeElevationTile } from '../../src/elevation/decodeImage';
import { decodePng, PngUnsupported, streamInflate, unfilter } from '../../src/elevation/decodePng';
import { decodeTerrariumImage } from '../../src/elevation/terrarium';

const inflate = streamInflate()!;
const fixture = (n: string): Uint8Array<ArrayBuffer> => Uint8Array.from(readFileSync(`tests/fixtures/tiles/${n}`));

/** A minimal PNG: IHDR, the given chunks, one IDAT of the filtered rows, IEND (CRCs are not checked, so zeros). */
function png(w: number, h: number, colorType: number, rows: number[][], extra: [string, number[]][] = [], o: { depth?: number; interlace?: number } = {}): Uint8Array {
  const chunk = (type: string, body: Uint8Array): number[] => {
    const len = [24, 16, 8, 0].map((s) => (body.length >>> s) & 255);
    return [...len, ...[...type].map((c) => c.charCodeAt(0)), ...body, 0, 0, 0, 0];
  };
  const be = (n: number): number[] => [24, 16, 8, 0].map((s) => (n >>> s) & 255);
  const ihdr = new Uint8Array([...be(w), ...be(h), o.depth ?? 8, colorType, 0, 0, o.interlace ?? 0]);
  const idat = new Uint8Array(deflateSync(Uint8Array.from(rows.flat())));
  return Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', ihdr), ...extra.flatMap(([t, b]) => chunk(t, Uint8Array.from(b))), ...chunk('IDAT', idat), ...chunk('IEND', new Uint8Array())]);
}

describe('decodePng', () => {
  it('the fixture tiles decode to their elevations', async () => {
    const flat = await decodePng(fixture('terrarium-flat-300m.png'), inflate);
    expect([flat.width, flat.height]).toEqual([256, 256]);
    expect(decodeTerrariumImage(flat.data).every((e) => e === 300)).toBe(true);
    const ramp = decodeTerrariumImage((await decodePng(fixture('terrarium-ramp.png'), inflate)).data);
    expect([0, 1, 128, 255].map((x) => ramp[x])).toEqual([0, 10, 1280, 2550]);
    expect(ramp[255 * 256]).toBe(0);
  });

  it('every scanline filter (none, sub, up, average, paeth) gives back the same pixels', () => {
    // two RGB pixels a row; row 0 unfiltered, then each filter applied by hand to known values
    const want = [[10, 20, 30, 40, 50, 60], [15, 25, 35, 45, 55, 65], [100, 0, 200, 255, 1, 2], [7, 8, 9, 10, 11, 12], [90, 80, 70, 60, 50, 40]];
    const raw = [
      [0, ...want[0]!],
      [1, 15, 25, 35, 45 - 15, 55 - 25, 65 - 35], // sub: minus the pixel to the left
      [2, ...want[2]!.map((v, i) => (v - want[1]![i]! + 256) & 255)], // up: minus the pixel above
      [3, ...want[3]!.map((v, i) => (v - (((i >= 3 ? want[3]![i - 3]! : 0) + want[2]![i]!) >> 1) + 256) & 255)], // average
      [4, ...want[4]!.map((v, i) => {
        const a = i >= 3 ? want[4]![i - 3]! : 0, b = want[3]![i]!, c = i >= 3 ? want[3]![i - 3]! : 0;
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        return (v - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) + 256) & 255;
      })],
    ];
    expect([...unfilter(Uint8Array.from(raw.flat()), 2, 5, 3)]).toEqual(want.flat());
  });

  it('RGB, RGBA, greyscale, grey + alpha and palette become RGBA', async () => {
    const rgb = await decodePng(png(1, 1, 2, [[0, 129, 44, 0]]), inflate);
    expect([...rgb.data]).toEqual([129, 44, 0, 255]);
    expect([...(await decodePng(png(1, 1, 6, [[0, 1, 2, 3, 0]]), inflate)).data]).toEqual([1, 2, 3, 0]);
    expect([...(await decodePng(png(1, 1, 0, [[0, 77]]), inflate)).data]).toEqual([77, 77, 77, 255]);
    expect([...(await decodePng(png(1, 1, 4, [[0, 77, 5]]), inflate)).data]).toEqual([77, 77, 77, 5]);
    const pal = await decodePng(png(2, 1, 3, [[0, 1, 0]], [['PLTE', [9, 9, 9, 129, 44, 0]], ['tRNS', [0]]]), inflate);
    expect([...pal.data]).toEqual([129, 44, 0, 255, 9, 9, 9, 0]);
  });

  it('what it does not handle is PngUnsupported; corrupt data is an ordinary error', async () => {
    await expect(decodePng(new Uint8Array([1, 2, 3]), inflate)).rejects.toBeInstanceOf(PngUnsupported);
    await expect(decodePng(png(1, 1, 2, [[0, 1, 2, 3]], [], { depth: 16 }), inflate)).rejects.toBeInstanceOf(PngUnsupported);
    await expect(decodePng(png(1, 1, 2, [[0, 1, 2, 3]], [], { interlace: 1 }), inflate)).rejects.toBeInstanceOf(PngUnsupported);
    await expect(decodePng(png(1, 1, 2, [[5, 1, 2, 3]]), inflate)).rejects.toBeInstanceOf(PngUnsupported); // filter 5
    await expect(decodePng(png(2, 2, 2, [[0, 1, 2, 3]]), inflate)).rejects.toBeInstanceOf(PngUnsupported); // rows missing
    const bad = png(1, 1, 2, [[0, 1, 2, 3]]);
    const idat = bad.findIndex((_, i) => String.fromCharCode(...bad.subarray(i, i + 4)) === 'IDAT');
    bad.fill(0xff, idat + 4, idat + 8); // break the zlib header
    await expect(decodePng(bad, inflate)).rejects.not.toBeInstanceOf(PngUnsupported);
  });

  it('the tile decoder reads a Terrarium tile without a canvas (Node has none)', async () => {
    const img = await decodeElevationTile(new Blob([fixture('terrarium-flat-300m.png')]));
    expect(decodeTerrariumImage(img.data, img.width, img.height)[1000]).toBe(300);
  });
});
