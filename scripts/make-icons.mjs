/**
 * Renders the Memory-Catch icon (a tab dropping into a tray) as PNGs using a tiny
 * signed-distance rasteriser and a built-in PNG encoder — no image dependencies.
 * Usage: node scripts/make-icons.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const OUT = new URL('../apps/extension/icons/', import.meta.url);
const SIZES = [16, 32, 48, 128];
const ACCENT = [79, 70, 229]; // indigo-600
const WHITE = [255, 255, 255];

/** Signed distance to a rounded box centred at (cx, cy) with half extents (hx, hy) and radius r. */
function roundedBox(x, y, cx, cy, hx, hy, r) {
  const qx = Math.abs(x - cx) - hx + r;
  const qy = Math.abs(y - cy) - hy + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** Shape layers in unit coordinates, painted in order. */
function sample(x, y) {
  let color = null;
  if (roundedBox(x, y, 0.5, 0.5, 0.5, 0.5, 0.23) <= 0) color = ACCENT;
  const tray = Math.min(
    roundedBox(x, y, 0.5, 0.715, 0.27, 0.05, 0.04), // bottom
    roundedBox(x, y, 0.27, 0.6, 0.045, 0.16, 0.04), // left wall
    roundedBox(x, y, 0.73, 0.6, 0.045, 0.16, 0.04), // right wall
  );
  if (tray <= 0) color = WHITE;
  if (roundedBox(x, y, 0.5, 0.36, 0.12, 0.12, 0.04) <= 0) color = WHITE; // the caught tab
  return color;
}

function render(size) {
  const ss = 4; // 4x4 supersampling for anti-aliasing
  const pixels = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const c = sample((px + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size);
          if (!c) continue;
          r += c[0]; g += c[1]; b += c[2]; a += 1;
        }
      }
      const i = (py * size + px) * 4;
      if (a) {
        pixels[i] = Math.round(r / a);
        pixels[i + 1] = Math.round(g / a);
        pixels[i + 2] = Math.round(b / a);
      }
      pixels[i + 3] = Math.round((a / (ss * ss)) * 255);
    }
  }
  return pixels;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(size, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(OUT, { recursive: true });
for (const size of SIZES) writeFileSync(new URL(`icon-${size}.png`, OUT), png(size, render(size)));
// the web UI uses the same mark as its favicon
mkdirSync(new URL('../apps/web/public/', import.meta.url), { recursive: true });
writeFileSync(new URL('../apps/web/public/favicon.png', import.meta.url), png(64, render(64)));
console.log(`icons written for sizes ${SIZES.join(', ')}`);
