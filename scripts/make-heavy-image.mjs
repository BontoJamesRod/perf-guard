// Makes the deliberately heavy hero image used in the "slow PR" demo:
// a 1600x1000 PNG with a warm gradient plus random noise, so it can't be compressed (~4 MB).
//   node scripts/make-heavy-image.mjs demo/img/hero.png
import { Buffer } from 'node:buffer';
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';

const [out = 'hero.png'] = process.argv.slice(2);
const width = 1600;
const height = 1000;

// Small seeded random generator, so the file is the same every time.
let seed = 42;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const raw = Buffer.alloc((width * 3 + 1) * height);
for (let y = 0; y < height; y++) {
  const row = y * (width * 3 + 1); // each row starts with a "filter type" byte (0 = none)
  for (let x = 0; x < width; x++) {
    const noise = (random() - 0.5) * 90;
    const clamp = (v) => Math.max(0, Math.min(255, Math.round(v + noise)));
    raw[row + 1 + x * 3] = clamp(180 + (x / width) * 60);
    raw[row + 2 + x * 3] = clamp(90 + (y / height) * 50);
    raw[row + 3 + x * 3] = clamp(40);
  }
}

const chunk = (type, data) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
};
const header = Buffer.alloc(13);
header.writeUInt32BE(width, 0);
header.writeUInt32BE(height, 4);
header[8] = 8; // bits per channel
header[9] = 2; // RGB
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', header),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
writeFileSync(out, png);
console.log(`Wrote ${out} (${(png.length / 1024 / 1024).toFixed(1)} MB)`);
