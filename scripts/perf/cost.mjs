// What a frame costs the graphics chip, whole and by part, at each place the page can be: one page, drawn by
// hand on a clock of its own, waiting for the chip to finish. With each part left out in turn, turn about,
// so that whatever else the machine is doing weighs on all alike. Then the same frames one at a time, for spikes.
//
//   node scripts/perf/cost.mjs [--device desktop|phone] [--rounds 5] [--parts] [--only quests] [--ratio 2]
//
// Needs the dev server (SITE): it reaches into the scene.
import { SITE, launch, openPage, options, waitForLoader } from './lib.mjs';

const { device = 'desktop', rounds = 5, parts = false, only, ratio } = options();
const PLACES = {
  home: { path: '/self', along: 0 },
  'flight: up': { path: '/self', along: 0.3 },
  'flight: into streaks': { path: '/quests', along: 0.42 },
  'flight: streaks': { path: '/quests', along: 0.5 },
  'flight: down': { path: '/quests', along: 0.75 },
  quests: { path: '/quests', along: 1 },
  'quests, scrolled': { path: '/quests', along: 1, scroll: 1.6 },
};
const browser = await launch();
for (const [name, place] of Object.entries(PLACES)) {
  if (only && !name.startsWith(only)) continue;
  const { context, page, errors } = await openPage(browser, { device });
  if (ratio) await page.addInitScript((value) => localStorage.setItem('render-tuning', JSON.stringify({ pixelRatio: Number(value) })), ratio);
  await page.goto(`${SITE}${place.path}`);
  await waitForLoader(page);
  await page.waitForTimeout(2500);
  if (place.scroll) {
    await page.evaluate((screens) => { const it = document.querySelector('.page-scroller'); it.scrollTop = innerHeight * screens; }, place.scroll);
    await page.waitForTimeout(2500);
  }
  if (!await page.evaluate(() => Boolean(window.__cherryScene))) {
    console.log(name, 'no scene:', await page.evaluate(() => ({ at: location.pathname, stored: { ...localStorage }, canvases: document.querySelectorAll('canvas').length, hidden: document.hidden })), errors);
    await context.close();
    continue;
  }
  const result = await page.evaluate(async ({ along, times, parts }) => {
    const it = window.__cherryScene;
    const { renderer, scene, draw } = it;
    const gl = renderer.getContext();
    it.along = along;
    it.held = 30;
    const real = window.requestAnimationFrame;
    await new Promise((resolve) => { real(() => real(resolve)); });
    window.requestAnimationFrame = () => 0; // drawn only by hand from here
    const pixel = new Uint8Array(4);
    const wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    let now = performance.now() + 1000;
    const step = () => { it.held += 1 / 60; draw(now += 1000 / 60); };
    const { render } = renderer;
    let skip = null;
    renderer.render = (what, camera) => { if (!skip?.(what, camera)) render.call(renderer, what, camera); };
    const code = (what) => what.material?.fragmentShader ?? '';
    const meshes = [];
    const gather = (root) => root?.traverse((object) => { if (object.isMesh) meshes.push(object); });
    gather(scene);
    gather(it.yosemite?.scene);
    const named = (test) => meshes.filter((object) => test(object.material?.name ?? '', object, object.material?.fragmentShader ?? ''));
    const without = !parts ? {} : along > 0.5 ? {
      'the clouds worked out': { skip: (what) => /lobe\(|sunward\(/.test(code(what)) },
      'the sky': { hide: named((_, object, shader) => /evening\(/.test(shader)) },
      'the mountains': { hide: named((_, object, shader) => /vBaked/.test(shader)) },
      'him, all': { skip: (what, camera) => (what === scene && camera === it.kitsune.camera) || /tDrawn/.test(code(what)) || /TAPS|t4/.test(code(what)) },
      'him, drawn': { skip: (what, camera) => what === scene && camera === it.kitsune.camera },
      'his bloom': { skip: (what) => /lit\(vec2 at\)|TAPS|t4/.test(code(what)) },
      'the ledge': { hide: named((_, object, shader) => /uniform sampler2D facing/.test(shader)) },
      'the grass': { hide: named((label, object) => object.name === 'Grass') },
      'the tails': { hide: named((_, object) => Boolean(object.material?.uniforms?.tailNodes)) },
    } : {
      'the reflections': { skip: (what, camera) => what === scene && camera.layers.mask === 32 },
      'the cloud worked out': { skip: (what) => /float cover\(/.test(code(what)) && !what.parent },
      'the sky': { hide: named((_, object) => object.renderOrder === -15) },
      'the sky and Fuji': { skip: (what, camera) => what === scene && camera.layers.mask === 1 },
      'the street': { skip: (what, camera) => what === scene && camera.layers.mask === 2 },
      'the ground': { hide: meshes.filter((object) => object.material?.uniforms?.uMirrorMatrix) },
      'the models': { hide: named((label) => /^(Thing|Solid)/.test(label)) },
      'the town and wires': { hide: named((label) => /Town|Forecourt|Wires|Smoke|Crows/.test(label)) },
      'the petals': { skip: (what, camera) => camera.layers.mask === 4 },
    };
    const COUNT = 24;
    const go = (part) => {
      skip = part.skip ?? null;
      part.hide?.forEach((object) => { object.visible = false; });
      step();
      wait();
      const from = performance.now();
      let made = 0;
      for (let i = 0; i < COUNT; i += 1) { const a = performance.now(); step(); made += performance.now() - a; }
      wait();
      const each = (performance.now() - from) / COUNT;
      part.hide?.forEach((object) => { object.visible = true; });
      skip = null;
      return [each, made / COUNT];
    };
    const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
    const all = [], cpu = [];
    const taken = Object.fromEntries(Object.keys(without).map((each) => [each, []]));
    for (let i = 0; i < times; i += 1) {
      const [each, made] = go({});
      all.push(each);
      cpu.push(made);
      for (const [label, part] of Object.entries(without)) taken[label].push(each - go(part)[0]);
    }
    // One at a time, over a whole round of the clouds.
    const single = [];
    for (let i = 0; i < 330; i += 1) { const from = performance.now(); step(); wait(); single.push(performance.now() - from); }
    const sorted = [...single].sort((a, b) => a - b);
    const slowest = single.map((ms, i) => [i, +ms.toFixed(1)]).sort((a, b) => b[1] - a[1]).slice(0, 6).map((each) => each.join(': ')).join(', ');
    const whole = middle(all);
    return {
      size: `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`, frame: +whole.toFixed(2), submitting: +middle(cpu).toFixed(2),
      alone: { median: +sorted[165].toFixed(1), p95: +sorted[313].toFixed(1), slowest }, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
      parts: Object.fromEntries(Object.entries(taken).map(([label, list]) => [label, +middle(list).toFixed(2)])),
    };
  }, { along: place.along, times: Number(rounds), parts });
  console.log(name, JSON.stringify(result, null, parts ? 1 : 0));
  if (errors.length) console.log('  errors:', errors.join('\n    '));
  await context.close();
}
await browser.close();
