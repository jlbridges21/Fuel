import { iconBody, symbol, C } from './mark.mjs';
import { png, close } from './render.mjs';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
const R = '..';
const svg = (body, vb = 1024) => `<svg xmlns="http://www.w3.org/2000/svg" width="${vb}" height="${vb}" viewBox="0 0 1024 1024">${body}</svg>`;
const scaled = (fg, s, opt) => `<g transform="translate(512 512) scale(${s}) translate(-512 -512)">${symbol(fg, opt)}</g>`;
const gradBg = () => iconBody({ mode: 'color', radius: 0 }).split('<path')[0].replace(/<path.*$/, ''); // defs + rects only
const bgOnly = () => { const b = iconBody({ mode: 'color', radius: 0 }); return b.slice(0, b.indexOf('<path')); };
const w = (p, s) => { mkdirSync(p.split('/').slice(0, -1).join('/'), { recursive: true }); writeFileSync(p, s); };

/* ---- iOS ---- */
const ios = `${R}/app-icons/ios/AppIcon.appiconset`;
const light = svg(iconBody({ mode: 'color', radius: 0 }));
const dark = svg(iconBody({ mode: 'dark', radius: 0 }));
// Tinted: Apple wants a grayscale glyph on a dark/black background (opaque).
const tinted = svg(`<rect width="1024" height="1024" fill="#000"/>${symbol('#FFFFFF', { shade: false })}`);
await png(light, 1024, 1024, `${ios}/AppIcon-1024.png`);
await png(dark, 1024, 1024, `${ios}/AppIcon-1024-dark.png`);
await png(tinted, 1024, 1024, `${ios}/AppIcon-1024-tinted.png`);
w(`${R}/app-icons/ios/AppIcon-light.svg`, light); w(`${R}/app-icons/ios/AppIcon-dark.svg`, dark); w(`${R}/app-icons/ios/AppIcon-tinted.svg`, tinted);
w(`${ios}/Contents.json`, JSON.stringify({ images: [
  { filename: 'AppIcon-1024.png', idiom: 'universal', platform: 'ios', size: '1024x1024' },
  { appearances: [{ appearance: 'luminosity', value: 'dark' }], filename: 'AppIcon-1024-dark.png', idiom: 'universal', platform: 'ios', size: '1024x1024' },
  { appearances: [{ appearance: 'luminosity', value: 'tinted' }], filename: 'AppIcon-1024-tinted.png', idiom: 'universal', platform: 'ios', size: '1024x1024' },
], info: { author: 'xcode', version: 1 } }, null, 2));

/* ---- Android ---- */
const and = `${R}/app-icons/android`;
const S = 0.68; // keeps the bracket corners inside the 66dp safe circle of the 108dp canvas
const fg = svg(scaled('#FFFFFF', S, {}));
const bg = svg(bgOnly());
const mono = svg(scaled('#FFFFFF', S, { shade: false }));
w(`${and}/ic_launcher_foreground.svg`, fg); w(`${and}/ic_launcher_background.svg`, bg); w(`${and}/ic_launcher_monochrome.svg`, mono);
const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [d, m] of Object.entries(dens)) {
  const L = Math.round(108 * m), I = Math.round(48 * m);
  await png(fg, L, L, `${and}/res/mipmap-${d}/ic_launcher_foreground.png`, { transparent: true });
  await png(bg, L, L, `${and}/res/mipmap-${d}/ic_launcher_background.png`);
  await png(mono, L, L, `${and}/res/mipmap-${d}/ic_launcher_monochrome.png`, { transparent: true });
  // Legacy icons for Android 7 and older
  const legacy = svg(`<g transform="translate(512 512) scale(.92) translate(-512 -512)">${iconBody({ mode: 'color', radius: 190 })}</g>`);
  const round = svg(`<defs><clipPath id="c"><circle cx="512" cy="512" r="470"/></clipPath></defs><g clip-path="url(#c)">${bgOnly()}${scaled('#FFFFFF', 0.78, {})}</g>`);
  await png(legacy, I, I, `${and}/res/mipmap-${d}/ic_launcher.png`, { transparent: true });
  await png(round, I, I, `${and}/res/mipmap-${d}/ic_launcher_round.png`, { transparent: true });
}
const xml = `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n  <background android:drawable="@mipmap/ic_launcher_background"/>\n  <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n  <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>\n</adaptive-icon>\n`;
w(`${and}/res/mipmap-anydpi-v26/ic_launcher.xml`, xml); w(`${and}/res/mipmap-anydpi-v26/ic_launcher_round.xml`, xml);
await png(svg(`${bgOnly()}${scaled('#FFFFFF', 0.86, {})}`), 512, 512, `${and}/play-store-icon-512.png`);

/* ---- Web ---- */
const web = `${R}/web`;
const fav = svg(iconBody({ mode: 'fav', radius: 220 }));
w(`${web}/favicon.svg`, fav);
const icoPngs = [];
for (const s of [16, 32, 48]) { const p = `${web}/.favicon-${s}.png`; await png(fav, s, s, p, { transparent: true }); icoPngs.push([s, readFileSync(p)]); }
// ICO container with embedded PNGs
const head = Buffer.alloc(6 + 16 * icoPngs.length); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(icoPngs.length, 4);
let off = head.length; icoPngs.forEach(([s, b], i) => { const o = 6 + 16 * i; head.writeUInt8(s % 256, o); head.writeUInt8(s % 256, o + 1); head.writeUInt8(0, o + 2); head.writeUInt8(0, o + 3); head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(b.length, o + 8); head.writeUInt32LE(off, o + 12); off += b.length; });
writeFileSync(`${web}/favicon.ico`, Buffer.concat([head, ...icoPngs.map(x => x[1])]));
await png(fav, 32, 32, `${web}/favicon-32.png`, { transparent: true });
await png(fav, 16, 16, `${web}/favicon-16.png`, { transparent: true });
await png(svg(iconBody({ mode: 'color', radius: 0 })), 180, 180, `${web}/apple-touch-icon.png`);
const rounded = svg(iconBody({ mode: 'color', radius: 230 }));
await png(rounded, 192, 192, `${web}/icon-192.png`, { transparent: true });
await png(rounded, 512, 512, `${web}/icon-512.png`, { transparent: true });
const mask = svg(`${bgOnly()}${scaled('#FFFFFF', 0.86, {})}`);
await png(mask, 192, 192, `${web}/maskable-192.png`); await png(mask, 512, 512, `${web}/maskable-512.png`);
await png(rounded, 1024, 1024, `${web}/icon-1024.png`, { transparent: true });
w(`${web}/safari-pinned-tab.svg`, svg(symbol('#000000', { shade: false })));
w(`${web}/manifest-snippet.json`, JSON.stringify({ name: 'Point & Eat', short_name: 'Point & Eat', theme_color: C.blue, background_color: '#FFFFFF', icons: [
  { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
  { src: '/icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' }, { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' } ] }, null, 2));
await close();
console.log('icons done');
