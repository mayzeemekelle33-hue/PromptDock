import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 256;

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function signedRoundedRectDistance(x, y, cx, cy, halfSize, radius) {
  const dx = Math.abs(x - cx) - (halfSize - radius);
  const dy = Math.abs(y - cy) - (halfSize - radius);
  const qx = Math.max(dx, 0);
  const qy = Math.max(dy, 0);
  return Math.hypot(qx, qy) + Math.min(Math.max(dx, dy), 0) - radius;
}

function createIconPngBuffer() {
  const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
  const cx = (SIZE - 1) / 2;
  const cy = (SIZE - 1) / 2;
  const halfBox = 114;
  const cornerRadius = 52;

  for (let y = 0; y < SIZE; y++) {
    const rowStart = y * (SIZE * 4 + 1);
    raw[rowStart] = 0;

    for (let x = 0; x < SIZE; x++) {
      const idx = rowStart + 1 + x * 4;
      const distRect = signedRoundedRectDistance(x, y, cx, cy, halfBox, cornerRadius);
      const bgAlpha = clamp01(0.5 - distRect);
      if (bgAlpha <= 0) {
        raw[idx + 3] = 0;
        continue;
      }

      // Indigo (#6366f1) -> Violet (#7c3aed) gradient
      const t = clamp01((x + y) / (2 * (SIZE - 1)));
      let r = 99 + (124 - 99) * t;
      let g = 102 + (58 - 102) * t;
      let b = 241 + (237 - 241) * t;

      // Subtle top highlight
      const topGlow = clamp01(1 - y / 130) * 0.14;
      r = Math.min(255, r + 255 * topGlow);
      g = Math.min(255, g + 255 * topGlow);
      b = Math.min(255, b + 255 * topGlow);

      // Center 4-point sparkle star: |dx|^0.55 + |dy|^0.55 <= R^0.55
      const sx = Math.abs(x - cx);
      const sy = Math.abs(y - cy);
      const starRadius = 74;
      const starMetric = Math.pow(sx / starRadius, 0.52) + Math.pow(sy / starRadius, 0.52);
      const starAlpha = clamp01((1.02 - starMetric) * 24);

      // Small secondary sparkle on upper-right
      const sx2 = Math.abs(x - (cx + 52));
      const sy2 = Math.abs(y - (cy - 52));
      const smallMetric = Math.pow(sx2 / 22, 0.55) + Math.pow(sy2 / 22, 0.55);
      const smallAlpha = clamp01((1.02 - smallMetric) * 18);

      const fgAlpha = Math.max(starAlpha, smallAlpha * 0.92);
      r = r * (1 - fgAlpha) + 255 * fgAlpha;
      g = g * (1 - fgAlpha) + 255 * fgAlpha;
      b = b * (1 - fgAlpha) + 255 * fgAlpha;

      raw[idx] = Math.round(r);
      raw[idx + 1] = Math.round(g);
      raw[idx + 2] = Math.round(b);
      raw[idx + 3] = Math.round(255 * bgAlpha);
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 6; // RGBA

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function createIcoFromPng(pngBuffer) {
  // ICONDIR (6 bytes) + ICONDIRENTRY (16 bytes) + PNG payload
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = ICO
  header.writeUInt16LE(1, 4); // count = 1

  header[6] = 0; // width = 256 (0 means 256)
  header[7] = 0; // height = 256
  header[8] = 0; // colorCount
  header[9] = 0; // reserved
  header.writeUInt16LE(1, 10); // planes
  header.writeUInt16LE(32, 12); // bitCount
  header.writeUInt32LE(pngBuffer.length, 14); // bytesInRes
  header.writeUInt32LE(22, 18); // imageOffset

  return Buffer.concat([header, pngBuffer]);
}

const outDir = path.resolve(process.cwd(), 'build');
fs.mkdirSync(outDir, { recursive: true });

const pngBuffer = createIconPngBuffer();
const icoBuffer = createIcoFromPng(pngBuffer);

fs.writeFileSync(path.join(outDir, 'icon.png'), pngBuffer);
fs.writeFileSync(path.join(outDir, 'icon.ico'), icoBuffer);

console.log(`[pack:icon] Generated build/icon.png (${pngBuffer.length} B) and build/icon.ico (${icoBuffer.length} B)`);
