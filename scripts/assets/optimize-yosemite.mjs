// Packs what build-yosemite.py made into public/models/yosemite: the terrain and shelf meshes
// (simplified, quantized, meshopt), their baked pictures and the clouds (WebP), and the camera the
// light was baked from.  node scripts/assets/optimize-yosemite.mjs WORK [terrain triangles]
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { prune, quantize, reorder } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const [work, triangles = '64000'] = process.argv.slice(2);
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
// The shelf's picture is laid straight down onto it, so it can lose triangles freely.
const slab = await read('shelf.positions', Float32Array);
const [slabKept, slabError] = MeshoptSimplifier.simplify(await read('shelf.indices', Uint32Array), slab, 3, 40000 * 3, 0.01);
console.log('shelf error', slabError.toFixed(5));
await pack('shelf', slab, slabKept, await read('shelf.uvs', Float32Array));

const CROP = 0.72;
const bake = JSON.parse(await readFile(path.join(work, 'bake.json')));
const picture = (from, to, width, quality) => sharp(path.join(work, from)).resize({ width }).webp({ quality, effort: 6, smartSubsample: true }).toFile(path.join(out, to));
await Promise.all([
  // Wide screens never look below CROP of the picture, so theirs is cut there and kept sharp; an
  // upright phone sees all of it.
  sharp(path.join(work, 'terrain.png')).extract({ left: 0, top: 0, width: bake.width, height: Math.round(bake.height * CROP) })
    .webp({ quality: 80, alphaQuality: 90, effort: 6 }).toFile(path.join(out, 'terrain.webp')),
  picture('terrain.png', 'terrain-mobile.webp', 3072, 74),
  // The maps' channels are measurements, not colours: smartSubsample keeps them from bleeding.
  ...['color', 'light', 'normal'].flatMap((map) => [
    picture(`shelf-${map}.png`, `shelf-${map}.webp`, map === 'normal' ? 2048 : 3072, map === 'normal' ? 82 : 78),
    picture(`shelf-${map}.png`, `shelf-${map}-mobile.webp`, 1536, 76),
  ]),
  picture('grain.png', 'grain.webp', 1024, 72),
  picture('sky.png', 'sky.webp', 4096, 80),
  picture('sky.png', 'sky-mobile.webp', 2048, 78),
]);
await writeFile(path.join(out, 'figure-light.bin'), await readFile(path.join(work, 'figure.light')));
await writeFile(new URL('../../src/components/scene/yosemiteBake.json', import.meta.url), `${JSON.stringify({ ...bake, crop: CROP })}\n`);
for (const file of await readdir(out)) {
  console.log(file, ((await stat(path.join(out, file))).size / 1024).toFixed(0), 'KB');
}
