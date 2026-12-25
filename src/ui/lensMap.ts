// The shape of a glass rim as a displacement map (pure; the SVG filter that uses it is src/ui/glassLens.ts).

/**
 * RGBA pixels for feDisplacementMap: red shifts sideways, green up and down, 128 is "no shift". The middle is flat; in
 * the rim (`bezel` px wide) the glass curves down like a drop, so it shows what lies further in, most at the very edge.
 */
export function lensPixels(w: number, h: number, radius: number, bezel: number): Uint8ClampedArray<ArrayBuffer> {
  const px = new Uint8ClampedArray(w * h * 4);
  const r = Math.min(radius, w / 2, h / 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const cx = x + 0.5 - w / 2, cy = y + 0.5 - h / 2;
      // distance to the edge of the rounded rectangle, and the direction out of it
      const qx = Math.abs(cx) - (w / 2 - r), qy = Math.abs(cy) - (h / 2 - r);
      const corner = qx > 0 && qy > 0;
      const len = corner ? Math.hypot(qx, qy) : Math.max(qx, qy);
      const depth = r - len; // px inside the edge
      let nx = 0, ny = 0;
      if (corner) { nx = qx / len; ny = qy / len; } else if (qx > qy) nx = 1; else ny = 1;
      const t = Math.min(1, Math.max(0, 1 - depth / bezel));
      const shift = 1 - Math.sqrt(1 - t * t); // a quarter circle's slope: gentle inside, steep at the rim
      const i = (y * w + x) * 4;
      px[i] = Math.round(128 - Math.sign(cx) * nx * shift * 127);
      px[i + 1] = Math.round(128 - Math.sign(cy) * ny * shift * 127);
      px[i + 2] = 128;
      px[i + 3] = 255;
    }
  }
  return px;
}
