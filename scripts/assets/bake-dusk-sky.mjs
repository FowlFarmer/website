// Bakes the home scene's dusk sky (src/components/scene/duskSky.js) from a panorama:
//
//   node scripts/assets/bake-dusk-sky.mjs belfast_sunset_puresky_8k.hdr
//
// The source is Poly Haven's "Belfast Sunset (Pure Sky)", CC0. Output, in public/models/fuji/:
//   sky.webp, sky-mobile.webp   the clouds on the panorama's cloudy side, horizon to SKY_TOP degrees
//                               up: each pixel's light over the sky's around it (so the shader can
//                               light the same clouds with its own dusk), r stored as r / (1 + r)
//   dusk-environment.hdr        the whole sky small, over dark ground, for lighting and reflections,
//                               turned so the scene's straight-ahead (-z) is column AHEAD
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import sharp from 'sharp';
import { FloatType } from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

const OUT = new URL('../../public/models/fuji/', import.meta.url).pathname;
// In fractions of the panorama's width. duskSky.js carries the same LEFT, RIGHT, AHEAD and SKY_TOP.
const LEFT = 0.02;
const RIGHT = 0.64;
const AHEAD = 0.49;
const SKY_TOP = 76;
const EXPOSURE = 0.3; // the median sky lands about here

const file = readFileSync(process.argv[2]);
const { data, width, height } = new HDRLoader().setDataType(FloatType)
  .parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));

const x0 = Math.round(LEFT * width);
const x1 = Math.round(RIGHT * width);
const y0 = Math.round((90 - SKY_TOP) / 180 * height);
const y1 = Math.round(height / 2);
const cropWidth = x1 - x0;
const cropHeight = y1 - y0;
// The sky around each point: the crop averaged into cells, then blurred.
const CELL = 32;
const cw = Math.ceil(cropWidth / CELL);
const ch = Math.ceil(cropHeight / CELL);
let around = new Float32Array(cw * ch * 3);
const count = new Float32Array(cw * ch);
for (let y = 0; y < cropHeight; y += 4) for (let x = 0; x < cropWidth; x += 4) {
  const cellAt = Math.floor(y / CELL) * cw + Math.floor(x / CELL);
  count[cellAt] += 1;
  for (let c = 0; c < 3; c += 1) around[cellAt * 3 + c] += Math.log(data[((y + y0) * width + x + x0) * 4 + c] + 1e-4);
}
for (let i = 0; i < around.length; i += 1) around[i] /= count[Math.floor(i / 3)];
const blur = (source, dx, dy, sigma) => {
  const result = new Float32Array(source.length);
  const reach = Math.ceil(sigma * 2.5);
  for (let y = 0; y < ch; y += 1) for (let x = 0; x < cw; x += 1) {
    let total = 0;
    for (let i = -reach; i <= reach; i += 1) {
      const weight = Math.exp(-i * i / (2 * sigma * sigma));
      const from = (Math.min(ch - 1, Math.max(0, y + i * dy)) * cw + Math.min(cw - 1, Math.max(0, x + i * dx))) * 3;
      total += weight;
      for (let c = 0; c < 3; c += 1) result[(y * cw + x) * 3 + c] += source[from + c] * weight;
    }
    for (let c = 0; c < 3; c += 1) result[(y * cw + x) * 3 + c] /= total;
  }
  return result;
};
around = blur(blur(around, 1, 0, 9), 0, 1, 3);
const crop = Buffer.alloc(cropWidth * cropHeight * 6);
for (let y = 0; y < cropHeight; y += 1) {
  const cy = Math.min(ch - 1.001, Math.max(0, (y + 0.5) / CELL - 0.5));
  for (let x = 0; x < cropWidth; x += 1) {
    const cx = Math.min(cw - 1.001, Math.max(0, (x + 0.5) / CELL - 0.5));
    const [ix, iy] = [Math.floor(cx), Math.floor(cy)];
    const [fx, fy] = [cx - ix, cy - iy];
    for (let c = 0; c < 3; c += 1) {
      const g = (i, j) => around[((iy + j) * cw + ix + i) * 3 + c];
      const base = (g(0, 0) * (1 - fx) + g(1, 0) * fx) * (1 - fy) + (g(0, 1) * (1 - fx) + g(1, 1) * fx) * fy;
      const ratio = (data[((y + y0) * width + x + x0) * 4 + c] + 1e-4) / Math.exp(base);
      crop.writeUInt16LE(Math.round(ratio / (1 + ratio) * 65535), (y * cropWidth + x) * 6 + c * 2);
    }
  }
}
const pixels = new Uint16Array(crop.buffer, crop.byteOffset, crop.length / 2);
for (const [name, w, quality] of [['sky', 3840, 92], ['sky-mobile', 2048, 88]]) {
  const h = Math.round(cropHeight * w / cropWidth);
  await sharp(pixels, { raw: { width: cropWidth, height: cropHeight, channels: 3 } })
    .resize(w, h, { kernel: 'lanczos3' }).toColourspace('srgb').webp({ quality, effort: 6, smartSubsample: true }).toFile(`${OUT}${name}.webp`);
  console.log(name, w, h, statSync(`${OUT}${name}.webp`).size);
}

const EW = 256;
const EH = 128;
const step = width / EW;
const rgbe = Buffer.alloc(EW * EH * 4);
for (let y = 0; y < EH; y += 1) {
  for (let x = 0; x < EW; x += 1) {
    const sum = [0, 0, 0];
    if (y < EH / 2) {
      // three.js looks along -z at a quarter of the way across an environment.
      const from = Math.floor((x / EW - 0.25 + AHEAD + 1) % 1 * width);
      for (let j = 0; j < step; j += 2) for (let i = 0; i < step; i += 2) {
        const at = ((y * step + j) * width + (from + i) % width) * 4;
        for (let c = 0; c < 3; c += 1) sum[c] += data[at + c] * EXPOSURE / (step * step / 4);
      }
    } else sum.splice(0, 3, 0.018, 0.018, 0.022);
    const most = Math.max(...sum);
    const exponent = Math.ceil(Math.log2(most));
    const scale = 256 / 2 ** exponent;
    for (let c = 0; c < 3; c += 1) rgbe[(y * EW + x) * 4 + c] = Math.min(255, Math.floor(sum[c] * scale));
    rgbe[(y * EW + x) * 4 + 3] = exponent + 128;
  }
}
writeFileSync(`${OUT}dusk-environment.hdr`, Buffer.concat([Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${EH} +X ${EW}\n`), rgbe]));
