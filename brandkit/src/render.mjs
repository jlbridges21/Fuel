import { chromium } from '/Users/jlbridges21/Desktop/coding/Fuel/node_modules/playwright/index.mjs';
import { mkdirSync } from 'node:fs'; import { dirname } from 'node:path';
let browser;
export async function open() { browser ??= await chromium.launch(); return browser; }
export async function close() { await browser?.close(); browser = null; }
/** Render an SVG string or full HTML document to a PNG of exactly w×h. */
export async function png(content, w, h, out, { transparent = false, wait = 0 } = {}) {
  const b = await open();
  const page = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const html = content.trim().startsWith('<svg')
    ? `<!doctype html><html><body style="margin:0;background:transparent">${content.replace(/<svg /, `<svg style="display:block;width:${w}px;height:${h}px" `).replace(/ width="[^"]+" height="[^"]+"/, '')}</body></html>`
    : content;
  await page.setContent(html, { waitUntil: 'load' });
  if (wait) await page.waitForTimeout(wait);
  await page.evaluate(() => document.fonts?.ready);
  mkdirSync(dirname(out), { recursive: true });
  await page.screenshot({ path: out, omitBackground: transparent, clip: { x: 0, y: 0, width: w, height: h } });
  await page.close();
}
