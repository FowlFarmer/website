// The things near the viewer that are real shapes, from Blender (render_forecourt.py's `solid:`) to the page:
//
//   node scripts/assets/pack-solid.mjs <solid.glb> ...
//     public/models/lawson/solid.glb: a mesh to each kind of surface; its own colour and the soft light
//     on it in each corner, in 8 bits, as pack-lawson-dusk.mjs stores light
import { statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, mergeDocuments, prune, quantize, reorder, unpartition, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const out = new URL('../../public/models/lawson/solid.glb', import.meta.url).pathname;
const SKY = [1.9, 1.75, 1.75]; // as pack-lawson-dusk.mjs
const clamp = (v) => Math.min(1, Math.max(0, v));
const light = (v) => Math.round(Math.sqrt(Math.max(0, v) / (1 + Math.max(0, v))) * 255);
const own = (v) => Math.round((clamp(v) <= 0.0031308 ? clamp(v) * 12.92 : 1.055 * clamp(v) ** (1 / 2.4) - 0.055) * 255);

const [first, ...rest] = process.argv.slice(2);
const doc = await io.read(first);
for (const file of rest) mergeDocuments(doc, await io.read(file));
const scene = doc.getRoot().listScenes()[0];
doc.getRoot().listScenes().slice(1).forEach((other) => { other.listChildren().forEach((node) => scene.addChild(node)); other.dispose(); });
await doc.transform(unpartition());
const buffer = doc.getRoot().listBuffers()[0];
for (const mesh of doc.getRoot().listMeshes()) for (const primitive of mesh.listPrimitives()) {
  const eight = (name, encode) => {
    const from = primitive.getAttribute(name);
    const bytes = new Uint8Array(from.getCount() * 4);
    const value = [];
    for (let i = 0; i < from.getCount(); i += 1) { from.getElement(i, value); for (let c = 0; c < 3; c += 1) bytes[i * 4 + c] = encode(value[c], c); }
    return doc.createAccessor().setType('VEC4').setNormalized(true).setArray(bytes).setBuffer(buffer);
  };
  const [lit, colored] = [eight('_LIT', (v, c) => light(v * SKY[c])), eight('_OWN', own)];
  primitive.listSemantics().filter((name) => !/^(POSITION|NORMAL)$/.test(name)).forEach((name) => primitive.setAttribute(name, null));
  primitive.setAttribute('_LIGHT', lit).setAttribute('_OWN', colored);
}
await doc.transform(prune({ keepAttributes: true }), dedup(), weld(), quantize({ quantizationVolume: 'mesh', quantizePosition: 14, quantizeNormal: 8, pattern: /^(POSITION|NORMAL)$/ }), reorder({ encoder: MeshoptEncoder, target: 'size' }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
await io.write(out, doc);
for (const mesh of doc.getRoot().listMeshes()) console.log(mesh.getName(), mesh.listPrimitives().reduce((n, p) => n + p.getIndices().getCount() / 3, 0));
console.log('solid.glb', statSync(out).size);
