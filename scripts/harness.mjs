// Boots the built game headlessly with a hand-cranked clock (#manual).
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
export async function boot(width = 1280, height = 720) {
  const html = readFileSync('dist/index.html'), errs = [];
  const srv = createServer((_q, r) => r.writeHead(200, { 'content-type': 'text/html' }).end(html)).listen(0);
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: +(process.env.DSF ?? 1) });
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader|GL Driver/i.test(m.text())) errs.push(m.text().slice(0, 1800)); });
  p.on('pageerror', (e) => errs.push(String(e.stack)));
  await p.goto(`http://localhost:${srv.address().port}/#manual`);
  await p.waitForSelector('.title,.error', { timeout: 120000 });
  if (await p.$('.error')) errs.push('the game did not start');
  await p.evaluate(() => {
    window.T = {
      run: (s) => { for (let i = 0; i < s * 60; i++) __game.tick(1 / 60); },
      /** stand at x,z facing yaw with everything charged */
      stand: (x, z, yaw = 0, pitch = 0.12) => { const g = __game, y = g.castDown(x, z, 60)?.y ?? 5; g.player.pos.set(x, y + 0.1, z); g.player.vel.set(0, 0, 0); g.player.sync(true); g.look.set(x, y + 1.7, z); g.yaw = yaw; g.pitch = pitch; g.mp = 100; g.cd = g.cd.map(() => 0); },
      put: (m, x, z) => { const y = __game.castDown(x, z, 40)?.y ?? 0; m.pos.set(x, y, z); m.vel.set(0, 0, 0); m.body.setTranslation({ x, y: y + m.cy, z }, true); },
    };
  });
  return { p, errs, close: async () => { await b.close(); srv.close(); } };
}
export function finish(name, ok, errs) {
  if (errs.length) { ok = false; console.log('console problems:\n' + [...new Set(errs)].join('\n---\n').slice(0, 6000)); }
  console.log(name, ok ? 'PASS' : 'FAIL'); process.exitCode = ok ? 0 : 1;
}
