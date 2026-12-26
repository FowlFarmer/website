// The town behind the Lawson, from Blender's pictures (scripts/blender/render_town.py) to the page:
//
//   node scripts/assets/pack-lawson-town.mjs <render dir> <art dir> <forecourt render dir>
//     public/models/lawson/town.webp and town-mobile.webp: every picture in one atlas
//     src/components/scene/lawsonTown.json: where each lies in it, and how big it is in metres
//
// Colours are sRGB at half their brightness, so lit windows keep some shape above white.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const [, , from, art, forecourt] = process.argv;
const root = new URL('../../', import.meta.url).pathname;
const SKY = [1.9, 1.75, 1.75]; // as pack-lawson-dusk.mjs
const WIDTH = 4096;
const GAP = 8;
const LAYERS = ['far', 'mid', 'near', 'wall', 'lot'];
const SHOP = [1.95, 1.68, 1.28]; // its own lamps, balanced against the dusk
const TREES = {
  pineA: 'pine_tree_01_a_LOD0', pineB: 'pine_tree_01_b_LOD0', pineC: 'pine_tree_01_c_LOD0',
  firA: 'fir_tree_01_a_LOD0', firB: 'fir_tree_01_b_LOD0', firC: 'fir_tree_01_c_LOD0',
  leafy: 'tree_small_02_LOD0', bare: 'tree_small_02_LOD0_bare',
};
const TREE_HEIGHT = 560;

const half = (h) => {
  const e = (h >> 10) & 31;
  const f = h & 1023;
  const v = e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024);
  return h & 0x8000 ? -v : v;
};
const HALF = Float32Array.from({ length: 65536 }, (_, i) => half(i));
const encode = (x) => {
  const v = Math.min(1, Math.max(0, x / 2));
  return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255);
};

// A picture's linear, premultiplied pixels, shrunk by averaging `by` (fractions allowed).
function read(name, height, full = WIDTH, dir = from) {
  const about = JSON.parse(readFileSync(`${dir}/${name}.json`));
  const file = readFileSync(`${dir}/${name}.npy`);
  const start = 10 + file.readUInt16LE(8);
  const raw = new Uint16Array(file.buffer.slice(file.byteOffset + start, file.byteOffset + file.length));
  const h = height ?? Math.round(about.height * full / about.width);
  const w = Math.round(about.width * h / about.height);
  const out = new Float32Array(w * h * 4);
  const [sx, sy] = [about.width / w, about.height / h];
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    let total = 0;
    const sum = [0, 0, 0, 0];
    for (let v = Math.floor(y * sy); v < Math.min(about.height, (y + 1) * sy); v += 1) {
      const wy = Math.min(v + 1, (y + 1) * sy) - Math.max(v, y * sy);
      for (let u = Math.floor(x * sx); u < Math.min(about.width, (x + 1) * sx); u += 1) {
        const weight = wy * (Math.min(u + 1, (x + 1) * sx) - Math.max(u, x * sx));
        for (let c = 0; c < 4; c += 1) sum[c] += HALF[raw[(v * about.width + u) * 4 + c]] * weight;
        total += weight;
      }
    }
    for (let c = 0; c < 4; c += 1) out[(y * w + x) * 4 + c] = sum[c] / total;
  }
  return { w, h, about, pixels: out };
}

// Only the columns and rows with something in them.
function trim({ w, h, pixels, about }) {
  let [x0, x1, y0] = [w, 0, h];
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    if (pixels[(y * w + x) * 4 + 3] < 0.02) continue;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y);
  }
  const [nw, nh] = [x1 - x0, h - y0];
  const kept = new Float32Array(nw * nh * 4);
  for (let y = 0; y < nh; y += 1) kept.set(pixels.subarray(((y + y0) * w + x0) * 4, ((y + y0) * w + x1) * 4), y * nw * 4);
  const metre = about.metres[1] / h;
  return { w: nw, h: nh, pixels: kept, left: (x0 - w / 2) * metre, metres: [nw * metre, nh * metre] };
}

// Straight colour, spread outward under the clear parts, so no dark edge creeps in when it's shrunk.
function straighten({ w, h, pixels, light = SKY, grade }) {
  const levels = [{ w, h, p: pixels }];
  while (levels.at(-1).w > 1 || levels.at(-1).h > 1) {
    const a = levels.at(-1);
    const b = { w: Math.max(1, a.w >> 1), h: Math.max(1, a.h >> 1) };
    b.p = new Float32Array(b.w * b.h * 4);
    for (let y = 0; y < a.h; y += 1) for (let x = 0; x < a.w; x += 1) {
      const to = (Math.min(b.h - 1, y >> 1) * b.w + Math.min(b.w - 1, x >> 1)) * 4;
      for (let c = 0; c < 4; c += 1) b.p[to + c] += a.p[(y * a.w + x) * 4 + c];
    }
    levels.push(b);
  }
  const bytes = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const i = (y * w + x) * 4;
    const alpha = Math.min(1, pixels[i + 3]);
    let level = 0;
    let at = i;
    while (levels[level].p[at + 3] < 0.04 && level < levels.length - 1) {
      level += 1;
      const l = levels[level];
      at = (Math.min(l.h - 1, y >> level) * l.w + Math.min(l.w - 1, x >> level)) * 4;
    }
    const { p } = levels[level];
    for (let c = 0; c < 3; c += 1) {
      const value = p[at + c] / Math.max(p[at + 3], 1e-4) * light[c];
      bytes[i + c] = encode(grade ? grade(value, y / h) : value);
    }
    bytes[i + 3] = Math.round(alpha * 255);
  }
  return bytes;
}

const placed = [];
const layout = { layers: {}, trees: {} };
let [x, y, row] = [0, 0, 0];
const put = (picture) => {
  if (x + picture.w > WIDTH) { x = 0; y += row + GAP; row = 0; }
  const rect = [x, y, picture.w, picture.h];
  placed.push({ bytes: straighten(picture), rect });
  x += picture.w + GAP;
  row = Math.max(row, picture.h);
  return rect;
};
for (const name of LAYERS) {
  const picture = read(name);
  layout.layers[name] = { y: picture.about.y, window: picture.about.window.map((v) => Number(v.toFixed(6))), rect: put(picture) };
}
const shop = read('shop', null, 2048);
layout.layers.shop = { y: shop.about.y, window: shop.about.window.map((v) => Number(v.toFixed(6))), rect: put({ ...shop, light: SHOP, grade: (v, down) => 0.7 * (v / 0.7) ** 1.28 * (1.28 - 0.62 * down) }) };
// The drinks machines' fronts, drawn (draw-shop-art.py): lit where they're see-through to the lamps.
const front = await sharp(`${art}/machines.png`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const machines = { w: front.info.width, h: front.info.height, pixels: new Float32Array(front.info.width * front.info.height * 4) };
for (let i = 0; i < machines.pixels.length; i += 4) {
  const lamp = 1 - front.data[i + 3] / 255;
  for (let c = 0; c < 3; c += 1) machines.pixels[i + c] = linear(front.data[i + c] / 255) * (lamp * 1.0 + (1 - lamp) * [0.40, 0.36, 0.46][c]);
  machines.pixels[i + 3] = 1;
}
layout.machines = put({ ...machines, light: [1, 1, 1] });
for (const [name, file] of Object.entries(TREES)) {
  const tree = trim(read(file, TREE_HEIGHT));
  layout.trees[name] = { left: Number(tree.left.toFixed(3)), metres: tree.metres.map((v) => Number(v.toFixed(3))), rect: put(tree) };
}
// What stands on the tarmac (render_forecourt.py), tallest first.
layout.forecourt = {};
readdirSync(forecourt).filter((file) => /^card .*\.json$/.test(file)).map((file) => file.slice(0, -5))
  .map((name) => ({ name, picture: read(name, null, JSON.parse(readFileSync(`${forecourt}/${name}.json`)).width, forecourt) }))
  .sort((a, b) => b.picture.h - a.picture.h)
  .forEach(({ name, picture }) => {
    const { y: back, window, lies } = picture.about;
    layout.forecourt[name.slice(5)] = { ...(lies && { lies }), y: Number(back.toFixed(3)), window: window.map((v) => Number(v.toFixed(6))), rect: put(picture) };
  });
layout.wires = JSON.parse(readFileSync(`${forecourt}/wires.json`));
// The washing on the houses' lines, for the page to blow about: a corner each ten bytes, on the picture it hangs in.
const EYE = [-3.6013, -49.9978, 3.0157];
const hung = JSON.parse(readFileSync(`${from}/washing.json`));
// A stove's smoke, but not from behind a nearer house.
const nearest = read('near');
layout.flues = hung.flues.filter(([name, fx, fy, fz]) => {
  const [x0, x1, y0, y1] = nearest.about.window;
  const u = Math.round(((fx - EYE[0]) / (fy - EYE[1]) - x0) / (x1 - x0) * nearest.w);
  const v = Math.round((y1 - (fz - EYE[2]) / (fy - EYE[1])) / (y1 - y0) * nearest.h);
  return name === 'near' || !(nearest.pixels[(v * nearest.w + u) * 4 + 3] > 0.1);
});
layout.washing = { columns: 6, rows: 5 };
for (const name of ['mid', 'near']) {
  const bytes = [];
  hung.cloth.filter((cloth) => cloth.layer === name).forEach((cloth) => cloth.at.forEach((p, i) => {
    const far = (layout.layers[name].y - EYE[1]) / (p[1] - EYE[1]);
    const corner = Buffer.alloc(10);
    corner.writeInt16LE(Math.round((EYE[0] + (p[0] - EYE[0]) * far) * 200), 0);
    corner.writeInt16LE(Math.round((EYE[2] + (p[2] - EYE[2]) * far) * 200), 2);
    for (let c = 0; c < 3; c += 1) corner[4 + c] = encode(cloth.color[i][c] * SKY[c]);
    corner[7] = cloth.seen[i] * 255;
    corner[8] = Math.min(255, Math.round(cloth.drop[i] * 255));
    corner[9] = Math.round(cloth.when[i] * 255);
    bytes.push(corner);
  }));
  layout.washing[name] = { data: Buffer.concat(bytes).toString('base64') };
}
const height = Math.ceil((y + row) / 4) * 4;
layout.size = [WIDTH, height];
const atlas = Buffer.alloc(WIDTH * height * 4);
placed.forEach(({ bytes, rect: [left, top, w, h] }) => {
  for (let line = 0; line < h; line += 1) bytes.copy(atlas, ((top + line) * WIDTH + left) * 4, line * w * 4, (line + 1) * w * 4);
});
const image = () => sharp(atlas, { raw: { width: WIDTH, height, channels: 4 } });
const out = `${root}public/models/lawson/town`;
await image().webp({ quality: 82, alphaQuality: 80, effort: 6, exact: true }).toFile(`${out}.webp`);
await image().resize(WIDTH / 2).webp({ quality: 78, alphaQuality: 75, effort: 6, exact: true }).toFile(`${out}-mobile.webp`);
writeFileSync(`${root}src/components/scene/lawsonTown.json`, `${JSON.stringify(layout)}\n`);
console.log(WIDTH, height, statSync(`${out}.webp`).size, statSync(`${out}-mobile.webp`).size);
