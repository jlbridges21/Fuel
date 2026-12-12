import { SHOTS, VIDEOS } from './shots.mjs';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const ROOT = '/Users/jlbridges21/Desktop/coding/Fuel/brandkit';
const LOG = `${ROOT}/photography/_jobs.json`;
const log = existsSync(LOG) ? JSON.parse(readFileSync(LOG, 'utf8')) : {};
const save = () => writeFileSync(LOG, JSON.stringify(log, null, 2));
const run = (args) => new Promise((res) => { const p = spawn('higgsfield', args); let o = '', e = ''; p.stdout.on('data', d => o += d); p.stderr.on('data', d => e += d); p.on('close', c => res({ c, o, e })); });
async function dl(url, out) { const r = await fetch(url); writeFileSync(out, Buffer.from(await r.arrayBuffer())); }
async function job(id, args, out) {
  if (existsSync(out)) return;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const r = await run([...args, '--wait', '--json']);
    try {
      const j = JSON.parse(r.o); const it = Array.isArray(j) ? j[0] : j;
      log[id] = { job: it.id, status: it.status, url: it.result_url, attempt }; save();
      if (it.status === 'completed' && it.result_url) { await dl(it.result_url, out); console.log('ok', id); return; }
    } catch { log[id] = { error: (r.e || r.o).slice(0, 400), attempt }; save(); }
    console.log('fail', id, 'attempt', attempt);
  }
}
const mode = process.argv[2] || 'images';
mkdirSync(`${ROOT}/photography`, { recursive: true }); mkdirSync(`${ROOT}/video`, { recursive: true });
if (mode === 'images') {
  const q = [...SHOTS];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (q.length) {
      const [id, m, ar, prompt] = q.shift();
      const args = ['generate', 'create', m.model, ...m.args, '--aspect_ratio', ar, '--prompt', prompt];
      if (m.ref) args.push('--image', `${ROOT}/assets/icon-reference.png`);
      await job(id, args, `${ROOT}/photography/${id}.png`);
    }
  }));
} else {
  await Promise.all(VIDEOS.map(([id, ar, start, prompt]) => job(id,
    ['generate', 'create', 'kling3_0_turbo', '--resolution', '1080p', '--duration', '5', '--aspect_ratio', ar, '--start-image', `${ROOT}/${start}`, '--prompt', prompt],
    `${ROOT}/video/${id}.mp4`)));
}
console.log('done', mode);
