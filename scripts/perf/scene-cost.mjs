// What the 3D scene costs per frame at 60 frames a second, and with --against, another version of it turn about, so that
// whatever else the machine is doing weighs on both.
//
//   node scripts/perf/scene-cost.mjs [--path /self] [--device desktop|phone] [--rounds 6] [--against <another dev server's address>]
//
// Frames are let run as fast as they come, but the scene's clock is moved on exactly a sixtieth of a second
// at each, so every frame does just the work it would at 60 a second. The same page with only the falling
// petals drawn is taken off: what it costs a browser to show any moving picture behind this page. Needs the
// dev server.
import { SITE, launch, openPage, options, waitForLoader } from './lib.mjs';

const { path = '/self', device = 'desktop', rounds = 6, against } = options();
const browser = await launch({ args: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] });
// On a busy machine the page may give up on 3D: tried again, a few times.
const open = async (site, tries = 4) => {
  const { page } = await openPage(browser, { device });
  await page.addInitScript(() => localStorage.setItem('render-tuning', JSON.stringify({ frameCap: 0 })));
  await page.goto(`${site}${path}`);
  await waitForLoader(page);
  const there = await page.waitForFunction(() => window.__cherryScene?.renderer, null, { timeout: 6000 }).catch(() => null);
  if (!there && tries > 1) { await page.context().close(); return open(site, tries - 1); }
  if (!there) throw new Error(`No 3D scene at ${site}`);
  await page.waitForTimeout(5000);
  return page;
};
// One go: milliseconds a frame. `kind`: 'petals' (nothing else drawn), or as it is.
const pace = (page, kind) => page.evaluate(async (how) => {
  const it = window.__cherryScene;
  const { renderer } = it;
  const { render } = renderer;
  it.held ??= 20;
  renderer.render = (scene, camera) => {
    const petals = scene.isScene && camera.layers.mask === 4;
    if (petals) it.held += 1 / 60;
    if (petals || how !== 'petals') render.call(renderer, scene, camera);
  };
  const run = async (ms) => {
    let frames = 0;
    const from = performance.now();
    while (performance.now() - from < ms) { await new Promise(requestAnimationFrame); frames += 1; }
    return (performance.now() - from) / frames;
  };
  await run(400);
  const each = await run(1600);
  renderer.render = render;
  return each;
}, kind);

const first = await open(SITE);
const other = against && await open(against);
const taken = { petals: [], old: [], now: [] };
for (let i = 0; i < Number(rounds); i += 1) {
  if (other) {
    await other.bringToFront();
    taken.old.push(await pace(other, 'as is'));
  }
  await first.bringToFront();
  taken.petals.push(await pace(first, 'petals'));
  taken.now.push(await pace(first, 'as is'));
}
const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const [floor, old, now] = [taken.petals, taken.old, taken.now].map(middle);
console.log(Object.entries(taken).map(([name, list]) => `${name}: ${list.map((v) => v.toFixed(2)).join(' ')}`).join('\n'));
console.log(`${device}: ${now.toFixed(2)} ms a frame, petals alone ${floor.toFixed(2)}: the scene itself ${(now - floor).toFixed(2)}`);
if (other) console.log(`the other: ${old.toFixed(2)}, itself ${(old - floor).toFixed(2)}`);
await browser.close();
