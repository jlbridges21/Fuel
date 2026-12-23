#!/usr/bin/env node
/** Checks app-store/ against Apple's limits: text lengths, words that get apps rejected, and picture sizes. */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../app-store");
const problems = [];
const boxes = {};
for (const f of fs.readdirSync(DIR).filter((f) => f.endsWith(".md")))
  for (const [, key, text] of fs.readFileSync(path.join(DIR, f), "utf8").matchAll(/```(\w+)\n([\s\S]*?)\n```/g)) boxes[key] = text;

const LIMITS = { name: [30], subtitle: [30], promo: [170], description: [4000], whatsnew: [4000], subnotes: [4000], keywords: [100, "bytes"], notes: [4000, "bytes"] };
for (const [key, [max, unit]] of Object.entries(LIMITS)) {
  const text = boxes[key];
  if (!text) {
    problems.push(`${key}: missing`);
    continue;
  }
  const size = unit ? Buffer.byteLength(text) : [...text].length;
  console.log(`${key.padEnd(12)} ${String(size).padStart(4)} of ${max} ${unit ?? "characters"}`);
  if (size > max) problems.push(`${key}: ${size - max} too long`);
}

// 2.3.7: no prices. 2.3.10: no other platforms. 2.3.1: nothing we can't back up.
const shown = ["name", "subtitle", "promo", "description", "keywords"].map((k) => boxes[k] ?? "").join("\n");
const BANNED = [
  [/[$€£]\s?\d/, "a price"],
  [/android|google play|windows phone/i, "another platform"],
  [/unlimited/i, '"unlimited"'],
  [/\bbest\b|#1|number one|most accurate/i, "a claim we can't prove"],
  [/\bbeta\b|coming soon/i, "unfinished wording"],
  [/—/, "a long dash"],
];
for (const [re, why] of BANNED) if (re.test(shown)) problems.push(`the listing mentions ${why}`);
const taken = `${boxes.name} ${boxes.subtitle}`.toLowerCase().split(/\W+/);
for (const w of (boxes.keywords ?? "").split(",")) if (w.length < 3 || w !== w.trim() || taken.includes(w)) problems.push(`keyword "${w}" is too short, has a space, or repeats the name or subtitle`);
const row = fs.readFileSync(path.join(DIR, "subscriptions.md"), "utf8").match(/Description \(45 characters\).*/)?.[0] ?? "";
for (const [, d] of row.matchAll(/`([^`]+)`/g)) if (d.length > 45) problems.push(`subscription description too long: ${d}`);

const SIZES = { "6.9-inch": [1320, 2868], "6.5-inch": [1284, 2778], "6.3-inch": [1206, 2622] };
for (const [folder, [w, h]] of Object.entries(SIZES)) {
  const at = path.join(DIR, "screenshots", folder);
  const files = fs.existsSync(at) ? fs.readdirSync(at).filter((f) => /\.(png|jpe?g)$/.test(f)) : [];
  if (files.length < 1 || files.length > 10) problems.push(`${folder}: ${files.length} pictures (Apple takes 1 to 10)`);
  for (const f of files) {
    const m = await sharp(path.join(at, f)).metadata();
    if (m.width !== w || m.height !== h) problems.push(`${folder}/${f}: ${m.width}×${m.height}, should be ${w}×${h}`);
    if (m.hasAlpha) problems.push(`${folder}/${f}: has transparency, which Apple refuses`);
  }
  console.log(`${folder.padEnd(12)} ${files.length} pictures`);
}

if (problems.length) {
  console.error(`\n${problems.map((p) => `✗ ${p}`).join("\n")}`);
  process.exit(1);
}
console.log("\nEverything fits.");
