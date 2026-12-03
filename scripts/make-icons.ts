/**
 * Generates the extension icons (rounded square with a waveform) as PNGs
 * without image dependencies. Run once: `bun run scripts/make-icons.ts`.
 *
 * Colors follow the PM brand (yellow `senf` and ink), deliberately unlike
 * WhatsApp's green so the icon is not mistaken for an official one.
 * Also writes the Chrome Web Store icon: 128 × 128 with the artwork at
 * 96 × 96 and 16 px transparent padding, as the store's image guidelines ask.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const OUT = join(import.meta.dir, "../src/static/icons");
const STORE_OUT = join(import.meta.dir, "../docs/store");
const SIZES = [16, 32, 48, 128];
const BG = [0xf5, 0xd7, 0x6e]; // PM senf #F5D76E
const FG = [0x1b, 0x1a, 0x17]; // PM ink #1B1A17
const BARS = [0.3, 0.62, 0.42, 0.78, 0.5]; // relative bar heights

function crc32(data: Uint8Array): number {
  let crc = ~0;
  for (const byte of data) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Coverage of the shape at a point in unit coordinates: 0 none, 1 background, 2 foreground. */
function shapeAt(x: number, y: number): 0 | 1 | 2 {
  const r = 0.22;
  const cx = Math.min(Math.max(x, r), 1 - r);
  const cy = Math.min(Math.max(y, r), 1 - r);
  if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) return 0;
  const barWidth = 0.1;
  const gap = 0.06;
  const total = BARS.length * barWidth + (BARS.length - 1) * gap;
  const left = (1 - total) / 2;
  for (const [i, height] of BARS.entries()) {
    const x0 = left + i * (barWidth + gap);
    if (x < x0 || x > x0 + barWidth) continue;
    const half = height / 2;
    const bx = x0 + barWidth / 2;
    const capR = barWidth / 2;
    const yc = Math.min(Math.max(y, 0.5 - half + capR), 0.5 + half - capR);
    if ((x - bx) ** 2 + (y - yc) ** 2 <= capR * capR) return 2;
  }
  return 1;
}

/** `padding` is transparent space per side, in pixels of the final image. */
function png(size: number, padding = 0): Uint8Array {
  const ss = 4;
  const raw = new Uint8Array(size * (size * 4 + 1));
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let bg = 0;
      let fg = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const inner = size - 2 * padding;
          const ux = (px + (sx + 0.5) / ss - padding) / inner;
          const uy = (py + (sy + 0.5) / ss - padding) / inner;
          const s = ux < 0 || ux > 1 || uy < 0 || uy > 1 ? 0 : shapeAt(ux, uy);
          if (s === 1) bg++;
          if (s === 2) fg++;
        }
      }
      const covered = bg + fg;
      const offset = py * (size * 4 + 1) + 1 + px * 4;
      for (let c = 0; c < 3; c++) {
        raw[offset + c] = covered ? Math.round(((BG[c] ?? 0) * bg + (FG[c] ?? 0) * fg) / covered) : 0;
      }
      raw[offset + 3] = Math.round((covered / (ss * ss)) * 255);
    }
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, size);
  view.setUint32(4, size);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", new Uint8Array()),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

await mkdir(OUT, { recursive: true });
for (const size of SIZES) await writeFile(join(OUT, `icon-${size}.png`), png(size));
await mkdir(STORE_OUT, { recursive: true });
await writeFile(join(STORE_OUT, "store-icon-128.png"), png(128, 16));
console.log(`Icons written to ${OUT} and ${STORE_OUT}`);
