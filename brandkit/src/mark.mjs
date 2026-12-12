// Point & Eat vector master. Every logo, icon and template is built from these functions.
import opentype from 'opentype.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
export const C = {
  sky: '#0A9BFF', blue: '#0066F5', deep: '#0B2C96', navy: '#0A1B4D', plate: '#D6E6FD',
  mist: '#EEF4FE', paper: '#F7F9FC', white: '#FFFFFF', slate: '#4A5878',
  protein: '#FF6B4A', carbs: '#FFB020', fat: '#17C29B', night: '#0B0F1A',
};

let uid = 0;
const nid = (p) => `${p}${uid++}`;

/** The symbol (brackets, plate, fork, knife) in a 1024 box. */
export function symbol(fg, { shade = true, bold = false } = {}) {
  if (bold) {
    // Simplified favicon version: heavier brackets, solid plate, no cutlery.
    return `<path d="M150 420V270a120 120 0 0 1 120-120h150M874 420V270a120 120 0 0 0-120-120H604M150 604v150a120 120 0 0 0 120 120h150M874 604v150a120 120 0 0 1-120 120H604" fill="none" stroke="${fg}" stroke-width="78" stroke-linecap="round"/><circle cx="512" cy="512" r="150" fill="${fg}"/>`;
  }
  const br = `<path d="M178 398V274a96 96 0 0 1 96-96h124M846 398V274a96 96 0 0 0-96-96H626M178 626v124a96 96 0 0 0 96 96h124M846 626v124a96 96 0 0 1-96 96H626" fill="none" stroke="${fg}" stroke-width="52" stroke-linecap="round"/>`;
  let plate;
  if (shade) {
    const g = nid('plate'), s = nid('shadow');
    plate = `<defs><radialGradient id="${g}" cx=".42" cy=".38" r=".75"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".55" stop-color="#EEF4FE"/><stop offset="1" stop-color="#C9DCFB"/></radialGradient>`
      + `<filter id="${s}" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="14" stdDeviation="18" flood-color="#061A5C" flood-opacity=".35"/></filter></defs>`
      + `<g filter="url(#${s})"><circle cx="512" cy="512" r="168" fill="${fg}"/></g>`
      + `<circle cx="512" cy="512" r="124" fill="url(#${g})"/><circle cx="512" cy="512" r="124" fill="none" stroke="#BFD6FB" stroke-width="5"/>`;
  } else {
    plate = `<circle cx="512" cy="512" r="151" fill="none" stroke="${fg}" stroke-width="34"/><circle cx="512" cy="512" r="104" fill="none" stroke="${fg}" stroke-width="14"/>`;
  }
  const fork = `<g fill="${fg}"><rect x="252" y="342" width="17" height="104" rx="8.5"/><rect x="279" y="342" width="17" height="104" rx="8.5"/><rect x="306" y="342" width="17" height="104" rx="8.5"/>`
    + `<path d="M252 430h71v18c0 34-17 56-35.5 60-18.5-4-35.5-26-35.5-60z"/><rect x="274" y="492" width="28" height="190" rx="14"/></g>`;
  const knife = `<path fill="${fg}" d="M766 346c0-16-10-22-20-15-28 20-40 84-40 150v44c0 22 10 34 20 40v114a14 14 0 0 0 28 0V560c8-4 12-12 12-24z"/>`;
  return br + plate + fork + knife;
}

/**
 * Icon body (no <svg> wrapper) in a 1024 box.
 * mode: color | dark | tinted | navy | fav | glyph-white | glyph-navy | glyph-black | glyph-blue | glyph-gray
 * radius: corner radius in the 1024 box (0 = square, full bleed)
 */
export function iconBody({ mode = 'color', radius = 230 } = {}) {
  let bg = '', fg = C.white, opt = {};
  if (mode === 'color' || mode === 'fav') {
    const g = nid('bg'), h = nid('hl');
    bg = `<defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.sky}"/><stop offset=".45" stop-color="${C.blue}"/><stop offset="1" stop-color="${C.deep}"/></linearGradient>`
      + `<radialGradient id="${h}" cx=".25" cy=".15" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>`
      + `<rect width="1024" height="1024" rx="${radius}" fill="url(#${g})"/><rect width="1024" height="1024" rx="${radius}" fill="url(#${h})"/>`;
    if (mode === 'fav') opt = { bold: true };
  } else if (mode === 'dark') {
    const d = nid('dk');
    bg = `<defs><linearGradient id="${d}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5CC0FF"/><stop offset="1" stop-color="#2F7BFF"/></linearGradient></defs><rect width="1024" height="1024" rx="${radius}" fill="${C.night}"/>`;
    fg = `url(#${d})`; opt = { shade: false };
  } else if (mode === 'tinted') {
    bg = `<rect width="1024" height="1024" rx="${radius}" fill="#000000"/>`; fg = '#FFFFFF'; opt = { shade: false };
  } else if (mode === 'navy') {
    bg = `<rect width="1024" height="1024" rx="${radius}" fill="${C.navy}"/>`;
  } else if (mode.startsWith('glyph-')) {
    fg = { white: '#FFFFFF', navy: C.navy, black: '#000000', blue: C.blue, gray: '#FFFFFF' }[mode.slice(6)];
    opt = { shade: false };
  }
  return bg + symbol(fg, opt);
}

export function iconSVG(opts = {}, size = 1024) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">${iconBody(opts)}</svg>`;
}

/* ---------- wordmark, outlined from Rubik Bold Italic ---------- */
const font = opentype.parse(readFileSync(join(HERE, 'fonts/Rubik-BoldItalic.ttf')).buffer);
const TRACK = -0.03; // em

function layout(text, size, x0, y) {
  let x = x0; const parts = [];
  const glyphs = font.stringToGlyphs(text);
  glyphs.forEach((g, i) => {
    parts.push({ g, x });
    const kern = i < glyphs.length - 1 ? font.getKerningValue(g, glyphs[i + 1]) : 0;
    x += ((g.advanceWidth + kern) / font.unitsPerEm) * size + TRACK * size;
  });
  return { parts, end: x };
}

/** Returns {svg, width, top, bottom} for the wordmark at a font size, baseline at y=0. */
export function wordmark(size, ink = C.navy, amp = C.blue) {
  const segs = [['Point ', ink], ['&', amp], [' Eat', ink]];
  let x = 0, out = '', minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [t, col] of segs) {
    const { parts, end } = layout(t, size, x, 0);
    let d = '';
    for (const { g, x: gx } of parts) {
      const p = g.getPath(gx, 0, size);
      const bb = p.getBoundingBox();
      if (bb.x1 !== bb.x2) { minX = Math.min(minX, bb.x1); maxX = Math.max(maxX, bb.x2); minY = Math.min(minY, bb.y1); maxY = Math.max(maxY, bb.y2); }
      d += p.toPathData(2);
    }
    out += `<path fill="${col}" d="${d}"/>`;
    x = end;
  }
  return { svg: out, minX, maxX, top: minY, bottom: maxY, width: maxX - minX, height: maxY - minY };
}

export const COLORWAYS = {
  color: { icon: 'color', ink: C.navy, amp: C.blue },
  white: { icon: 'glyph-white', ink: '#FFFFFF', amp: '#FFFFFF' },
  navy: { icon: 'glyph-navy', ink: C.navy, amp: C.navy },
  black: { icon: 'glyph-black', ink: '#000000', amp: '#000000' },
};

/** Logo lockup SVG with a tight viewBox (pad = extra margin in px of the 1024 icon scale). */
export function lockup(kind, colorway = 'color', { pad = 0 } = {}) {
  const cw = COLORWAYS[colorway];
  const icon = iconBody({ mode: cw.icon });
  let body, W, H;
  if (kind === 'mark') {
    body = icon; W = 1024; H = 1024;
  } else if (kind === 'horizontal') {
    const S = 1024, gap = 0.26 * S;
    const w = wordmark(0.56 * S, cw.ink, cw.amp);
    const ty = S / 2 - (w.top + w.bottom) / 2;
    const tx = S + gap - w.minX;
    body = `${icon}<g transform="translate(${tx.toFixed(1)} ${ty.toFixed(1)})">${w.svg}</g>`;
    W = S + gap + w.width; H = S;
  } else if (kind === 'stacked') {
    const S = 1024, gap = 0.16 * S;
    const w = wordmark(0.36 * S, cw.ink, cw.amp);
    W = Math.max(S, w.width); const ix = (W - S) / 2;
    const ty = S + gap - w.top; const tx = (W - w.width) / 2 - w.minX;
    body = `<g transform="translate(${ix.toFixed(1)} 0)">${icon}</g><g transform="translate(${tx.toFixed(1)} ${ty.toFixed(1)})">${w.svg}</g>`;
    H = S + gap + w.height;
  } else if (kind === 'wordmark') {
    const w = wordmark(1000, cw.ink, cw.amp);
    body = `<g transform="translate(${(-w.minX).toFixed(1)} ${(-w.top).toFixed(1)})">${w.svg}</g>`;
    W = w.width; H = w.height;
  }
  const vb = `${-pad} ${-pad} ${(W + 2 * pad).toFixed(1)} ${(H + 2 * pad).toFixed(1)}`;
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${(W + 2 * pad).toFixed(0)}" height="${(H + 2 * pad).toFixed(0)}">${body}</svg>`, W: W + 2 * pad, H: H + 2 * pad };
}

/** Inline-able lockup (for templates): returns an <svg> sized to a given height in px. */
export function lockupAt(kind, colorway, heightPx) {
  const { svg, W, H } = lockup(kind, colorway);
  const w = (W / H) * heightPx;
  return svg.replace(/ width="[^"]+" height="[^"]+"/, ` width="${w.toFixed(1)}" height="${heightPx}"`);
}
