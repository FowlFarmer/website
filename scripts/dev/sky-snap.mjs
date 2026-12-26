// A still of the evening sky: node scripts/dev/sky-snap.mjs OUT.png [seconds] [left,right,bottom,top test-cut.png]
// With the last two, behind a test render of the mountains (build-yosemite.py ... test).
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';

const [out, time = 0, part, cut] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=metal'] });
const page = await browser.newPage();
page.on('console', (m) => m.type() === 'error' && !m.text().includes('404') && console.log(m.text().slice(0, 1500)));
page.on('pageerror', (e) => console.log(String(e)));
if (cut) await page.route('**/test-cut.png', (route) => route.fulfill({ path: cut }));
await page.goto(`${process.env.SITE ?? 'http://localhost:5199'}/scripts/dev/sky-snap.html?t=${time}${process.env.DIRECT ? "&direct" : ""}${part ? `&cut=${part}` : ''}`);
await page.waitForFunction('window.done', null, { timeout: 15000 }).catch(() => console.log('not drawn'));
const url = await page.evaluate(() => document.querySelector('canvas')?.toDataURL('image/png'));
if (url) writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
console.log('ms', await page.evaluate(() => window.took));
await browser.close();
