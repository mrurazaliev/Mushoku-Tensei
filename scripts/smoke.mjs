// Every spell must fell stones and wound monsters, then R must restore all of both.
// usage: npm run build && node scripts/smoke.mjs [1 2 …] [--shots]
import { mkdirSync } from 'node:fs';
import { boot, finish } from './harness.mjs';
const shots = process.argv.includes('--shots'), only = process.argv.slice(2).filter((a) => /^\d$/.test(a)).map((a) => +a - 1);
mkdirSync('shots', { recursive: true });
const { p, errs, close } = await boot(shots ? 1280 : 480, shots ? 720 : 270);
const shot = async (n) => { if (shots) { await p.evaluate(() => { __game.hudT = 0; __game.tick(1e-5); __game.render(); }); await p.screenshot({ path: `shots/${n}.png` }); } };
const at = [[0.12, 0.45], [0.75, 1.25], [0.75, 1.5], [0.85, 1.12, 1.55, 2.2], [0.12, 0.21, 0.4, 0.7], [1.3, 1.95]];
let ok = true;
await p.evaluate(() => { __game.start(); __game.mobs.asleep = true; T.run(1.5); });
for (const i of only.length ? only : [0, 1, 2, 3, 4, 5]) {
  await p.evaluate((i) => {
    const g = __game, M = g.mobs.all; g.rebuild(); T.run(3.5); g.mobs.asleep = true; T.stand(0, 20); T.run(0.3);
    const c = g.aim.point; window.foes = [M[0], M[3], M[6], M[1]]; // an ogre, a Fenrir, a demon and a golem around the target
    const back = i === 4 ? 8 : c.z; foes.forEach((m, k) => T.put(m, [-2.5, 0.6, 3, -5.5][k], back + [1.5, 3, 1.5, 2.5][k]));
    T.run(0.1); g.mp = 100; g.sel = i; g.tryCast();
  }, i);
  let t = 0;
  for (const s of at[i]) { await p.evaluate((d) => T.run(d), s - t); t = s; await shot(`s${i + 1}-${s}`); }
  const r = await p.evaluate(() => {
    const g = __game; let ph = 0, lo = 0, mx = 0;
    for (let k = 0; k < 240; k++) { g.tick(1 / 60); const s = g.stats; ph += s.physics; lo += s.logic; mx = Math.max(mx, s.physics + s.logic); }
    return { felled: g.dest.felled, wounded: foes.filter((m) => m.hp < m.s.hp).length, slain: g.mobs.defeated, hp: foes.map((m) => m.kind + ' ' + Math.max(0, Math.round(m.hp))).join(', '), physics: +(ph / 240).toFixed(2), logic: +(lo / 240).toFixed(2), worst: +mx.toFixed(1) };
  });
  await shot(`s${i + 1}-after`);
  if (i === 0 || i === 2) { // these two fly straight: a second cast, aimed at an ogre in the open
    r.wounded = await p.evaluate((i) => { const g = __game, m = foes[0]; g.rebuild(); T.run(4); T.stand(0, 22); T.put(m, 0, 11); T.run(0.1); for (let k = 0; k < 40; k++) { const v = m.center().sub(g.camera.position); g.yaw = Math.atan2(-v.x, -v.z); g.pitch = Math.asin(v.y / v.length()); g.tick(1 / 60); } g.mp = 100; g.sel = i; g.tryCast(); T.run(3); const o = Math.max(0, m.hp); return o < m.s.hp ? 2 : 0; }, i);
    r.direct = r.wounded > 0;
  }
  console.log(`spell ${i + 1}`, JSON.stringify(r));
  if (!r.felled || r.wounded < 2) ok = false;
}
const left = await p.evaluate(() => {
  const g = __game; g.rebuild(); T.run(4);
  const hurt = g.mobs.all.filter((m) => m.hp !== m.s.hp || !m.root.visible || Math.hypot(m.pos.x - m.home.x, m.pos.z - m.home.z) > 12).length;
  return { broken: g.dest.stones.filter((s) => s.state !== 0).length, hurt, slain: g.mobs.defeated, total: g.dest.total };
});
console.log('after rebuild', JSON.stringify(left));
await close();
finish('spells', ok && !left.broken && !left.hurt && !left.slain, errs);
