// Bakes the home scene's dusk sky (src/components/scene/duskSky.js) from a panorama:
//
//   node scripts/assets/bake-dusk-sky.mjs belfast_sunset_puresky_8k.hdr
//
// The source is Poly Haven's "Belfast Sunset (Pure Sky)", CC0. Output, in public/models/fuji/:
//   sky.webp, sky-mobile.webp   its clouds as they were, from well to the left of the view (the wind brings
//                               those in) to a little right of it, FOOT to TOP degrees up; graded to the
//                               scene's violet and peach. Stored as sqrt(c / (1 + c)), c linear
//   dusk-environment.hdr        the whole sky small, over dark ground, for lighting and reflections,
//                               turned so the scene's straight-ahead (-z) is column ENVIRONMENT_AHEAD
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import sharp from 'sharp';
import { FloatType } from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

const OUT = new URL('../../public/models/fuji/', import.meta.url).pathname;
// Degrees: bearings from straight ahead, heights above the horizon. duskPhoto.js carries the same four.
const WEST = -118;
const EAST = 52;
const FOOT = 1.7; // under it, the panorama's own ground shows
const TOP = 62;
const AHEAD = 0.53; // the panorama's column straight ahead: its sunset comes just off the view's right
const ENVIRONMENT_AHEAD = 0.49;
const EXPOSURE = 0.3; // the median sky lands about here

const file = readFileSync(process.argv[2]);
const { data, width, height } = new HDRLoader().setDataType(FloatType)
  .parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));

const clamp = (v) => Math.min(1, Math.max(0, v));
const smooth = (from, to, v) => { const t = clamp((v - from) / (to - from)); return t * t * (3 - 2 * t); };
const mix = (one, other, t) => one.map((v, c) => v * (1 - t) + other[c] * t);
const light = (c) => c[0] * 0.25 + c[1] * 0.6 + c[2] * 0.15;
// duskSky.js's gradient: the hues the rest of the scene is lit by.
const dusk = (bearing, height) => {
  const up = Math.sin(height);
  const toward = (Math.sin(bearing) * 0.86 + Math.cos(bearing) * 0.51) * 0.5 + 0.5;
  let color = mix(mix([0.62, 0.33, 0.33], [1.25, 0.56, 0.30], toward * toward), mix([0.46, 0.235, 0.36], [0.74, 0.31, 0.33], toward), smooth(0, 0.13, up));
  color = mix(color, [0.215, 0.165, 0.375], smooth(0.07, 0.36, up));
  return mix(color, [0.050, 0.082, 0.235], smooth(0.26, 0.74, up));
};
const [w, h] = [Math.round((EAST - WEST) / 360 * width), Math.round((TOP - FOOT) / 180 * height)];
const pixels = new Uint16Array(w * h * 3);
const RAD = Math.PI / 180;
for (let y = 0; y < h; y += 1) {
  const up = TOP - (y + 0.5) / h * (TOP - FOOT);
  const row = Math.min(height / 2 - 1, Math.floor((90 - up) / 180 * height));
  for (let x = 0; x < w; x += 1) {
    const bearing = WEST + (x + 0.5) / w * (EAST - WEST);
    const column = Math.floor(((bearing / 360 + AHEAD + 1) % 1) * width);
    const at = (row * width + column) * 4;
    let color = [data[at], data[at + 1], data[at + 2]].map((v) => v / 0.95);
    const l = light(color);
    // Its middle tones opened a little and its blaze held back, so the glow by the sun keeps its colours.
    const bright = 0.285 * l ** 1.5 / (1 + 0.17 * l ** 1.5);
    // What the sunset doesn't reach is lit by the violet overhead.
    const hue = mix(dusk(bearing * RAD, up * RAD), [0.33, 0.215, 0.46], 0.62 * (1 - smooth(0.55, 1.7, l)));
    const own = color.map((v) => Math.max(0, l + (v - l) * 1.75) / l);
    color = mix(own, hue.map((v) => v / light(hue)), 0.60 - 0.28 * smooth(1.2, 5, l)).map((v) => v * bright);
    for (let c = 0; c < 3; c += 1) pixels[(y * w + x) * 3 + c] = Math.round(Math.sqrt(color[c] / (1 + color[c])) * 65535);
  }
}
for (const [name, wide, quality] of [['sky', w, 94], ['sky-mobile', Math.round(w / 2), 90]]) {
  const high = Math.round(h * wide / w);
  // raw 16-bit in, its values untouched: they're not a screen's.
  await sharp(pixels, { raw: { width: w, height: h, channels: 3 } })
    .resize(wide, high, { kernel: 'lanczos3' }).sharpen({ sigma: 1.1, m1: 0.6, m2: 1.4 }).toColourspace('srgb').webp({ quality, effort: 6, smartSubsample: true }).toFile(`${OUT}${name}.webp`);
  console.log(name, wide, high, statSync(`${OUT}${name}.webp`).size);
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
      const from = Math.floor((x / EW - 0.25 + ENVIRONMENT_AHEAD + 1) % 1 * width);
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
