// Share cards, store artwork, social and email, built from the vector + Higgsfield photos.
// Re-run any time: node src/build-templates.mjs   (drop real app screenshots into store/app-screens/1..6.png first)
import { iconBody, symbol, lockupAt, C } from './mark.mjs';
import { open, close } from './render.mjs';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';

const ROOT = '/Users/jlbridges21/Desktop/coding/Fuel/brandkit';
const SRC = `${ROOT}/src`;
const PH = (id) => `file://${ROOT}/photography/${id}.png`;
mkdirSync(`${ROOT}/.build`, { recursive: true });

const FONTS = `
@font-face{font-family:Rubik;font-weight:700;font-style:italic;src:url(file://${SRC}/fonts/Rubik-BoldItalic.ttf)}
@font-face{font-family:Rubik;font-weight:800;font-style:italic;src:url(file://${SRC}/fonts/Rubik-ExtraBoldItalic.ttf)}
@font-face{font-family:Rubik;font-weight:700;font-style:normal;src:url(file://${SRC}/fonts/Rubik-Bold.ttf)}
@font-face{font-family:Geist;font-weight:400;src:url(file://${SRC}/fonts/Geist-Regular.ttf)}
@font-face{font-family:Geist;font-weight:500;src:url(file://${SRC}/fonts/Geist-Medium.ttf)}
@font-face{font-family:Geist;font-weight:600;src:url(file://${SRC}/fonts/Geist-SemiBold.ttf)}
@font-face{font-family:Geist;font-weight:700;src:url(file://${SRC}/fonts/Geist-Bold.ttf)}
*{box-sizing:border-box;margin:0}
body{font-family:Geist,sans-serif;-webkit-font-smoothing:antialiased;overflow:hidden}
.h{font-family:Rubik;font-weight:800;font-style:italic;letter-spacing:-.025em;line-height:1.02}
.grad{background:linear-gradient(135deg,${C.sky} 0%,${C.blue} 45%,${C.deep} 100%)}
.cover{background-size:cover;background-position:center}
`;
const ICON = (px, mode = 'color', radius = 230) => `<svg width="${px}" height="${px}" viewBox="0 0 1024 1024">${iconBody({ mode, radius })}</svg>`;
const GLYPH = (px, col = '#fff') => `<svg width="${px}" height="${px}" viewBox="0 0 1024 1024">${symbol(col, { shade: false })}</svg>`;
const LOGO = (h, cw = 'white', kind = 'horizontal') => lockupAt(kind, cw, h);

let n = 0;
async function shot(html, w, h, out, type = 'png') {
  const b = await open();
  const page = await b.newPage({ viewport: { width: w, height: h } });
  const f = `${ROOT}/.build/t${n++}.html`;
  writeFileSync(f, `<!doctype html><html><head><meta charset="utf-8"><style>${FONTS}</style></head><body style="width:${w}px;height:${h}px">${html}</body></html>`);
  await page.goto(`file://${f}`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  mkdirSync(out.split('/').slice(0, -1).join('/'), { recursive: true });
  await page.screenshot({ path: out, type, ...(type === 'jpeg' ? { quality: 86 } : {}), clip: { x: 0, y: 0, width: w, height: h } });
  await page.close();
  return f;
}

/* ===================== Open Graph cards 1200×630 ===================== */
const OG = [
  ['home', 'Point at your plate.', 'Calories and macros from a photo.', '01-web-home-hero'],
  ['features', 'Photo, label, voice, restaurants.', 'Four ways to log a meal in seconds.', null],
  ['photo-scan', 'Snap your meal.', 'Get estimated calories, protein, carbs and fat.', '03-web-feature-photo-scan'],
  ['label-scan', 'Scan any label.', 'Packaged food, logged in a snap.', '04-web-feature-label-scan'],
  ['restaurants', 'Eating out? Covered.', 'Menu items from 25 restaurant chains.', '05-web-feature-restaurant'],
  ['voice', 'Say what you ate.', 'Log a meal by voice.', '06-web-feature-voice'],
  ['how-it-works', 'Point. Snap. Eat.', 'Your meal, logged in three steps.', '09-web-how-point'],
  ['pricing', '$39.99 a year.', 'Start with 50 free scans.', null],
  ['about', 'Built by a father and son.', 'The story behind Point & Eat.', '12-web-about-family'],
  ['download', 'Get Point & Eat.', 'Calories and macros from a photo.', null],
  ['support', 'We’re here to help.', 'Support, billing and your data.', '14-web-support'],
  ['legal', 'Privacy and terms.', 'How Point & Eat handles your data.', null],
];
function ogHTML(title, sub, photo, { kicker = '' } = {}) {
  const right = photo
    ? `<div class="cover" style="position:absolute;right:0;top:0;bottom:0;width:46%;background-image:url(${photo})"></div><div style="position:absolute;right:46%;top:0;bottom:0;width:120px;background:linear-gradient(90deg,${C.navy},rgba(10,27,77,0));transform:translateX(100%)"></div>`
    : `<div style="position:absolute;right:-70px;bottom:-90px;opacity:.13">${GLYPH(470)}</div>`;
  const bg = photo ? `background:${C.navy}` : '';
  return `<div class="${photo ? '' : 'grad'}" style="position:absolute;inset:0;${bg};color:#fff">${right}
   <div style="position:absolute;left:84px;top:74px;bottom:74px;width:${photo ? 520 : 820}px;display:flex;flex-direction:column;justify-content:space-between">
     <div>${LOGO(60)}</div>
     <div>${kicker ? `<div style="font-weight:600;font-size:22px;opacity:.8;margin-bottom:16px;text-transform:uppercase;letter-spacing:.08em">${kicker}</div>` : ''}<div class="h" style="font-size:${title.length > 26 ? 58 : 68}px">${title}</div><div style="font-size:27px;opacity:.88;margin-top:20px;line-height:1.3">${sub}</div></div>
     <div style="font-size:22px;font-weight:600;opacity:.75">pointandeat.com</div>
   </div></div>`;
}
async function buildOG() {
  for (const [slug, t, s, ph] of OG) {
    const html = ogHTML(t, s, ph && PH(ph));
    await shot(slug === 'download'
      ? `<div class="grad" style="position:absolute;inset:0;color:#fff"><div style="position:absolute;right:90px;top:50%;transform:translateY(-50%);width:360px;height:360px;border-radius:84px;overflow:hidden;box-shadow:0 30px 70px rgba(5,15,60,.45)">${ICON(360, 'color', 0)}</div>
         <div style="position:absolute;left:84px;top:74px;bottom:74px;width:560px;display:flex;flex-direction:column;justify-content:space-between"><div>${LOGO(60)}</div><div><div class="h" style="font-size:68px">${t}</div><div style="font-size:27px;opacity:.88;margin-top:20px">${s}</div></div><div style="font-size:22px;font-weight:600;opacity:.75">pointandeat.com</div></div></div>`
      : html, 1200, 630, `${ROOT}/og/og-${slug}.png`);
  }
  // Editable templates for generated pages (blog posts, restaurant items).
  const blog = ogHTML('{{title}}', '{{description}}', '{{photo_url}}', { kicker: '{{category}}' });
  const rest = `<div style="position:absolute;inset:0;background:${C.navy};color:#fff"><div style="position:absolute;right:-70px;bottom:-90px;opacity:.1">${GLYPH(470)}</div>
    <div style="position:absolute;left:84px;right:84px;top:74px;bottom:74px;display:flex;flex-direction:column;justify-content:space-between">
     <div>${LOGO(60)}</div>
     <div><div style="font-weight:600;font-size:22px;opacity:.8;margin-bottom:16px;text-transform:uppercase;letter-spacing:.08em">{{restaurant}}</div><div class="h" style="font-size:62px">{{item}} calories</div>
     <div style="display:flex;gap:34px;margin-top:28px;font-size:28px;font-weight:600"><span>{{kcal}} kcal</span><span style="color:${C.protein}">● {{protein}}g protein</span><span style="color:${C.carbs}">● {{carbs}}g carbs</span><span style="color:${C.fat}">● {{fat}}g fat</span></div></div>
     <div style="font-size:22px;font-weight:600;opacity:.75">Published nutrition · pointandeat.com</div></div></div>`;
  const tpl = (body) => `<!doctype html><html><head><meta charset="utf-8"><style>${FONTS.replaceAll(`file://${SRC}/fonts/`, './fonts/')}</style></head><body style="width:1200px;height:630px;position:relative">${body}</body></html>`;
  mkdirSync(`${ROOT}/og/templates/fonts`, { recursive: true });
  writeFileSync(`${ROOT}/og/templates/og-blog-post.html`, tpl(blog));
  writeFileSync(`${ROOT}/og/templates/og-restaurant-item.html`, tpl(rest));
  // Filled examples so you can see them
  await shot(ogHTML('How much protein do you need?', 'A simple guide to protein for everyday eating.', PH('15-blog-protein'), { kicker: 'Nutrition basics' }), 1200, 630, `${ROOT}/og/og-example-blog-post.png`);
  await shot(rest.replace('{{restaurant}}', 'Example restaurant').replace('{{item}}', 'Chicken burrito bowl').replace('{{kcal}}', '665').replace('{{protein}}', '45').replace('{{carbs}}', '68').replace('{{fat}}', '22'), 1200, 630, `${ROOT}/og/og-example-restaurant-item.png`);
}

/* ===================== Store artwork ===================== */
const STORE = [
  ['Point at your plate.', 'Calories and macros from one photo.', '28-store-bg-plate'],
  ['Scan any label.', 'Packaged food, logged in a snap.', null],
  ['Eating out? Covered.', 'Menu items from 25 restaurant chains.', '29-store-bg-restaurant'],
  ['Say what you ate.', 'Log a meal by voice in seconds.', null],
  ['Goals that fit you.', 'Lose, maintain or build.', null],
  ['See your week.', 'Trends, streaks and one-tap repeats.', '30-store-bg-breakfast'],
];
function storeHTML(i, w, h, [title, sub, photo]) {
  const s = w / 1320; // scale factor relative to 6.9"
  const real = `${ROOT}/store/app-screens/${i + 1}.png`;
  const screen = existsSync(real)
    ? `<div class="cover" style="position:absolute;inset:0;background-image:url(file://${real});background-position:top"></div>`
    : `<div style="position:absolute;inset:0;background:repeating-linear-gradient(135deg,#E9EEF7 0 ${28 * s}px,#F3F6FB ${28 * s}px ${56 * s}px);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:#6A7896;font-weight:600;font-size:${44 * s}px;line-height:1.35">Real app screen ${i + 1}<br><span style="font-weight:400;font-size:${32 * s}px">store/app-screens/${i + 1}.png</span></div>`;
  const bg = photo
    ? `<div class="cover" style="position:absolute;inset:0;background-image:url(${PH(photo)})"></div><div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(10,27,77,.88) 0%,rgba(10,27,77,.55) 34%,rgba(10,27,77,.15) 60%,rgba(10,27,77,.35) 100%)"></div>`
    : `<div class="${i === 4 ? '' : 'grad'}" style="position:absolute;inset:0;${i === 4 ? `background:${C.navy}` : ''}"></div><div style="position:absolute;right:${-160 * s}px;top:${-120 * s}px;opacity:.10">${GLYPH(900 * s)}</div>`;
  const phoneW = 900 * s, phoneH = phoneW * 2.17;
  return `<div style="position:absolute;inset:0;color:#fff">${bg}
    <div style="position:absolute;left:${130 * s}px;right:${130 * s}px;top:${230 * s}px;text-align:center">
      <div class="h" style="font-size:${118 * s}px">${title}</div>
      <div style="font-size:${52 * s}px;font-weight:500;opacity:.92;margin-top:${34 * s}px;line-height:1.3">${sub}</div>
    </div>
    <div style="position:absolute;left:50%;transform:translateX(-50%);top:${h - phoneH + 230 * s}px;width:${phoneW}px;height:${phoneH}px;border-radius:${130 * s}px;background:#0D1220;padding:${26 * s}px;box-shadow:0 ${50 * s}px ${120 * s}px rgba(3,10,40,.45)">
      <div style="position:relative;width:100%;height:100%;border-radius:${106 * s}px;overflow:hidden">${screen}
        <div style="position:absolute;top:${30 * s}px;left:50%;transform:translateX(-50%);width:${250 * s}px;height:${72 * s}px;border-radius:${40 * s}px;background:#0D1220"></div></div>
    </div></div>`;
}
async function buildStore() {
  for (const [dir, w, h] of [['ios/6.9in-1320x2868', 1320, 2868], ['ios/6.5in-1284x2778', 1284, 2778], ['play/phone-1080x1920', 1080, 1920]]) {
    for (let i = 0; i < 6; i++) {
      const [t, s, p] = STORE[i];
      // Play's 16:9 frame is shorter: shrink the phone by giving storeHTML a taller virtual canvas then scaling.
      const html = dir.startsWith('play')
        ? `<div style="position:absolute;left:0;top:0;width:1320px;height:2346px;transform:scale(${1080 / 1320});transform-origin:0 0">${storeHTML(i, 1320, 2346, STORE[i])}</div>`
        : storeHTML(i, w, h, STORE[i]);
      await shot(html, w, h, `${ROOT}/store/${dir}/${String(i + 1).padStart(2, '0')}-${t.replace(/[^a-z]+/gi, '-').replace(/-$/, '').toLowerCase()}.png`);
    }
  }
  // Play feature graphic 1024×500 — logo kept inside the centre safe area.
  await shot(`<div class="cover" style="position:absolute;inset:0;background-image:url(${PH('31-store-play-feature')})"></div>
    <div style="position:absolute;inset:0;background:linear-gradient(90deg,#0B2C96 0%,#0066F5 56%,rgba(0,102,245,.6) 66%,rgba(0,102,245,0) 80%)"></div>
    <div style="position:absolute;left:90px;top:50%;transform:translateY(-50%);color:#fff">${LOGO(70)}<div class="h" style="font-size:40px;margin-top:26px;font-weight:700">Calories and macros<br>from a photo</div></div>`, 1024, 500, `${ROOT}/store/play/feature-graphic-1024x500.png`);
  // Launch screens (iPhone 6.9") and a Capacitor splash source.
  for (const [name, bg] of [['light', '#FFFFFF'], ['dark', C.night]]) {
    await shot(`<div style="position:absolute;inset:0;background:${bg};display:flex;align-items:center;justify-content:center">${ICON(300)}</div>`, 1320, 2868, `${ROOT}/store/splash/launch-${name}-1320x2868.png`);
    await shot(`<div style="position:absolute;inset:0;background:${bg};display:flex;align-items:center;justify-content:center">${ICON(560)}</div>`, 2732, 2732, `${ROOT}/store/splash/capacitor-splash-${name}-2732.png`);
  }
  await shot(`<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center">${ICON(600)}</div>`, 1024, 1024, `${ROOT}/store/splash/launch-icon-1024.png`).catch(() => {});
}

/* ===================== Social ===================== */
const POSTS = [
  ['32-social-pasta', 'Cherry tomato pasta', 620, 21, 92, 18],
  ['33-social-sushi', 'Sushi platter', 540, 32, 78, 9],
  ['34-social-smoothie-bowl', 'Açaí smoothie bowl', 480, 9, 82, 14],
  ['35-social-burrito-bowl', 'Chicken burrito bowl', 665, 45, 68, 22],
  ['36-social-steak', 'Steak and potatoes', 780, 52, 45, 40],
  ['37-social-pizza', 'Two slices margherita', 560, 22, 66, 22],
];
const STORIES = [
  ['38-social-story-morning', 'Point. Snap. Eat.', 'Breakfast, logged before your coffee cools.'],
  ['39-social-story-lunch', 'Lunch at your desk?', 'One photo and it’s in your log.'],
  ['40-social-story-dinner', 'Dinner, sorted.', 'Estimates for the whole plate.'],
];
async function buildSocial() {
  const D = `${ROOT}/social`;
  // Avatar: symbol at 66% so it survives circle crops.
  await shot(`<div class="grad" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center"><svg width="720" height="720" viewBox="0 0 1024 1024">${symbol('#fff')}</svg></div>`, 1080, 1080, `${D}/avatar-1080.png`);
  await shot(`<div style="position:absolute;inset:0;background:#fff;display:flex;align-items:center;justify-content:center">${ICON(700)}</div>`, 1080, 1080, `${D}/avatar-1080-on-white.png`);
  // X header 1500×500: content in centre safe area, away from the avatar (bottom-left) and the 3:1 crop.
  await shot(`<div class="cover" style="position:absolute;inset:0;background-image:url(${PH('41-social-banner')})"></div><div style="position:absolute;inset:0;background:radial-gradient(ellipse 48% 75% at 50% 50%,rgba(10,27,77,.9),rgba(10,27,77,.55) 70%,rgba(10,27,77,.35))"></div>
    <div style="position:absolute;left:330px;right:330px;top:120px;bottom:120px;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;text-align:center">${LOGO(78)}<div style="font-size:30px;font-weight:500;margin-top:26px;opacity:.95">Calories and macros from a photo</div></div>`, 1500, 500, `${D}/x-header-1500x500.png`);
  // LinkedIn 1584×396: left third clear for the avatar, 10% right margin.
  await shot(`<div class="grad" style="position:absolute;inset:0"></div><div style="position:absolute;right:160px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center;align-items:flex-end;color:#fff;text-align:right"><div class="h" style="font-size:66px">Point at your plate.</div><div style="font-size:28px;font-weight:500;opacity:.92;margin-top:16px">Calories and macros from a photo · pointandeat.com</div></div>`, 1584, 396, `${D}/linkedin-banner-1584x396.png`);
  // YouTube 2560×1440: everything inside the 1546×423 safe area.
  await shot(`<div class="cover" style="position:absolute;inset:0;background-image:url(${PH('41-social-banner')})"></div><div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(10,27,77,.5),rgba(10,27,77,.75))"></div>
    <div style="position:absolute;left:507px;top:508px;width:1546px;height:423px;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff">${LOGO(130)}<div style="font-size:48px;font-weight:500;margin-top:34px">Calories and macros from a photo</div></div>`, 2560, 1440, `${D}/youtube-channel-art-2560x1440.png`);
  // Facebook cover 1640×624: centred, survives the mobile crop.
  await shot(`<div class="grad" style="position:absolute;inset:0"></div><div style="position:absolute;right:-120px;bottom:-200px;opacity:.1">${GLYPH(800)}</div><div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff">${LOGO(96)}<div style="font-size:34px;font-weight:500;margin-top:28px;opacity:.95">Calories and macros from a photo</div></div>`, 1640, 624, `${D}/facebook-cover-1640x624.png`);
  // Instagram posts 1080×1350 with a result card, 80px (7.4%) margins.
  for (const [ph, name, kcal, p, c, f] of POSTS) {
    await shot(`<div class="cover" style="position:absolute;inset:0;background-image:url(${PH(ph)})"></div><div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,0) 55%,rgba(5,15,45,.35))"></div>
      <div style="position:absolute;left:80px;top:80px;background:rgba(255,255,255,.94);border-radius:22px;padding:14px 20px;display:flex;align-items:center;gap:12px">${ICON(44)}<span class="h" style="font-size:28px;color:${C.navy};font-weight:700">Point <span style="color:${C.blue}">&amp;</span> Eat</span></div>
      <div style="position:absolute;left:80px;right:80px;bottom:80px;background:#fff;border-radius:34px;padding:34px 38px;box-shadow:0 24px 60px rgba(5,15,45,.28);color:${C.navy}">
        <div style="display:flex;justify-content:space-between;align-items:baseline"><div class="h" style="font-size:44px;font-weight:700">${name}</div><div style="font-size:22px;font-weight:600;color:${C.slate};text-transform:uppercase;letter-spacing:.06em">Estimate</div></div>
        <div style="font-size:64px;font-weight:700;margin-top:10px;font-variant-numeric:tabular-nums">~${kcal} <span style="font-size:32px;color:${C.slate};font-weight:500">kcal</span></div>
        <div style="display:flex;gap:30px;margin-top:16px;font-size:30px;font-weight:600"><span><span style="color:${C.protein}">●</span> ${p}g protein</span><span><span style="color:${C.carbs}">●</span> ${c}g carbs</span><span><span style="color:${C.fat}">●</span> ${f}g fat</span></div>
      </div>`, 1080, 1350, `${D}/instagram/post-${ph.replace('-social-', '-')}.png`);
  }
  // Stories 1080×1920: top 270px and bottom 340px stay clear of Instagram UI; 130px side margins.
  for (const [ph, t, s] of STORIES) {
    await shot(`<div class="cover" style="position:absolute;inset:0;background-image:url(${PH(ph)})"></div><div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(10,27,77,.25),rgba(10,27,77,.55) 45%,rgba(10,27,77,.8))"></div>
      <div style="position:absolute;left:130px;right:130px;top:270px;bottom:340px;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;text-align:center;color:#fff">
        ${ICON(150)}<div class="h" style="font-size:92px;margin-top:44px">${t}</div><div style="font-size:42px;font-weight:500;margin-top:26px;line-height:1.3;opacity:.95">${s}</div>
        <div style="margin-top:60px;background:#fff;color:${C.blue};border-radius:99px;padding:22px 46px;font-size:34px;font-weight:700">pointandeat.com</div></div>`, 1080, 1920, `${D}/instagram/story-${ph.replace('-social-story-', '-')}.png`);
  }
  // Plain branded story/post backgrounds for ad-hoc posts
  await shot(`<div class="grad" style="position:absolute;inset:0"></div><div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);opacity:.12">${GLYPH(900)}</div>`, 1080, 1920, `${D}/instagram/story-blank-gradient.png`);
  await shot(`<div class="grad" style="position:absolute;inset:0"></div><div style="position:absolute;right:-160px;bottom:-200px;opacity:.12">${GLYPH(800)}</div><div style="position:absolute;left:80px;top:80px">${LOGO(60)}</div>`, 1080, 1350, `${D}/instagram/post-blank-gradient.png`);
}

/* ===================== Email ===================== */
async function buildEmail() {
  const D = `${ROOT}/email`;
  await shot(`<div class="grad" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center">${LOGO(120)}</div>`, 1200, 400, `${D}/email-header-1200x400.png`);
  await shot(`<div style="position:absolute;inset:0;background:#fff;display:flex;align-items:center;justify-content:center">${LOGO(64, 'color')}</div>`, 600, 160, `${D}/email-logo-600x160.png`);
  await shot(`<div class="cover" style="position:absolute;inset:0;background-image:url(${PH('42-email-hero')})"></div>`, 1200, 514, `${D}/email-hero-1200x514.jpg`, 'jpeg');
  writeFileSync(`${D}/confirm-signup.html`, `<!doctype html>
<!-- Supabase "Confirm signup" template. Host email-header-1200x400.png at https://pointandeat.com/email/ and paste into Supabase > Auth > Email templates. -->
<html><body style="margin:0;background:#F7F9FC;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#0A1B4D">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F7F9FC;padding:32px 16px"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border-radius:16px;overflow:hidden">
<tr><td><img src="https://pointandeat.com/email/email-header-1200x400.png" width="600" alt="Point &amp; Eat" style="display:block;width:100%;height:auto;border:0"></td></tr>
<tr><td style="padding:36px 40px 12px"><h1 style="margin:0 0 12px;font-size:24px;line-height:1.25">Confirm your email</h1>
<p style="margin:0 0 24px;font-size:16px;line-height:1.55;color:#4A5878">Tap the button below to finish setting up your Point &amp; Eat account.</p>
<a href="{{ .ConfirmationURL }}" style="display:inline-block;background:#0066F5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:14px 28px;border-radius:12px">Confirm email</a>
<p style="margin:28px 0 0;font-size:13px;line-height:1.5;color:#4A5878">If you didn’t create an account, you can ignore this email.</p></td></tr>
<tr><td style="padding:24px 40px 32px;font-size:12px;line-height:1.5;color:#8A96B0">Point &amp; Eat · [COMPANY], [ADDRESS] · <a href="https://pointandeat.com/privacy" style="color:#8A96B0">Privacy</a> · <a href="https://pointandeat.com/terms" style="color:#8A96B0">Terms</a></td></tr>
</table></td></tr></table></body></html>
`);
}

/* ===================== Web-ready photos ===================== */
async function buildWebPhotos() {
  const { readdirSync } = await import('node:fs');
  const b = await open();
  for (const f of readdirSync(`${ROOT}/photography`).filter((x) => /^\d\d-.*\.png$/.test(x))) {
    const id = f.replace('.png', '');
    for (const wpx of [2400, 1200]) {
      const out = `${ROOT}/photography/web/${id}-${wpx}.jpg`;
      if (existsSync(out)) continue;
      const page = await b.newPage({ viewport: { width: 10, height: 10 } });
      await page.goto(`file://${ROOT}/photography/${f}`);
      const [nw, nh] = await page.evaluate(() => [document.images[0].naturalWidth, document.images[0].naturalHeight]);
      const hpx = Math.round((nh / nw) * wpx);
      await page.setViewportSize({ width: wpx, height: hpx });
      writeFileSync(`${ROOT}/.build/img.html`, `<body style="margin:0"><img src="file://${ROOT}/photography/${f}" style="display:block;width:${wpx}px;height:${hpx}px"></body>`);
      await page.goto(`file://${ROOT}/.build/img.html`, { waitUntil: 'load' });
      mkdirSync(`${ROOT}/photography/web`, { recursive: true });
      await page.screenshot({ path: out, type: 'jpeg', quality: 84, clip: { x: 0, y: 0, width: wpx, height: hpx } });
      await page.close();
    }
  }
}

const which = process.argv.slice(2);
const all = which.length === 0;
if (all || which.includes('og')) await buildOG();
if (all || which.includes('store')) await buildStore();
if (all || which.includes('social')) await buildSocial();
if (all || which.includes('email')) await buildEmail();
if (all || which.includes('photos')) await buildWebPhotos();
await close();
console.log('templates done', which.join(' ') || 'all');
