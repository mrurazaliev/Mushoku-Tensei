// Drives the built game headlessly: every spell must fell stones, then R must restore all of them.
// usage: npm run build && npm run smoke [-- --shots]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const shots = process.argv.includes('--shots');
const only = process.argv.slice(2).filter((a) => /^\d$/.test(a)).map((a) => +a - 1); // e.g. `smoke.mjs 1 2` runs two spells
mkdirSync('shots', { recursive: true });
const html = readFileSync('dist/index.html');
const srv = createServer((_q, r) => r.writeHead(200, { 'content-type': 'text/html' }).end(html)).listen(0);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader|GL Driver/i.test(m.text())) errs.push(m.text().slice(0, 1800)); });
p.on('pageerror', (e) => errs.push(String(e.stack)));
await p.goto(`http://localhost:${srv.address().port}/#manual`);
await p.waitForFunction(() => document.querySelector('.title,.error'), null, { timeout: 240000 });
const shot = async (n) => { if (shots) { await p.evaluate(() => { __game.hudT = 0; __game.tick(1e-5); __game.render(); }); await p.screenshot({ path: `shots/${n}.png` }); } };
const run = (s) => p.evaluate((s) => { for (let i = 0; i < s * 60; i++) __game.tick(1 / 60); }, s);
await run(1); await shot('00-title');
await p.evaluate(() => { __game.start(); });
await run(1.8); await shot('01-play');
const views = [[0, 20, 0, 0.16], [-5, 17, 0.2, 0.1], [0, 22, 0, 0.06], [0, 24, 0, 0.13], [-4, 9, 0, 0.08], [0, 19, 0, 0.06]];
const at = [[0.12, 0.45], [0.75, 1.25], [0.75, 1.5], [0.85, 1.12, 1.55, 2.2], [0.12, 0.21, 0.4, 0.7], [1.3, 1.95]];
let ok = true;
const sag = await p.evaluate(() => { __game.dest.settle(); for (let k = 0; k < 90; k++) __game.tick(1 / 60); return __game.dest.felled; });
console.log('untouched ruins that sag:', sag);
if (sag) ok = false;
for (const i of only.length ? only : [0, 1, 2, 3, 4, 5]) {
  await p.evaluate(([i, v]) => {
    const g = __game; g.rebuild(); for (let k = 0; k < 200; k++) g.tick(1 / 60);
    g.player.pos.set(v[0], 0.2, v[1]); g.player.vel.set(0, 0, 0); g.player.sync(true); g.look.set(v[0], 1.7, v[1]); g.yaw = v[2]; g.pitch = v[3]; g.mp = 100; g.cd = [0, 0, 0, 0, 0, 0]; g.sel = i;
    for (let k = 0; k < 40; k++) g.tick(1 / 60);
    g.tryCast();
  }, [i, views[i]]);
  let t = 0;
  for (const s of at[i]) { await run(s - t); t = s; await shot(`s${i + 1}-${s}`); }
  const r = await p.evaluate(() => { let ph = 0, lo = 0, mx = 0; for (let k = 0; k < 200; k++) { __game.tick(1 / 60); const s = __game.stats; ph += s.physics; lo += s.logic; mx = Math.max(mx, s.physics + s.logic); } return { felled: __game.dest.felled, frags: __game.dest.frags.length, physics: +(ph / 200).toFixed(2), logic: +(lo / 200).toFixed(2), worst: +mx.toFixed(1) }; });
  await shot(`s${i + 1}-after`);
  console.log(`spell ${i + 1}`, r);
  if (!r.felled) ok = false;
}
const left = await p.evaluate(() => { const g = __game; g.rebuild(); for (let k = 0; k < 240; k++) g.tick(1 / 60); return { broken: g.dest.stones.filter((s) => s.state !== 0).length, total: g.dest.total, idle: (() => { for (let k = 0; k < 600; k++) g.tick(1 / 60); return g.dest.felled; })(), draws: (g.render(), g.drawInfo.calls), tris: g.drawInfo.triangles }; });
console.log('after rebuild', left);
if (left.broken || left.idle) ok = false;
if (errs.length) { ok = false; console.log('console problems:\n' + [...new Set(errs)].join('\n---\n').slice(0, 6000)); }
await b.close(); srv.close();
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
