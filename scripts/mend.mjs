// Rebuilding in the middle of a collapse must still restore every stone.  usage: npm run build && node scripts/mend.mjs
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const html = readFileSync('dist/index.html');
const srv = createServer((_q, r) => r.writeHead(200, { 'content-type': 'text/html' }).end(html)).listen(0);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 320, height: 200 } });
await p.goto(`http://localhost:${srv.address().port}/#manual`);
await p.waitForSelector('.title,.error', { timeout: 60000 });
const broken = await p.evaluate(() => {
  const g = __game, tick = (n) => { for (let i = 0; i < n; i++) g.tick(1 / 60); }, out = [];
  g.start(); tick(60);
  for (const [spell, wait] of [[3, 75], [3, 100], [3, 125], [3, 150], [5, 112], [5, 125], [5, 140], [1, 60], [1, 90], [4, 40], [2, 100], [2, 130]]) {
    g.player.pos.set(0, 0.2, 24); g.player.vel.set(0, 0, 0); g.player.sync(true); g.yaw = 0; g.pitch = 0.13; g.mp = 100; g.cd = g.cd.map(() => 0); tick(20);
    g.sel = spell; g.tryCast(); tick(wait);
    g.actors = []; // the spell itself ends here; only the collapse carries on
    g.rebuild(); tick(330);
    out.push(g.dest.stones.filter((s) => s.state !== 0).length);
  }
  return out;
});
await b.close(); srv.close();
const ok = broken.every((n) => n === 0);
console.log('stones still broken after each mid-collapse rebuild:', broken.join(' '), ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
