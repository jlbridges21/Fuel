import { lockup, iconSVG } from './mark.mjs';
import { png, close } from './render.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';
const OUT = '../logo'; mkdirSync(OUT, { recursive: true });
for (const kind of ['mark', 'horizontal', 'stacked', 'wordmark']) {
  for (const cw of ['color', 'white', 'navy', 'black']) {
    const { svg, W, H } = lockup(kind, cw);
    const name = `pointandeat-${kind}-${cw}`;
    writeFileSync(`${OUT}/${name}.svg`, svg);
    const base = kind === 'wordmark' ? 160 : kind === 'horizontal' ? 200 : kind === 'stacked' ? 400 : 512;
    for (const [s, suf] of [[1, '@1x'], [2, '@2x'], [4, '@4x']]) {
      const h = base * s, w = Math.round((W / H) * h);
      await png(svg, w, h, `${OUT}/png/${name}${suf}.png`, { transparent: true });
    }
  }
}
// Reference icon for Higgsfield (rounded, on white)
writeFileSync(`${OUT}/../assets/icon-reference.svg`, iconSVG({ mode: 'color' }));
await png(iconSVG({ mode: 'color' }), 1024, 1024, `${OUT}/../assets/icon-reference.png`, { transparent: true });
await close();
console.log('logos done');
