// What each part of a frame costs the graphics chip, by its own clock: every draw into every target timed
// (EXT_disjoint_timer_query_webgl2), so what else the machine is doing hardly shows. Needs the dev server.
//
//   node scripts/perf/passes.mjs [--path /self] [--device desktop|phone] [--seconds 4]
import { SITE, launch, openPage, options, waitForLoader } from './lib.mjs';

const { path = '/self', device = 'desktop', seconds = 4 } = options();
const browser = await launch({ args: ['--enable-webgl-developer-extensions', '--disable-gpu-driver-bug-workarounds', '--enable-privileged-webgl-extensions'] });
const { page } = await openPage(browser, { device });
await page.addInitScript(() => localStorage.setItem('scene-low-performance', 'false'));
await page.goto(`${SITE}${path}`);
await waitForLoader(page);
await page.waitForTimeout(2500);
console.log(await page.evaluate(async (ms) => {
  const { renderer } = window.__cherryScene;
  const gl = renderer.getContext();
  const clock = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!clock) return 'no timer queries here';
  const { render } = renderer;
  const waiting = [];
  const sums = {};
  let frames = 0;
  renderer.render = (scene, camera) => {
    const target = renderer.getRenderTarget();
    const name = `${scene.type}${scene.name ? `:${scene.name}` : ''} layers ${camera.layers.mask} ${target ? `into ${target.width}x${target.height}${target.samples ? ` x${target.samples}` : ''}` : 'to the screen'}`;
    if (gl.getQuery(clock.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) { render.call(renderer, scene, camera); return; }
    const query = gl.createQuery();
    gl.beginQuery(clock.TIME_ELAPSED_EXT, query);
    render.call(renderer, scene, camera);
    gl.endQuery(clock.TIME_ELAPSED_EXT);
    waiting.push([name, query]);
  };
  const until = performance.now() + ms;
  while (performance.now() < until) { await new Promise(requestAnimationFrame); frames += 1; }
  renderer.render = render;
  await new Promise((resolve) => setTimeout(resolve, 600));
  const read = {};
  waiting.forEach(([name, query]) => { if (gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) { (read[name] ??= []).push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6); } });
  let total = 0;
  Object.entries(read).forEach(([name, list]) => { const sum = list.reduce((a, b) => a + b, 0) / frames; total += sum; sums[name] = `${sum.toFixed(3)} ms a frame (${(list.length / frames).toFixed(2)} draws, middle one ${[...list].sort((a, b) => a - b)[list.length >> 1].toFixed(3)})`; });
  return { frames, total: total.toFixed(2), size: [gl.drawingBufferWidth, gl.drawingBufferHeight], ...sums };
}, Number(seconds) * 1000));
await browser.close();
