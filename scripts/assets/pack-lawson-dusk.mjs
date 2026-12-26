// The Lawson at dusk, to and from Blender (scripts/blender/bake_lawson_dusk.py):
//
//   node scripts/assets/pack-lawson-dusk.mjs --unpack <work dir>
//     store.glb and rider.glb, uncompressed, for Blender to read
//   node scripts/assets/pack-lawson-dusk.mjs <bake dir> <asphalt dir> <art dir> <forecourt render dir>
//     public/models/lawson/: lawson-dusk.glb (the store and its surroundings, the baked light in
//     each vertex), rider-light.bin (the light on the rider), lot.webp (the light on the ground
//     over the painted markings), asphalt-color.webp and asphalt-detail.webp
//
// Light is stored in 8 bits as sqrt(x / (1 + x)); bakedLight.js undoes it. The asphalt is Poly
// Haven's asphalt_02 (CC0): <asphalt dir> holds its diff.jpg, nor_gl.jpg and rough.jpg.
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { compactPrimitive, dedup, dequantize, prune, quantize, reorder, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const root = new URL('../../', import.meta.url).pathname;
const dropExtensions = (doc, pattern) => doc.getRoot().listExtensionsUsed()
  .filter((extension) => pattern.test(extension.extensionName)).forEach((extension) => extension.dispose());

if (process.argv[2] === '--unpack') {
  for (const [from, to] of [['assets/store/originals/lawson-mobile.glb', 'store.glb'], ['public/models/cherry-blossom/bicycle-rider-512.glb', 'rider.glb']]) {
    const doc = await io.read(root + from);
    dropExtensions(doc, /meshopt|quantization/i);
    await doc.transform(dequantize(), textureCompress({ encoder: sharp, targetFormat: 'png' }));
    dropExtensions(doc, /webp|meshopt|quantization/i);
    await io.write(`${process.argv[3]}/${to}`, doc);
  }
  process.exit(0);
}

const [, , bake, asphalt, art, forecourt] = process.argv;
const out = `${root}public/models/lawson/`;
// How much of the baked sky and lamps each part gets: the shop's lamps are exposed for its inside,
// and spill further onto the ground outside than they'd measure, as a camera at dusk shows it.
const SKY = [1.9, 1.75, 1.75];
const LAMPS = { store: 1.6, rider: 5.0, lot: 6.0 };
const squeeze = (light) => Math.round(Math.sqrt(Math.max(0, light) / (1 + Math.max(0, light))) * 255);
// A numpy file's floats.
const floats = (path) => {
  const file = readFileSync(path);
  const start = 10 + file.readUInt16LE(8);
  return new Float32Array(file.buffer.slice(file.byteOffset + start, file.byteOffset + file.length));
};

// Triangles the camera can't reach: past the frame's right edge (its bottom-right corner is pinned to
// the screen's, so nothing further right is ever drawn), on the shop's own back, or inside it, where
// a picture stands instead (render_shop.py).
function dropHidden(primitive) {
  const at = primitive.getAttribute('POSITION').getArray();
  const from = primitive.getIndices().getArray();
  const kept = [];
  for (let i = 0; i < from.length; i += 3) {
    const corners = [from[i], from[i + 1], from[i + 2]];
    const pastRight = corners.every((v) => at[v * 3] > 7.7 + (6.9 - at[v * 3 + 2]) * 0.3);
    const behind = corners.every((v) => at[v * 3 + 2] < -4.95 && at[v * 3 + 2] > -6 && Math.abs(at[v * 3]) < 9.6 && at[v * 3 + 1] < 4.2);
    const inside = corners.every((v) => Math.abs(at[v * 3]) < 8.95 && Math.abs(at[v * 3 + 2]) < 4.95 && at[v * 3 + 1] < 3.5);
    // The power line is a picture now (render_forecourt.py).
    const poles = corners.every((v) => at[v * 3 + 2] < -20);
    // So are the wheel stops.
    const stops = corners.every((v) => at[v * 3 + 2] > 9 && at[v * 3 + 2] < 9.8 && at[v * 3 + 1] < 0.3);
    if (!pastRight && !behind && !inside && !poles && !stops) kept.push(...corners);
  }
  if (kept.length < from.length) primitive.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(kept)).setBuffer(buffer));
  if (kept.length) compactPrimitive(primitive);
  else primitive.dispose();
}

const doc = await io.read(`${bake}/store-dusk.glb`);
const buffer = doc.getRoot().listBuffers()[0];
for (const mesh of doc.getRoot().listMeshes()) {
  for (const primitive of mesh.listPrimitives()) {
    const [sky, lamps] = ['_SKY', '_LAMPS'].map((name) => primitive.getAttribute(name));
    primitive.listSemantics().filter((name) => /^(_SKY|_LAMPS|COLOR|TANGENT)/.test(name)).forEach((name) => primitive.setAttribute(name, null));
    if (!primitive.getMaterial()?.getBaseColorTexture()) primitive.setAttribute('TEXCOORD_0', null);
    if (!sky) continue;
    // In steps of 3: the bake's last bits are noise, and half the file.
    const bytes = new Uint8Array(sky.getCount() * 4);
    const value = [];
    const lamp = [];
    for (let i = 0; i < sky.getCount(); i += 1) {
      sky.getElement(i, value);
      lamps.getElement(i, lamp);
      for (let c = 0; c < 3; c += 1) bytes[i * 4 + c] = Math.round(squeeze(value[c] * SKY[c] + lamp[c] * LAMPS.store) / 3) * 3;
    }
    primitive.setAttribute('_LIGHT', doc.createAccessor().setType('VEC4').setNormalized(true).setArray(bytes).setBuffer(buffer));
    if (/^Frosted/.test(primitive.getMaterial()?.getName())) primitive.dispose();
    else dropHidden(primitive);
  }
}
// Its print, drawn for it (draw-shop-art.py).
for (const texture of doc.getRoot().listTextures()) {
  const file = { 'retail-atlas': 'posters', 'lawson-wordmark': 'wordmark', 'photo-campaign-banners': 'banners' }[texture.getName()];
  if (file) texture.setImage(new Uint8Array(readFileSync(`${art}/${file}.png`))).setMimeType('image/png');
}
for (const mesh of doc.getRoot().listMeshes()) if (!mesh.listPrimitives().length) mesh.dispose();
await doc.transform(prune(), dedup(), weld(), textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 90 }),
  // Each mesh over its own bounds: a third of a millimetre across the shop, under the sign's layers' gaps.
  quantize({ quantizationVolume: 'mesh', quantizePosition: 16, quantizeNormal: 8, pattern: /^(POSITION|NORMAL)$/ }),
  reorder({ encoder: MeshoptEncoder, target: 'size' }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
await io.write(`${out}lawson-dusk.glb`, doc);

// He's exposed a little up from the dusk behind him, or black clothes would show as a hole.
const balanced = (name) => {
  const lift = name === 'rider' ? 2.0 : 1;
  const lamps = floats(`${bake}/${name}-lamps.npy`);
  // The ground's, less what the cars and clutter on it keep off (render_forecourt.py): deepened, as
  // the wet's shine, drawn over it, is not shaded.
  const [skyLeft, lampsLeft] = ['sky', 'lamps'].map((kind) => (name === 'lot' ? floats(`${forecourt}/shade-${kind}.npy`).map((left) => left ** 1.35) : null));
  return floats(`${bake}/${name}-sky.npy`).map((light, i) => light * SKY[i % 3] * lift * (skyLeft?.[i] ?? 1) + lamps[i] * LAMPS[name] * (lampsLeft?.[i] ?? 1));
};
const rider = balanced('rider');
const riderBytes = Buffer.alloc(rider.length / 3 * 4);
for (let i = 0; i < rider.length / 3; i += 1) for (let c = 0; c < 3; c += 1) riderBytes[i * 4 + c] = squeeze(rider[i * 3 + c]);
writeFileSync(`${out}rider-light.bin`, riderBytes);

// The ground: its light, then its paint (white on black), in LOT's frame (bake_lawson_dusk.py).
const lot = balanced('lot');
const W = 2048;
const H = 1216;
const lightPanel = await sharp(Buffer.from(Uint8Array.from(lot, squeeze)), { raw: { width: 1024, height: 608, channels: 3 } })
  .median(3).blur(0.7).resize(W, H, { kernel: 'cubic' }).png().toBuffer();
const at = (x, y) => `${((x + 32) / 54 * W).toFixed(1)},${(-y / 32 * H).toFixed(1)}`;
const line = (points, width = 0.13) => `<polyline points="${points.map(([x, y]) => at(x, y)).join(' ')}" stroke-width="${width / 54 * W}"/>`;
const paint = [];
for (const x of [-16, -13.4, -10.8, -8.7, -6.1, -3.5, 4.86, 7.44, 10.02]) {
  if (x === -3.5) continue; // the door's crossing is here
  paint.push(line([[x - 0.17, -9.1], [x - 0.17, -14.2]]), line([[x + 0.17, -9.1], [x + 0.17, -14.2]]));
}
for (let i = 0; i < 9; i += 1) paint.push(line([[-2.9, -7.6 - i * 0.62], [2.0, -7.6 - i * 0.62]], 0.26));
paint.push(line([[-3.2, -7.2], [-3.2, -13]]), line([[2.3, -7.2], [2.3, -13]]));
// The bays let by the month, along the back.
for (const x of [-31.5, -28.9, -26.3]) paint.push(line([[x, -0.5], [x, -5.4]]));
const paintPanel = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#000"/><g fill="none" stroke="#fff">${paint.join('')}</g></svg>`))
  .blur(0.6).png().toBuffer();
await sharp({ create: { width: W, height: H * 2, channels: 3, background: '#000' } })
  .composite([{ input: lightPanel, left: 0, top: 0 }, { input: paintPanel, left: 0, top: H }]).webp({ quality: 88, effort: 6 }).toFile(`${out}lot.webp`);

// What the low sun (red) and the open sky (green) are kept off, over the whole ground in view.
const [sunlit, open] = ['sun', 'open'].map((kind) => floats(`${forecourt}/shade-${kind}.npy`));
const across = 2048;
const shade = Buffer.alloc(sunlit.length * 3);
for (let i = 0; i < sunlit.length; i += 1) { shade[i * 3] = Math.round(sunlit[i] * 255); shade[i * 3 + 1] = Math.round(open[i] * 255); }
await sharp(shade, { raw: { width: across, height: sunlit.length / across, channels: 3 } }).blur(0.6).webp({ quality: 84, effort: 6 }).toFile(`${out}shade.webp`);

await sharp(`${asphalt}/diff.jpg`).resize(1024).webp({ quality: 66 }).toFile(`${out}asphalt-color.webp`);
const normal = await sharp(`${asphalt}/nor_gl.jpg`).resize(1024).removeAlpha().raw().toBuffer();
const rough = await sharp(`${asphalt}/rough.jpg`).resize(1024).greyscale().raw().toBuffer();
for (let i = 0; i < rough.length; i += 1) normal[i * 3 + 2] = rough[i];
await sharp(normal, { raw: { width: 1024, height: 1024, channels: 3 } }).webp({ quality: 66 }).toFile(`${out}asphalt-detail.webp`);

for (const file of ['lawson-dusk.glb', 'rider-light.bin', 'lot.webp', 'shade.webp', 'asphalt-color.webp', 'asphalt-detail.webp']) console.log(file, statSync(out + file).size);
