import * as THREE from 'three';
import { SEATED_KITSUNE_URLS } from '../experience/kitsuneFiles.js';
import { PHONE_HIGHLIGHT_BOOST } from '../experience/experienceStage.js';
import { createChimes } from '../experience/kitsuneChimes.js';
import { setStage } from '../../bootLoader.js';
import { markLoad, tuning } from '../frameStats.js';
import { KITSUNE_LAYER } from './sceneConfig.js';
import { YOSEMITE_FIGURE_LIGHT_URL, YOSEMITE_GRASS_URL, YOSEMITE_SHELF_URL, yosemiteShelfUrls } from './yosemiteFiles.js';
import { createYosemiteGrass } from './yosemiteGrass.js';
import { createYosemiteLedge } from './yosemiteLedge.js';

// Loading the kitsune for the quests page into the scene (CherryBlossomScene.jsx): his files from
// the downloads, built, his and his glow's shaders compiled (after the lighting, which changes
// which they compile to), his textures onto the GPU one a frame, his glow warmed once. Reports to
// the loading screen as it goes (`progress`, the stage), hands what it built to `onBuilt` (the
// kitsune, his glow, the chimes), then calls `onReady`, or `onFailed` if anything gave out.
export function loadKitsuneStage({
  renderer, scene, loader, fromDownloads, compiled, environmentLoaded, mobile,
  frame, restoreViewport, disposed, progress, onHover, onBuilt, onReady, onFailed,
}) {
  let kitsune = null;
  let kitsuneGlow = null;
  // His textures onto the GPU one a frame before he's first drawn, instead of all in that frame
  // (with the page's other work going on, a freeze of a few hundred ms as he loaded).
  const uploadGradually = (root) => new Promise((resolve) => {
    const textures = new Set();
    root?.traverse((object) => [].concat(object.material ?? []).forEach((material) => {
      Object.values(material).forEach((value) => { if (value?.isTexture) textures.add(value); });
      Object.values(material.uniforms ?? {}).forEach(({ value }) => { if (value?.isTexture) textures.add(value); });
    }));
    const queue = [...textures];
    const next = () => {
      if (disposed() || !queue.length) return resolve();
      renderer.initTexture(queue.shift());
      return window.requestAnimationFrame(next);
    };
    next();
  });
  // The ledge he sits on (yosemiteLedge.js).
  const texture = (url) => fromDownloads(url).then(() => new THREE.TextureLoader().loadAsync(url));
  const bytes = (url) => fromDownloads(url).then(() => new THREE.FileLoader().setResponseType('arraybuffer').loadAsync(url));
  const loadShelf = () => Promise.all([
    fromDownloads(YOSEMITE_SHELF_URL).then(() => loader.loadAsync(YOSEMITE_SHELF_URL)),
    bytes(YOSEMITE_GRASS_URL).catch(() => null),
    ...yosemiteShelfUrls(mobile).map(texture),
  ]).then(([shelf, grass, lit, facing]) => {
    const rock = createYosemiteLedge({ lit, facing, anisotropy: renderer.capabilities.getMaxAnisotropy() });
    shelf.scene.traverse((object) => {
      if (object.isMesh) object.material = rock;
    });
    // In a group of its own: the grass is told where it's rooted in the scene, not in the packed mesh.
    const ledge = new THREE.Group().add(shelf.scene);
    if (grass) ledge.add(createYosemiteGrass(new Float32Array(grass), rock.uniforms));
    return ledge;
  });
  // His own shade there, traced beforehand. Without it he's merely lit flat.
  const loadShade = () => bytes(YOSEMITE_FIGURE_LIGHT_URL).then((shade) => new Uint8Array(shade)).catch(() => null);
  const load = () => {
    markLoad('kitsune: requested');
    return Promise.all([import('../experience/kitsuneRig.js'), import('../experience/kitsuneHologram.js')])
      .then(([rig, hologram]) => Promise.all([
        Promise.all(SEATED_KITSUNE_URLS.map(fromDownloads)).then(() => rig.loadKitsuneAssets(loader, SEATED_KITSUNE_URLS)), loadShelf(), loadShade(),
      ]).then(([assets, shelf, shade]) => {
        if (disposed()) return undefined;
        markLoad('kitsune: downloaded');
        setStage('kitsune build');
        kitsune = rig.createKitsune(assets, {
          layer: KITSUNE_LAYER,
          highlightBoost: mobile ? PHONE_HIGHLIGHT_BOOST : 1,
          onHover,
          shelf,
          shade,
        });
        scene.add(kitsune.root);
        const chimes = createChimes();
        const size = frame();
        if (mobile) kitsune.setPhoneView(size.width / size.height);
        else kitsune.setAspect(size.width / size.height);
        kitsuneGlow = hologram.createGlowLayer(renderer, scene, kitsune.camera);
        kitsuneGlow.setSize(size.width, size.height, tuning.glowScale);
        onBuilt({ kitsune, glow: kitsuneGlow, chimes });
        markLoad('kitsune: built');
        progress('kitsune setup', 0.4);
        // The tails settle on their thread while his shaders compile.
        setStage('tail physics');
        kitsune.ready.then(() => setStage('kitsune shaders'));
        // After the lighting: it changes which shaders his materials compile to.
        return Promise.resolve(environmentLoaded).then(() => Promise.all([
          compiled(renderer.compileAsync(kitsune.root, kitsune.camera, scene), 'Kitsune shaders').then(() => setStage('glow shaders')),
          compiled(kitsuneGlow.compile(kitsune.camera), 'Glow shaders'), kitsune.ready,
        ]));
      }))
      .then(() => {
        setStage('textures');
        return uploadGradually(kitsune?.root);
      })
      .then(() => {
        if (disposed() || !kitsune) return;
        setStage('glow');
        kitsune.update(0, performance.now());
        kitsuneGlow.warm();
        restoreViewport();
        markLoad('kitsune: compiled');
        progress('kitsune setup', 1);
        onReady();
      })
      .catch((error) => {
        console.error('Unable to load the kitsune.', error);
        onFailed();
      });
  };
  return load();
}
