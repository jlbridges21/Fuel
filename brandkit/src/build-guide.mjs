// Brand guide: brand-guide/brand-guide.html + brand-guide.pdf
import { iconBody, symbol, lockupAt, C } from './mark.mjs';
import { open, close } from './render.mjs';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';

const ROOT = '/Users/jlbridges21/Desktop/coding/Fuel/brandkit';
const OUT = `${ROOT}/brand-guide`;
mkdirSync(OUT, { recursive: true });
const ICON = (px, mode = 'color', r = 230) => `<svg width="${px}" height="${px}" viewBox="0 0 1024 1024">${iconBody({ mode, radius: r })}</svg>`;
const LOGO = (h, cw = 'color', k = 'horizontal') => lockupAt(k, cw, h);
const ph = (id) => `../photography/web/${id}-1200.jpg`;
const has = (p) => existsSync(`${ROOT}/${p.replace('../', '')}`);

const W = 1600, H = 1000;
const page = (title, num, body, { dark = false } = {}) => `<section class="pg${dark ? ' dark' : ''}">
  <header><span class="num">${num}</span><span class="ttl">${title}</span><span class="brand">${LOGO(26, dark ? 'white' : 'color')}</span></header>
  <div class="body">${body}</div></section>`;

const swatches = [
  ['Scan Sky', C.sky, 'Gradient start, highlights'], ['Point Blue', C.blue, 'Primary, the “&”, buttons'], ['Deep Blue', C.deep, 'Gradient end, pressed'],
  ['Navy Ink', C.navy, 'Wordmark, headlines, text'], ['Plate', C.plate, 'Soft fills, chips'], ['Mist', C.mist, 'Section backgrounds'],
  ['Paper', C.paper, 'Page background'], ['Slate', C.slate, 'Secondary text'], ['Night', C.night, 'Dark mode'],
  ['Protein', C.protein, 'Protein data'], ['Carbs', C.carbs, 'Carb data'], ['Fat', C.fat, 'Fat data, success'],
];
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(' ');

const pages = [
  `<section class="pg cover grad"><div style="position:absolute;right:-120px;bottom:-160px;opacity:.12"><svg width="820" height="820" viewBox="0 0 1024 1024">${symbol('#fff', { shade: false })}</svg></div>
    <div style="position:absolute;left:120px;top:120px">${LOGO(110, 'white', 'horizontal')}</div>
    <div style="position:absolute;left:120px;bottom:140px;color:#fff"><div class="h" style="font-size:96px">Brand guide</div><div style="font-size:30px;opacity:.9;margin-top:18px">Logo, color, type, icons, photography and voice · Version 1.0 · December 2026</div></div></section>`,

  page('Our logo', '01', `<div class="split"><div class="tile" style="background:#fff;height:620px">${LOGO(360, 'color', 'stacked')}</div>
    <div class="txt"><h2>One mark, built to be pointed at.</h2><p>The symbol is a camera viewfinder framing a plate, with a fork and knife either side: point your phone at a meal and it’s logged. The wordmark is set in Rubik Bold Italic, with the “&” in Point Blue.</p>
    <p>Always use the supplied files in <code>logo/</code>. The wordmark is converted to outlines, so never retype it.</p>
    <h3>Lockups</h3><ul><li><b>Stacked</b> — app store, splash, square spaces</li><li><b>Horizontal</b> — website header, email, banners</li><li><b>Mark</b> — app icon, avatar, favicon</li><li><b>Wordmark</b> — when the icon already appears nearby</li></ul></div></div>`),

  page('Logo colorways', '02', `<div class="g4">
    ${[['color', '#fff', 'Full color', 'Default on white and light backgrounds'], ['white', 'linear-gradient(135deg,#0A9BFF,#0066F5 45%,#0B2C96)', 'White', 'On the gradient, navy or photos'], ['navy', C.mist, 'Navy', 'One-color print, light tints'], ['black', '#fff', 'Black', 'Fax, receipts, engraving, newspaper']]
      .map(([cw, bg, t, d]) => `<div><div class="tile" style="background:${bg};height:300px;flex-direction:column;gap:46px">${LOGO(80, cw, 'mark')}${LOGO(64, cw)}</div><h3>${t}</h3><p>${d}</p></div>`).join('')}</div>`),

  page('Clear space and size', '03', `<div class="split"><div class="tile" style="background:${C.mist};height:560px"><div style="padding:90px;border:3px dashed #7FA6F0;border-radius:14px;position:relative">${LOGO(100)}
     <span class="dim" style="left:0;top:50%;width:90px">¼</span><span class="dim" style="right:0;top:50%;width:90px">¼</span></div></div>
    <div class="txt"><h2>Give it room.</h2><p>Keep clear space equal to a quarter of the icon’s height on every side. Text, edges and other logos stay outside it.</p>
    <h3>Minimum sizes</h3><table><tr><td>Icon (screen)</td><td>16 px, use the favicon version below 32 px</td></tr><tr><td>Horizontal lockup</td><td>96 px wide</td></tr><tr><td>Stacked lockup</td><td>64 px wide</td></tr><tr><td>Print</td><td>Icon 10 mm / 0.4 in</td></tr></table>
    <h3>Edge margins in layouts</h3><p>Keep text and graphics at least 7% of the canvas width from any edge, and outside each platform’s crop and UI zones (story bars, avatars, Play safe area).</p></div></div>`),

  page('Logo misuse', '04', `<div class="g4">${[
      ['transform:scaleX(1.4)', 'Don’t stretch or squash'], ['transform:rotate(-12deg)', 'Don’t rotate'], ['filter:hue-rotate(140deg)', 'Don’t recolor'], ['filter:drop-shadow(8px 8px 0 #FF6B4A)', 'Don’t add effects']]
      .map(([css, t]) => `<div><div class="tile" style="background:#fff;height:260px"><div style="${css}">${LOGO(48)}</div></div><h3 class="no">✕ ${t}</h3></div>`).join('')}
    ${has('../photography/36-social-steak.png') ? `<div><div class="tile cover" style="height:260px;background-image:url(${ph('36-social-steak')})">${LOGO(48)}</div><h3 class="no">✕ Don’t place full color on busy photos</h3></div>` : ''}
    <div><div class="tile" style="background:#fff;height:260px"><span style="font-family:Georgia;font-size:44px;color:${C.navy}">Point &amp; Eat</span></div><h3 class="no">✕ Don’t retype the wordmark</h3></div>
    <div><div class="tile" style="background:${C.deep};height:260px">${LOGO(48, 'navy')}</div><h3 class="no">✕ Don’t use low contrast</h3></div>
    <div><div class="tile" style="background:#fff;height:260px;gap:16px">${ICON(54)}<span style="font:700 32px Geist;color:${C.navy};white-space:nowrap">Point and Eat</span></div><h3 class="no">✕ Don’t rebuild the lockup</h3></div></div>`),

  page('Color', '05', `<div class="g6">${swatches.map(([n, h, u]) => `<div class="sw"><div style="background:${h};height:150px;${h === C.paper || h === C.mist ? 'border-bottom:1px solid #E3E8F2' : ''}"></div><div class="m"><b>${n}</b><code>${h}</code><code>RGB ${rgb(h)}</code><span>${u}</span></div></div>`).join('')}</div>
    <div class="grad" style="height:110px;border-radius:18px;margin-top:28px;display:flex;align-items:center;padding:0 36px;color:#fff;font-size:22px"><b style="margin-right:14px">Signature gradient</b> 135° · #0A9BFF 0% → #0066F5 45% → #0B2C96 100% · icon, hero bands, store backgrounds · never behind body text</div>`),

  page('Typography', '06', `<div class="split"><div class="txt"><div class="h" style="font-size:120px;line-height:.95;color:${C.navy}">Point at your plate.</div>
     <p style="margin-top:28px"><b>Rubik Bold / ExtraBold Italic</b> — headlines, the wordmark, short punchy lines. Tight tracking (−2%), sentence case, a full stop for confidence.</p></div>
    <div class="txt"><div style="font:400 30px/1.5 Geist;color:${C.navy}">Take a photo of your meal and Point &amp; Eat estimates its calories, protein, carbs and fat. Check the label when accuracy matters.</div>
     <div style="font:600 64px Geist;margin-top:30px;font-variant-numeric:tabular-nums;color:${C.navy}">1,840 <span style="font-size:30px;color:${C.slate}">kcal · 142 g protein</span></div>
     <p style="margin-top:22px"><b>Geist 400 / 500 / 600</b> — body copy, UI, and every number (use tabular figures). Both fonts are free for commercial use under the SIL Open Font License; files are in <code>src/fonts/</code>.</p>
     <table style="margin-top:20px"><tr><td>Display</td><td>Rubik 800 italic · 48–120 px</td></tr><tr><td>Subhead</td><td>Rubik 700 · 22–32 px</td></tr><tr><td>Body</td><td>Geist 400 · 16–18 px / 1.55</td></tr><tr><td>Label</td><td>Geist 600 · 12–13 px, uppercase +6%</td></tr></table></div></div>`),

  page('App icons', '07', `<div class="g4">
    <div><div class="tile" style="background:#EEF1F6;height:300px">${ICON(220)}</div><h3>iOS light</h3><p>1024 px, square, opaque. iOS rounds the corners.</p></div>
    <div><div class="tile" style="background:#EEF1F6;height:300px">${ICON(220, 'dark')}</div><h3>iOS dark</h3><p>Glyph in a light blue gradient on near-black.</p></div>
    <div><div class="tile" style="background:#EEF1F6;height:300px">${ICON(220, 'tinted')}</div><h3>iOS tinted</h3><p>White glyph on black; iOS applies the user’s tint.</p></div>
    <div><div class="tile" style="background:#EEF1F6;height:300px"><div style="width:220px;height:220px;border-radius:50%;overflow:hidden">${ICON(220, 'color', 0)}</div></div><h3>Android adaptive</h3><p>Separate foreground, background and monochrome layers.</p></div></div>
    <p style="margin-top:26px">Files: <code>app-icons/ios/AppIcon.appiconset</code> (drop into Xcode), <code>app-icons/android/res</code> (drop into <code>android/app/src/main/res</code>), <code>web/</code> for favicons and PWA icons.</p>`),

  page('Photography', '08', `<div class="g3p">${['01-web-home-hero', '03-web-feature-photo-scan', '15-blog-protein', '11-web-how-eat', '35-social-burrito-bowl', '43-brand-photo-style'].filter((i) => has(ph(i))).map((i) => `<div class="cover" style="background-image:url(${ph(i)})"></div>`).join('')}</div>
    <div class="cols3"><div><h3>Real, bright, appetising</h3><p>Natural daylight, true color, shallow depth of field. Food is the hero; people are relaxed and candid.</p></div>
    <div><h3>A touch of blue</h3><p>A blue napkin, glass or plate rim ties photos to the brand. Light oak and pale stone surfaces.</p></div>
    <div><h3>Phones show the back</h3><p>Never fake app screens in photos. Real screens are composited only from real app captures.</p></div></div>`),

  page('Voice and claims', '09', `<div class="split"><div class="txt"><h2>Clear, warm, honest.</h2><p>We talk like a helpful friend who knows food: short sentences, plain words, no guilt and no hype. Every calorie number is an <b>estimate</b>.</p>
    <h3>Taglines</h3><ul><li>Point at your plate.</li><li>Point. Snap. Eat.</li><li>Calories and macros from a photo.</li></ul></div>
    <div><table class="claims"><tr><th>Say</th><th>Don’t say</th></tr>
    <tr><td>“Estimates calories and macros from a photo”</td><td>“Accurate to X%” or “clinically proven” without tested evidence</td></tr>
    <tr><td>“Helps you track what you eat”</td><td>“Lose X pounds in Y days” or any guaranteed result</td></tr>
    <tr><td>“Built by a father and son”</td><td>“Doctor recommended” or “dietitian approved” without a real endorsement</td></tr>
    <tr><td>Real customer quotes, as individual experiences</td><td>Made-up testimonials or untypical results shown as typical</td></tr>
    <tr><td>True comparisons we can support</td><td>Competitor names in keywords or metadata</td></tr></table>
    <p class="small">From the legal handoff of December 11, 2026. The attorney approves final marketing text.</p></div></div>`),

  '', // Applications page is filled in below

  `<section class="pg cover" style="background:${C.navy}"><div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;gap:40px">${LOGO(200, 'white', 'stacked')}<div style="font-size:26px;opacity:.75">pointandeat.com</div></div></section>`,
];

function awaitList(d) { return requireFs().readdirSync(d).sort(); }
function requireFs() { return globalThis.__fs; }

const CSS = `
@font-face{font-family:Rubik;font-weight:700;font-style:italic;src:url(../src/fonts/Rubik-BoldItalic.ttf)}
@font-face{font-family:Rubik;font-weight:800;font-style:italic;src:url(../src/fonts/Rubik-ExtraBoldItalic.ttf)}
@font-face{font-family:Geist;font-weight:400;src:url(../src/fonts/Geist-Regular.ttf)}
@font-face{font-family:Geist;font-weight:500;src:url(../src/fonts/Geist-Medium.ttf)}
@font-face{font-family:Geist;font-weight:600;src:url(../src/fonts/Geist-SemiBold.ttf)}
@font-face{font-family:Geist;font-weight:700;src:url(../src/fonts/Geist-Bold.ttf)}
@page{size:${W}px ${H}px;margin:0}
*{box-sizing:border-box}body{margin:0;font-family:Geist,sans-serif;color:${C.navy};background:#c9d0dc;-webkit-font-smoothing:antialiased}
.pg{width:${W}px;height:${H}px;position:relative;overflow:hidden;background:${C.paper};margin:0 auto 24px;page-break-after:always;break-after:page;padding:56px 90px}
@media print{body{background:none}.pg{margin:0}}
.grad{background:linear-gradient(135deg,${C.sky} 0%,${C.blue} 45%,${C.deep} 100%)}
.cover{padding:0}.cover.grad,.cover{color:#fff}
.h{font-family:Rubik;font-weight:800;font-style:italic;letter-spacing:-.025em;line-height:1.02}
header{display:flex;align-items:center;gap:22px;border-bottom:1px solid #E3E8F2;padding-bottom:22px;margin-bottom:40px}
header .num{font:700 18px Geist;color:${C.blue}}header .ttl{font-family:Rubik;font-weight:800;font-style:italic;font-size:34px;letter-spacing:-.02em;flex:1}
h2{font-family:Rubik;font-weight:800;font-style:italic;font-size:46px;letter-spacing:-.02em;margin:0 0 18px;line-height:1.05}
h3{font:700 20px Geist;margin:20px 0 8px}h3.no{color:#D0432A}
p,li{font-size:20px;line-height:1.55;color:${C.slate};margin:0 0 12px}ul{padding-left:22px;margin:0}p.small{font-size:15px;margin-top:14px}
code{font:15px ui-monospace,Menlo,monospace;background:${C.mist};padding:2px 7px;border-radius:6px;color:${C.navy}}
.split{display:grid;grid-template-columns:1.05fr 1fr;gap:60px;align-items:start}
.tile{display:flex;align-items:center;justify-content:center;border-radius:22px;border:1px solid #E3E8F2;overflow:hidden}
.g4{display:grid;grid-template-columns:repeat(4,1fr);gap:26px}
.g6{display:grid;grid-template-columns:repeat(6,1fr);gap:18px}
.sw{border-radius:18px;overflow:hidden;background:#fff;border:1px solid #E3E8F2}.sw .m{padding:14px 16px;font-size:15px;line-height:1.5;display:flex;flex-direction:column}.sw .m b{font-size:18px}.sw code{background:none;padding:0;font-size:13px;color:${C.slate}}.sw span{color:${C.slate};font-size:14px;margin-top:4px}
table{border-collapse:collapse;width:100%;font-size:18px}td,th{padding:12px 14px;border-bottom:1px solid #E3E8F2;text-align:left;vertical-align:top;color:${C.navy}}th{font-size:14px;text-transform:uppercase;letter-spacing:.06em;color:${C.slate}}
table.claims td:first-child{color:#0B7A5E}table.claims td:last-child{color:#B23A22}
.dim{position:absolute;transform:translateY(-50%);text-align:center;font:700 22px Geist;color:#4F7FE0}
.g3p{display:grid;grid-template-columns:repeat(3,1fr);grid-auto-rows:250px;gap:16px}.g3p>div{border-radius:18px}
.cover{background-size:cover;background-position:center}
.cols3{display:grid;grid-template-columns:repeat(3,1fr);gap:40px;margin-top:26px}
.g3a{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;align-items:start}.g3a img{width:100%;border-radius:14px;box-shadow:0 8px 24px rgba(10,27,77,.12)}
.g6s{display:grid;grid-template-columns:repeat(6,1fr);gap:18px;margin-top:22px;height:300px}.g6s img{height:300px;width:auto;border-radius:16px;justify-self:center}
`;

globalThis.__fs = await import('node:fs');
// Rebuild the Applications page now that fs is available
pages[10] = page('Applications', '10', `<div class="g3a">${['og/og-home.png', 'og/og-pricing.png', 'social/x-header-1500x500.png', 'store/play/feature-graphic-1024x500.png', 'email/email-header-1200x400.png', 'og/og-how-it-works.png'].filter((p) => existsSync(`${ROOT}/${p}`)).map((p) => `<img src="../${p}">`).join('')}</div>
  <div class="g6s">${existsSync(`${ROOT}/store/ios/6.9in-1320x2868`) ? awaitList(`${ROOT}/store/ios/6.9in-1320x2868`).filter((f) => f.endsWith('.png')).map((f) => `<img src="../store/ios/6.9in-1320x2868/${f}">`).join('') : ''}</div>`);

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Point &amp; Eat brand guide</title><style>${CSS}</style></head><body>${pages.join('\n')}</body></html>`;
writeFileSync(`${OUT}/brand-guide.html`, html);
const b = await open();
const p = await b.newPage({ viewport: { width: W, height: H } });
await p.goto(`file://${OUT}/brand-guide.html`, { waitUntil: 'load' });
await p.evaluate(() => document.fonts.ready);
await p.waitForTimeout(500);
await p.pdf({ path: `${OUT}/brand-guide.pdf`, width: `${W}px`, height: `${H}px`, printBackground: true, preferCSSPageSize: true });
await close();
console.log('guide done');
