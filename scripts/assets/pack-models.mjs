// The things on the street as models with their surfaces baked (render_forecourt.py's `model:`), to the page:
//
//   node scripts/assets/pack-models.mjs <folder>
//     public/models/lawson/things.glb: a mesh to each kind of surface of each thing, named `<thing>|<kind>`,
//     its picture the light it gives off: sRGB at half its brightness, as pack-lawson-town.mjs's
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions';
import { mergeDocuments, prune, quantize, reorder, unpartition, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const from = process.argv[2];
const out = new URL('../../public/models/lawson/things.glb', import.meta.url).pathname;
const SKY = [1.9, 1.75, 1.75]; // as pack-lawson-dusk.mjs
const RAISED = { 'rail left': 0.012, 'rail right': 0.012 }; // metres, so their feet lie on the flags, not in them
const half = (h) => { const e = (h >> 10) & 31; const v = e ? 2 ** (e - 15) * (1 + (h & 1023) / 1024) : 2 ** -14 * ((h & 1023) / 1024); return h & 0x8000 ? -v : v; };
const HALF = Float32Array.from({ length: 65536 }, (_, i) => half(i));
const encode = (x) => { const v = Math.min(1, Math.max(0, x / 2)); return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255); };

const things = readdirSync(from).filter((file) => /^model .*\.glb$/.test(file)).map((file) => file.slice(6, -4)).sort();
const doc = await io.read(`${from}/model ${things[0]}.glb`);
for (const thing of things.slice(1)) mergeDocuments(doc, await io.read(`${from}/model ${thing}.glb`));
const scene = doc.getRoot().listScenes()[0];
doc.getRoot().listScenes().slice(1).forEach((other) => { other.listChildren().forEach((node) => scene.addChild(node)); other.dispose(); });
doc.createExtension(EXTTextureWebP).setRequired(true);
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const [thing, kind] = node.getName().split('|');
  if (RAISED[thing]) node.setTranslation(node.getTranslation().map((v, axis) => v + (axis === 1 ? RAISED[thing] : 0)));
  const material = doc.createMaterial(node.getName());
  const file = `${from}/model ${thing} ${kind}.npy`;
  if (existsSync(file)) {
    const npy = readFileSync(file);
    const start = 10 + npy.readUInt16LE(8);
    const raw = new Uint16Array(npy.buffer.slice(npy.byteOffset + start, npy.byteOffset + npy.length));
    const size = Math.sqrt(raw.length / 4);
    const leaf = thing.startsWith('hedge') && [0.92, 1.22, 0.74]; // the scanned shrub is an autumn one
    const bytes = Buffer.alloc(size * size * 4);
    for (let i = 0; i < raw.length; i += 4) {
      for (let c = 0; c < 3; c += 1) bytes[i + c] = encode((HALF[raw[i + c]] + (leaf ? 0.0022 * leaf[c] : 0)) * SKY[c] * (leaf ? leaf[c] : 1));
      bytes[i + 3] = Math.round(Math.min(1, Math.max(0, HALF[raw[i + 3]])) * 255);
    }
    const picture = sharp(bytes, { raw: { width: size, height: size, channels: 4 } });
    const webp = await (kind === 'sheer' ? picture : picture.removeAlpha()).webp({ quality: 84, alphaQuality: 80, effort: 6, exact: true }).toBuffer();
    material.setBaseColorTexture(doc.createTexture(node.getName()).setImage(webp).setMimeType('image/webp'));
    console.log(node.getName(), size, webp.length);
  }
  mesh.listPrimitives().forEach((primitive) => {
    primitive.setMaterial(material);
    // Only what shines has any use for which way it faces.
    if (kind === 'plain' || kind === 'sheer') primitive.setAttribute('NORMAL', null);
    // Its place on the picture, a hair past its edge here and there: brought in, so it packs small.
    const at = primitive.getAttribute('TEXCOORD_0');
    if (at) at.setArray(Float32Array.from(at.getArray(), (v) => Math.min(1, Math.max(0, v))));
  });
}
await doc.transform(unpartition(), prune({ keepAttributes: true }), weld(), quantize({ quantizationVolume: 'mesh', quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12 }), reorder({ encoder: MeshoptEncoder, target: 'size' }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
await io.write(out, doc);
console.log('things.glb', statSync(out).size, things.join(', '));
