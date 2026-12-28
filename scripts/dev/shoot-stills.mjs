// Takes what the site shows with 3D off, from the live scene on a dev server on port 5199:
//   npx vite --port 5199
//   node scripts/dev/shoot-stills.mjs [home] [quests]    (both if neither's named)
// home: public/images/scene/snapshot-*.webp. quests (StaticKitsune.jsx): public/kitsune-stills/, for wide
// screens and for phones: `near`, the page's opening view; `far`, with the camera drawn back; near-tail-0 to 5,
// each tail lit, over `near`; and a map of each, of what's under the pointer. Take them again whenever the scene
// changes. It uses your Chrome (or CHROME_PATH), out of sight.
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const root = new URL('../../public/', import.meta.url).pathname;
const asked = process.argv.slice(2);
const wants = (what) => !asked.length || asked.includes(what);
const SITE = process.env.SITE ?? 'http://localhost:5199';
const SCREENS = {
  wide: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.5 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
};
const HOME = { ...SCREENS, wide: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 } };
const TAILS = 6;
const MAP = 4; // CSS pixels to a point of the maps
const FAR = 1.9; // screens scrolled (yosemiteFlight.js END)

const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const open = async (screen, path) => {
  const context = await browser.newContext(screen);
  const page = await context.newPage();
  page.on('pageerror', (error) => console.log('page error:', error.message));
  page.on('console', (message) => { if (/error|warning/.test(message.type()) && /scene|shader|WebGL|THREE|Unable|Loading screen|compiling/i.test(message.text())) console.log(message.text().slice(0, 300)); });
  await page.addInitScript((ratio) => {
    localStorage.setItem('scene-low-performance', 'false');
    localStorage.setItem('site-sound', 'off');
    localStorage.setItem('render-tuning', JSON.stringify({ pixelRatio: ratio }));
    // Keep the 3D on, however slowly it loads.
    const later = window.setTimeout.bind(window);
    window.setTimeout = (run, ms, ...rest) => later(run, ms > 1900 && ms <= 10000 ? 9e5 : ms, ...rest);
  }, screen.deviceScaleFactor);
  const from = Date.now();
  await page.goto(`${SITE}${path}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => performance.getEntriesByName('loader-hidden').length, null, { timeout: 90000 });
  console.log(path, `loaded in ${((Date.now() - from) / 1000).toFixed(1)} s`);
  return { context, page };
};

if (wants('home')) {
  for (const [kind, screen] of Object.entries(HOME)) {
    const { context, page } = await open(screen, '/self?sceneCapture');
    await page.waitForTimeout(1500);
    const saved = page.waitForResponse((response) => response.url().includes('/__scene-snapshot'));
    await page.getByRole('button', { name: 'Save background snapshot' }).evaluate((button) => button.click());
    console.log('home', kind, (await saved).status());
    await context.close();
  }
}

if (wants('quests')) {
  const out = `${root}kitsune-stills/`;
  await mkdir(out, { recursive: true });
  const layout = {};
  await Promise.all(Object.entries(SCREENS).map(async ([kind, screen]) => {
    const { context, page } = await open(screen, '/quests');
    const { width, height } = screen.viewport;
    await page.addStyleTag({ content: '#popup-root > :not(.cherry-blossom-scene):not(.blossom-atmosphere), .scene-editor-toggle, .sakura-cursor-canvas { visibility: hidden !important }' });
    await page.waitForTimeout(9000); // the alpenglow comes up, the tails settle
    // Everything stopped but the light on the tails.
    await page.evaluate(() => {
      const { kitsune } = window.__cherryScene;
      const [update, highlight] = [kitsune.update, kitsune.setHighlight];
      const now = performance.now();
      window.__cherryScene.held = 16; // (a phone's sway is at its middle then)
      window.__lit = -1;
      kitsune.update = (seconds, _, more) => update(seconds, now, { ...more, still: true });
      kitsune.setHighlight = () => highlight(window.__lit, window.__lit >= 0 ? 1 : 0);
    });
    const scroll = (screens) => page.evaluate((to) => {
      const phone = document.querySelector('.quests');
      const scroller = getComputedStyle(phone).position === 'fixed' ? phone : document.querySelector('.page-scroller');
      scroller.scrollTo({ top: to * innerHeight, behavior: 'instant' });
    }, screens);
    const shoot = async () => {
      const { data, info } = await sharp(await page.screenshot({ timeout: 60000 })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      return { data, info };
    };
    const picture = ({ data, info }) => sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } });
    // What's under each point: red, the tail (from 1); green, him.
    const map = async (name) => {
      const [across, down] = [Math.ceil(width / MAP), Math.ceil(height / MAP)];
      const points = await page.evaluate(([across, down]) => {
        const { kitsune, experienceStage } = window.__cherryScene;
        const found = [];
        for (let row = 0; row < down; row += 1) {
          for (let column = 0; column < across; column += 1) {
            const x = ((column + 0.5) / across) * 2 - 1, y = 1 - ((row + 0.5) / down) * 2;
            kitsune.pointer(x, y, 0, true);
            found.push(experienceStage.hovered + 1, kitsune.hits(x, y) ? 255 : 0, 0);
          }
        }
        kitsune.pointer(null);
        return found;
      }, [across, down]);
      await sharp(Buffer.from(points), { raw: { width: across, height: down, channels: 3 } }).png({ compressionLevel: 9 }).toFile(`${out}${kind}-${name}-map.png`);
    };

    await scroll(0);
    await page.waitForTimeout(3000);
    const near = await shoot();
    await picture(near).webp({ quality: 84, effort: 6 }).toFile(`${out}${kind}-near.webp`);
    const lit = [];
    for (let tail = 0; tail < TAILS; tail += 1) {
      await page.evaluate((index) => { window.__lit = index; }, tail);
      await page.waitForTimeout(1800);
      lit.push(await shoot());
    }
    await page.evaluate(() => { window.__lit = -1; });
    await map('near');
    // Only where the light changes anything, fading out where it hardly does.
    const { width: w, height: h } = near.info;
    const masks = [];
    let [left, top, right, bottom] = [w, h, 0, 0];
    for (const { data } of lit) {
      const differs = Buffer.alloc(w * h);
      for (let i = 0; i < w * h; i += 1) {
        differs[i] = Math.max(Math.abs(data[i * 3] - near.data[i * 3]), Math.abs(data[i * 3 + 1] - near.data[i * 3 + 1]), Math.abs(data[i * 3 + 2] - near.data[i * 3 + 2]));
      }
      const soft = await sharp(differs, { raw: { width: w, height: h, channels: 1 } }).blur(6).extractChannel(0).raw().toBuffer();
      for (let i = 0; i < w * h; i += 1) {
        soft[i] = Math.min(255, Math.max(0, (soft[i] - 1) * 64));
        if (!soft[i]) continue;
        const x = i % w, y = Math.floor(i / w);
        left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
      masks.push(soft);
    }
    const box = { left, top, width: right - left + 1, height: bottom - top + 1 };
    for (let tail = 0; tail < TAILS; tail += 1) {
      const whole = await picture(lit[tail]).joinChannel(masks[tail], { raw: { width: w, height: h, channels: 1 } }).png().toBuffer();
      await sharp(whole).extract(box).webp({ quality: 82, alphaQuality: 80, effort: 6 }).toFile(`${out}${kind}-near-tail-${tail}.webp`);
    }

    await scroll(FAR);
    await page.waitForTimeout(6000);
    await picture(await shoot()).webp({ quality: 84, effort: 6 }).toFile(`${out}${kind}-far.webp`);
    await map('far');
    layout[kind] = { aspect: w / h, tails: { left: left / w, top: top / h, width: box.width / w, height: box.height / h } };
    console.log('quests', kind, `${w}×${h}`, JSON.stringify(layout[kind]));
    await context.close();
  }));
  await writeFile(`${out}layout.json`, `${JSON.stringify(layout)}\n`);
}
await browser.close();
