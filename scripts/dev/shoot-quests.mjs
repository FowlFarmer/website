// Screenshots of a page's 3D scene once it has fully loaded, from a dev server on port 5199.
//   npx vite --port 5199
//   node scripts/dev/shoot-quests.mjs OUTDIR NAME WIDTH HEIGHT rest,left,right,scroll700 [/quests] [--software]
// left and right hold the view at each end of its mouse sway; taller than wide is shot as a phone.
// It opens your Chrome (or CHROME_PATH). --software draws without a graphics card, which is very slow. Run one at a time.
import { chromium } from 'playwright-core';

const software = process.argv.includes('--software');
const [out, name, w, h, modes, path = '/quests'] = process.argv.slice(2).filter((arg) => arg !== '--software');
const [width, height] = [Number(w), Number(h)];
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  args: software ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [],
});
const phone = width < height;
const page = await (await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone })).newPage();
page.on('pageerror', (error) => console.log('page error:', error.message));
await page.addInitScript(() => {
  // Keep the 3D on, however slowly it loads.
  localStorage.setItem('scene-low-performance', 'false');
  const later = window.setTimeout.bind(window);
  window.setTimeout = (run, ms, ...rest) => later(run, ms > 1900 && ms <= 10000 ? 9e5 : ms, ...rest);
});
await page.goto(`http://localhost:5199${path}?sceneCapture`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.querySelector('[data-scene-loaded]') && window.__cherryScene?.yosemite
  && window.__cherryScene?.kitsune, null, { timeout: 80000 });
await page.waitForTimeout(9000);
for (const mode of modes.split(',')) {
  if (mode === 'left' || mode === 'right') {
    await page.mouse.move(mode === 'left' ? 1 : width - 2, height / 2);
    await page.evaluate((side) => {
      const { yosemite } = window.__cherryScene;
      yosemite.realUpdate ??= yosemite.update;
      yosemite.update = (x, y, time) => yosemite.realUpdate(side, 0, time);
    }, mode === 'left' ? -1 : 1);
    await page.waitForTimeout(7000);
  }
  if (mode.startsWith('scroll')) {
    await page.mouse.move(width * 0.3, height / 2);
    await page.mouse.wheel(0, Number(mode.slice(6)));
    await page.waitForTimeout(5000);
  }
  await page.screenshot({ path: `${out}/${name}-${mode}.png`, timeout: 30000 });
  console.log(`${out}/${name}-${mode}.png`);
}
await browser.close();
