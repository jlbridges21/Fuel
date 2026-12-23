#!/usr/bin/env node
/**
 * Puts real app screens into the App Store pictures, in the brand kit's style.
 *
 *   node scripts/build-store-screenshots.mjs
 *
 * Takes app-store/screenshots/raw/<name>.png (straight from the 6.9-inch Simulator, 1320×2868)
 * and writes app-store/screenshots/{6.9,6.5,6.3}-inch/. Costs nothing to run again.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const KIT = path.join(ROOT, "brandkit");
const SHOTS = path.join(ROOT, "app-store/screenshots");
const C = { sky: "#0A9BFF", blue: "#0066F5", deep: "#0B2C96", navy: "#0A1B4D" };

const SCREENS = [
  { raw: "meal", title: "Point at your plate.", sub: "Calories and macros from one photo.", bg: "28-store-bg-plate" },
  { raw: "home", title: "Your day at a glance.", sub: "Calories, macros and water, added up.", bg: "blue" },
  { raw: "log", title: "Log it your way.", sub: "Photo, label, barcode, voice or text.", bg: "navy" },
  { raw: "fix", title: "Fix it in a few words.", sub: "Estimates you can check and change.", bg: "blue" },
  { raw: "goals", title: "Targets that fit you.", sub: "Lose, maintain or build.", bg: "29-store-bg-restaurant" },
  { raw: "progress", title: "See your progress.", sub: "Trends for food, weight and activity.", bg: "30-store-bg-breakfast" },
  { raw: "weight", title: "Watch the trend.", sub: "Not the daily ups and downs.", bg: "navy" },
];
const SIZES = { "6.9-inch": [1320, 2868], "6.5-inch": [1284, 2778], "6.3-inch": [1206, 2622] };

const url = (file) => `file://${file}`;
const font = (family, weight, style, file) => `@font-face{font-family:${family};font-weight:${weight};font-style:${style};src:url(${url(path.join(KIT, "src/fonts", file))})}`;
const CSS = `${font("Rubik", 800, "italic", "Rubik-ExtraBoldItalic.ttf")}${font("Geist", 500, "normal", "Geist-Medium.ttf")}
*{box-sizing:border-box;margin:0}body{font-family:Geist;-webkit-font-smoothing:antialiased;overflow:hidden}
.cover{position:absolute;inset:0;background-size:cover;background-position:center}`;

function html({ raw, title, sub, bg }, w, h) {
  const s = w / 1320;
  const px = (n) => `${n * s}px`;
  const photo = path.join(KIT, "photography/web", `${bg}-2400.jpg`);
  const back = fs.existsSync(photo)
    ? `<div class="cover" style="background-image:url(${url(photo)})"></div><div class="cover" style="background:linear-gradient(180deg,rgba(10,27,77,.9) 0%,rgba(10,27,77,.6) 32%,rgba(10,27,77,.15) 60%,rgba(10,27,77,.35) 100%)"></div>`
    : `<div class="cover" style="background:${bg === "navy" ? C.navy : `linear-gradient(135deg,${C.sky} 0%,${C.blue} 45%,${C.deep} 100%)`}"></div>
       <img src="${url(path.join(KIT, "logo/pointandeat-mark-white.svg"))}" style="position:absolute;right:${px(-160)};top:${px(-120)};width:${px(900)};opacity:.1">`;
  const phoneW = 1000;
  const phoneH = ((phoneW - 48) * 2868) / 1320 + 48;
  return `<!doctype html><meta charset="utf-8"><style>${CSS}</style><body style="width:${w}px;height:${h}px;color:#fff">${back}
    <div style="position:absolute;left:${px(90)};right:${px(90)};top:${px(200)};text-align:center">
      <div style="font:italic 800 ${px(122)}/1.02 Rubik;letter-spacing:-.025em;text-wrap:balance">${title}</div>
      <div style="font-size:${px(54)};font-weight:500;opacity:.94;margin-top:${px(32)}">${sub}</div>
    </div>
    <div style="position:absolute;left:50%;transform:translateX(-50%);top:${px(690)};width:${px(phoneW)};height:${px(phoneH)};border-radius:${px(142)};background:#0D1220;padding:${px(24)};box-shadow:0 ${px(50)} ${px(120)} rgba(3,10,40,.45)">
      <div style="position:relative;height:100%;border-radius:${px(120)};overflow:hidden">
        <div class="cover" style="background-image:url(${url(path.join(SHOTS, "raw", `${raw}.png`))});background-position:top"></div>
        <div style="position:absolute;top:${px(28)};left:50%;transform:translateX(-50%);width:${px(270)};height:${px(78)};border-radius:${px(40)};background:#000"></div>
      </div></div>`;
}

const browser = await chromium.launch();
const temp = path.join(SHOTS, ".page.html");
for (const [folder, [width, height]] of Object.entries(SIZES)) {
  fs.rmSync(path.join(SHOTS, folder), { recursive: true, force: true });
  fs.mkdirSync(path.join(SHOTS, folder), { recursive: true });
  for (const [i, screen] of SCREENS.entries()) {
    if (!fs.existsSync(path.join(SHOTS, "raw", `${screen.raw}.png`))) throw new Error(`Missing app-store/screenshots/raw/${screen.raw}.png`);
    fs.writeFileSync(temp, html(screen, width, height));
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(url(temp));
    await page.evaluate(() => document.fonts.ready);
    const png = await page.screenshot();
    await page.close();
    // JPEG keeps the photos small and has no transparency, which Apple refuses.
    await sharp(png).flatten().jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toFile(path.join(SHOTS, folder, `${i + 1}-${screen.raw}.jpg`));
  }
}
fs.rmSync(temp, { force: true });
await browser.close();
console.log(`${SCREENS.length} pictures in each of ${Object.keys(SIZES).join(", ")}`);
