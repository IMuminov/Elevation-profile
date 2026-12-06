// Generates PWA icons (no dependencies). Usage: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
function png(size, pixel) {
  const stride = size * 3 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x / size, y / size);
      const o = y * stride + 1 + x * 3;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}
// Blue square with a white elevation-profile silhouette; `pad` shrinks the art into the maskable safe zone.
const icon = (pad) => (u, v) => {
  const x = (u - 0.5) / (1 - 2 * pad) + 0.5, y = (v - 0.5) / (1 - 2 * pad) + 0.5;
  const bg = [21, 101, 192];
  if (x < 0.15 || x > 0.85 || y < 0.3 || y > 0.8) return bg;
  const t = (x - 0.15) / 0.7;
  const ridge = 0.8 - 0.4 * (Math.sin(t * Math.PI * 1.5 - 0.3) * 0.5 + 0.5) - 0.1 * Math.sin(t * 9) * t;
  return y >= ridge ? [255, 255, 255] : bg;
};
mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', png(192, icon(0.05)));
writeFileSync('public/icons/icon-512.png', png(512, icon(0.05)));
writeFileSync('public/icons/maskable-512.png', png(512, icon(0.2)));
