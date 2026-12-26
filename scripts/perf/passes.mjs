// What each part of a frame costs: one moment frozen and drawn many times over, waiting for the chip to
// finish, with each part left out in turn, turn about, so that whatever else the machine is doing weighs on all.
//
//   node scripts/perf/passes.mjs [--path /self] [--device desktop|phone] [--rounds 5]
import { SITE, launch, openPage, options, waitForLoader } from './lib.mjs';

const { path = '/self', device = 'desktop', rounds = 5 } = options();
const browser = await launch();
const { page } = await openPage(browser, { device });
await page.addInitScript(() => localStorage.setItem('scene-low-performance', 'false'));
await page.goto(`${SITE}${path}`);
await waitForLoader(page);
await page.waitForTimeout(3000);
console.log(await page.evaluate(async (times) => {
  const it = window.__cherryScene;
  const { renderer, scene, draw } = it;
  const gl = renderer.getContext();
  it.held = 20;
  const { requestAnimationFrame: real } = window;
  await new Promise((resolve) => { real(() => real(resolve)); });
  window.requestAnimationFrame = () => 0; // drawn only by hand from here
  const { render } = renderer;
  const pixel = new Uint8Array(4);
  let skip = null;
  renderer.render = (what, camera) => { if (!skip?.(what, camera)) render.call(renderer, what, camera); };
  const meshes = [];
  scene.traverse((object) => { if (object.isMesh) meshes.push(object); });
  const named = (test) => meshes.filter((object) => test(object.material?.name ?? '', object));
  const without = {
    'nothing (all of it)': {},
    'the reflections': { skip: (what, camera) => what === scene && renderer.getRenderTarget() !== null },
    'the sky': { hide: named((name, object) => object.renderOrder === -15) },
    'the sky and Fuji': { skip: (what, camera) => what === scene && camera.layers.mask === 1 },
    'the street': { skip: (what, camera) => what === scene && camera.layers.mask === 2 },
    'the ground': { hide: meshes.filter((object) => object.material?.uniforms?.uMirrorMatrix) },
    'the models': { hide: named((name) => /^(Thing|Solid)/.test(name)) },
    'the town and wires': { hide: named((name) => /Town|Forecourt|Wires|Smoke|Crows/.test(name)) },
    'the petals': { skip: (what, camera) => camera.layers.mask === 4 },
  };
  let now = performance.now() + 1000;
  const go = (part) => {
    skip = part.skip ?? null;
    part.hide?.forEach((object) => { object.visible = false; });
    draw(now += 40);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const from = performance.now();
    for (let i = 0; i < 8; i += 1) draw(now += 40);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const each = (performance.now() - from) / 8;
    part.hide?.forEach((object) => { object.visible = true; });
    return each;
  };
  const taken = Object.fromEntries(Object.keys(without).map((name) => [name, []]));
  for (let i = 0; i < times; i += 1) for (const [name, part] of Object.entries(without)) taken[name].push(go(part));
  const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
  const all = middle(taken['nothing (all of it)']);
  return { size: `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`, 'ms a frame': all.toFixed(2), costs: Object.fromEntries(Object.entries(taken).slice(1).map(([name, list]) => [name, (all - middle(list)).toFixed(2)])) };
}, Number(rounds)));
await browser.close();
