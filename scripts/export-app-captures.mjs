// Exports the real app captures in brandkit/app-captures for pointandeat.com.
//
//   node scripts/export-app-captures.mjs [--padded-dir <dir>]
//
// Screens listed in SCREENS become public/brand/app/<name>.webp (800px wide).
// Recordings listed in RECORDINGS become public/brand/app/<name>.mp4 (H.264,
// 600px wide, no audio, faststart) plus a <name>.webp poster.
//
// Web captures have no iOS status bar, so content can sit where the Dynamic
// Island is. Screens marked `pad` get a status-bar strip (the screen's own top
// row, stretched) and are shifted down; a bottom tab bar is kept in place.
// --padded-dir also writes full-size padded PNGs of every screen, used when
// compositing screens into lifestyle photos.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "brandkit/app-captures");
const OUT = path.join(ROOT, "public/brand/app");
mkdirSync(OUT, { recursive: true });
const padIdx = process.argv.indexOf("--padded-dir");
const PADDED = padIdx > 0 ? process.argv[padIdx + 1] : null;
if (PADDED) mkdirSync(PADDED, { recursive: true });

/** Screens used on the site. `pad`: content reaches the Dynamic Island area. */
const SCREENS = {
  "01-signup": {},
  "02-onboarding-2-goal": { pad: true },
  "02-onboarding-6-plan": { pad: true },
  "03-home-top": {},
  "04-home-scrolled": {},
  "06-camera": {},
  "07-analyzing": {},
  "08-photo-result": {},
  "09-meal-detail": {},
  "10-label-camera": {},
  "10-label-result": {},
  "11-describe-result": {},
  "12-restaurants-chains": {},
  "12-restaurants-items": {},
  "13-favorites-list": {},
  "14-progress-calories": {},
  "15-progress-weight": {},
  "16-coach": {},
  "17-goals": {},
  "18-reminders": {},
};
const RECORDINGS = ["A-snap-to-log", "B-describe-meal", "C-restaurant-pick", "D-home-tour", "E-progress-tour"];

const W = 1179;
const H = 2556;
const BAR = 161; // iPhone 15/16 Pro status bar, 54pt at 3x
const NAV = 270; // bottom tab bar with the raised + button

async function hasTabBar(file) {
  // The raised + button sits at the bottom centre and is brand blue.
  const { data } = await sharp(file).extract({ left: 585, top: 2420, width: 8, height: 8 }).raw().toBuffer({ resolveWithObject: true });
  const [r, g, b] = data;
  return b > 180 && r < 80 && g > 60 && g < 160;
}

async function padded(file) {
  const nav = await hasTabBar(file);
  const bar = await sharp(file).extract({ left: 0, top: 0, width: W, height: 1 }).resize(W, BAR, { kernel: "nearest" }).png().toBuffer();
  const contentH = H - BAR - (nav ? NAV : 0);
  const content = await sharp(file).extract({ left: 0, top: 0, width: W, height: contentH }).png().toBuffer();
  const layers = [
    { input: bar, top: 0, left: 0 },
    { input: content, top: BAR, left: 0 },
  ];
  if (nav) layers.push({ input: await sharp(file).extract({ left: 0, top: H - NAV, width: W, height: NAV }).png().toBuffer(), top: H - NAV, left: 0 });
  return sharp({ create: { width: W, height: H, channels: 3, background: "#ffffff" } }).composite(layers).png().toBuffer();
}

for (const [name, opt] of Object.entries(SCREENS)) {
  const file = path.join(SRC, "screens", `${name}.png`);
  if (!existsSync(file)) {
    console.warn(`missing screen ${name}`);
    continue;
  }
  const buf = opt.pad ? await padded(file) : file;
  await sharp(buf).resize(800).webp({ quality: 86 }).toFile(path.join(OUT, `${name}.webp`));
  if (PADDED) await sharp(await padded(file)).toFile(path.join(PADDED, `${name}.png`));
}

for (const name of RECORDINGS) {
  const file = path.join(SRC, "recordings", `${name}.mp4`);
  if (!existsSync(file)) {
    console.warn(`missing recording ${name}`);
    continue;
  }
  const mp4 = path.join(OUT, `${name}.mp4`);
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", file, "-an", "-vf", "scale=600:-2,fps=30", "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p", "-crf", "27", "-preset", "slow", "-movflags", "+faststart", mp4]);
  const poster = path.join(OUT, `${name}-poster.png`);
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-ss", "0.2", "-i", mp4, "-frames:v", "1", poster]);
  await sharp(poster).webp({ quality: 82 }).toFile(path.join(OUT, `${name}.webp`));
  rmSync(poster);
}

let total = 0;
for (const f of [...Object.keys(SCREENS).map((n) => `${n}.webp`), ...RECORDINGS.flatMap((n) => [`${n}.mp4`, `${n}.webp`])]) {
  const p = path.join(OUT, f);
  if (existsSync(p)) total += statSync(p).size;
}
console.log(`exported to public/brand/app, ${(total / 1e6).toFixed(1)} MB`);
