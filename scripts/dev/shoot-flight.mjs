// Stills of the quests page along its scroll, and whether its camera ever turns back, from a dev server
// on port 5199: node scripts/dev/shoot-flight.mjs OUTDIR 0,0.8,1.9 [bare]   (screens scrolled; bare: no page over it)
// DENSE=2 for a Retina screen's pixels.
import { chromium } from 'playwright-core';
const [out, stops, kind = ''] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome' });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: Number(process.env.DENSE ?? 1) })).newPage();
page.on('pageerror', (error) => console.log('page error:', error.message));
await page.addInitScript(() => localStorage.setItem('scene-low-performance', 'false'));
await page.goto('http://localhost:5199/quests', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__flight && document.querySelector('[data-scene-loaded]'), null, { timeout: 60000 });
await page.waitForTimeout(3500);
if (kind) await page.addStyleTag({ content: '.quests, .navbar, .scene-performance-control, .scene-editor-toggle, .frame-meter { visibility: hidden !important }' });
for (const stop of stops.split(',')) {
  await page.evaluate((y) => document.querySelector('.page-scroller').scrollTo(0, y * innerHeight), Number(stop));
  await page.waitForTimeout(2200);
  console.log(stop, JSON.stringify(await page.evaluate(() => Object.fromEntries(Object.entries(window.__flight.now).map(([k, v]) => [k, +v.toFixed(2)])))));
  await page.screenshot({ path: `${out}/f${kind}${stop}.png` });
}
// Whether it ever turns back, over the whole scroll.
if (kind) { await browser.close(); process.exit(); }
const turns = await page.evaluate(async () => {
  const scroller = document.querySelector('.page-scroller');
  scroller.scrollTo(0, 0);
  await new Promise((resolve) => setTimeout(resolve, 2500));
  const seen = [];
  for (let i = 0; i <= 200; i += 1) {
    scroller.scrollTo(0, i * 0.0125 * innerHeight);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    seen.push([window.__flight.now.round, window.__flight.now.heading]);
  }
  // How far it ever falls back from the furthest it had turned, in degrees.
  const back = (k, sign) => { let most = -Infinity; return Math.max(...seen.map((now) => { most = Math.max(most, now[k] * sign); return most - now[k] * sign; })); };
  return { round: seen.map((v) => +v[0].toFixed(1)).filter((v, i) => i % 25 === 0), heading: seen.map((v) => +v[1].toFixed(1)).filter((v, i) => i % 25 === 0), mostBack: [back(0, -1), back(1, 1)] };
});
console.log(JSON.stringify(turns));
await browser.close();
