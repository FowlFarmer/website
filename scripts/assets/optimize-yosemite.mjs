// Packs what build-yosemite.py made into public/models/yosemite: the terrain and shelf meshes
// (simplified, quantized, meshopt), their baked pictures (WebP), and the camera the
// light was baked from.  node scripts/assets/optimize-yosemite.mjs WORK [terrain triangles] [parts]
// `parts`: any of terrain,sky,shelf,figure (all of them unless said); the rest stay as they are.
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { prune, quantize, reorder } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const [work, triangles = '64000', parts = 'terrain,sky,shelf,figure'] = process.argv.slice(2);
const packs = (part) => parts.split(',').includes(part);
const out = new URL('../../public/models/yosemite/', import.meta.url).pathname;
await mkdir(out, { recursive: true });
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const read = async (name, Type) => {
  const bytes = await readFile(path.join(work, name));
  return new Type(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
};

async function pack(name, positions, indices, uvs) {
  // Only the vertices still used.
  const order = new Map();
  const index = Uint32Array.from(indices, (vertex) => {
    if (!order.has(vertex)) order.set(vertex, order.size);
    return order.get(vertex);
  });
  const take = (source, size) => {
    const kept = new Float32Array(order.size * size);
    order.forEach((to, from) => { for (let k = 0; k < size; k += 1) kept[to * size + k] = source[from * size + k]; });
    return kept;
  };
  const document = new Document();
  const buffer = document.createBuffer();
  const accessor = (type, array) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const primitive = document.createPrimitive()
    .setAttribute('POSITION', accessor('VEC3', take(positions, 3)))
    .setIndices(accessor('SCALAR', index));
  if (uvs) primitive.setAttribute('TEXCOORD_0', accessor('VEC2', take(uvs, 2)));
  document.createScene().addChild(document.createNode(name).setMesh(document.createMesh(name).addPrimitive(primitive)));
  await document.transform(
    reorder({ encoder: MeshoptEncoder }),
    quantize({ quantizePosition: 16, quantizeTexcoord: 14 }),
    prune({ keepAttributes: true }),
  );
  document.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(path.join(out, `${name}.glb`), document);
  console.log(name, index.length / 3, 'triangles,', order.size, 'vertices');
}

if (packs('terrain')) {
  // The terrain simplifies as the eye sees it: measured in directions, with distance counting for
  // little, so triangles go where they shape a skyline rather than where the ground is big.
  const world = await read('terrain.positions', Float32Array);
  const seen = new Float32Array(world.length);
  for (let i = 0; i < world.length; i += 3) {
    const [east, north, up] = [world[i], world[i + 1], world[i + 2]];
    const level = Math.hypot(east, north);
    seen[i] = Math.atan2(east, north);
    seen[i + 1] = Math.atan2(up, level);
    seen[i + 2] = Math.log(level) * 0.06;
  }
  const [kept, error] = MeshoptSimplifier.simplify(await read('terrain.indices', Uint32Array), seen, 3, Number(triangles) * 3, 0.01);
  console.log('terrain error', error.toFixed(5));
  // East, north, up to the page's x (east), y (up), z (south).
  const turned = new Float32Array(world.length);
  for (let i = 0; i < world.length; i += 3) turned.set([world[i], world[i + 2], -world[i + 1]], i);
  await pack('terrain', turned, kept);
}
if (packs('shelf')) {
  // Already as light as it should be (build-ledge.py).
  await pack('shelf', await read('shelf.positions', Float32Array), await read('shelf.indices', Uint32Array), await read('shelf.uvs', Float32Array));
  await writeFile(path.join(out, 'grass.bin'), await readFile(path.join(work, 'grass.bin')));
}

const CROP = 0.8;
const picture = (from, to, width, quality) => sharp(path.join(work, from)).resize({ width }).webp({ quality, effort: 6, smartSubsample: true }).toFile(path.join(out, to));
if (packs('terrain')) {
  const bake = JSON.parse(await readFile(path.join(work, 'bake.json')));
  await Promise.all([
    // Wide screens never look below CROP of the picture, so theirs is cut there and kept sharp; an
    // upright phone sees all of it.
    sharp(path.join(work, 'terrain.png')).extract({ left: 0, top: 0, width: bake.width, height: Math.round(bake.height * CROP) })
      // The render's denoiser leaves it a touch soft.
      .sharpen({ sigma: 0.9, m1: 0.6, m2: 1.6 })
      .webp({ quality: 70, alphaQuality: 80, effort: 6 }).toFile(path.join(out, 'terrain.webp')),
    picture('terrain.png', 'terrain-mobile.webp', 2560, 64),
  ]);
  await writeFile(new URL('../../src/components/scene/yosemiteBake.json', import.meta.url), `${JSON.stringify({ ...bake, crop: CROP })}\n`);
}
if (packs('shelf')) {
  await Promise.all([
    ...[['', 4096, 66], ['-mobile', 1536, 66]].map(([size, width, quality]) => sharp(path.join(work, 'shelf-lit.png')).resize({ width })
      .sharpen({ sigma: 0.7, m1: 0.5, m2: 1.4 }).webp({ quality, effort: 6, smartSubsample: true }).toFile(path.join(out, `shelf-lit${size}.webp`))),
    // Only for the tails' glow: small will do. A measurement, not colours: smartSubsample keeps it from bleeding.
    picture('shelf-facing.png', 'shelf-facing.webp', 1536, 45),
    picture('shelf-facing.png', 'shelf-facing-mobile.webp', 768, 45),
  ]);
}
if (packs('sky')) await Promise.all([picture('sky.png', 'sky.webp', 3584, 88), picture('sky.png', 'sky-mobile.webp', 1792, 76)]);
if (packs('figure')) await writeFile(path.join(out, 'figure-light.bin'), await readFile(path.join(work, 'figure.light')));
for (const file of await readdir(out)) {
  console.log(file, ((await stat(path.join(out, file))).size / 1024).toFixed(0), 'KB');
}
