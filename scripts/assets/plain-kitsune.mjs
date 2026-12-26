// Writes a plain copy of the seated figure that Blender can read (it can't read meshopt), for
// build-yosemite.py's `shelf` and `figure`.  node scripts/assets/plain-kitsune.mjs OUT.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const document = await io.read(new URL('../../public/models/kitsune/keria.glb', import.meta.url).pathname);
await document.transform(dequantize());
for (const extension of document.getRoot().listExtensionsUsed()) {
  if (/meshopt|quantization/.test(extension.extensionName)) extension.dispose();
}
await io.write(process.argv[2], document);
