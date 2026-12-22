// Monsters: roam without falling off, attack with warning, never stunlock, come back with R.  usage: node scripts/foes.mjs roam|fight
import { boot, finish } from './harness.mjs';
const { p, errs, close } = await boot(320, 200), mode = process.argv[2];
let ok;
if (mode === 'roam') {
  const r = await p.evaluate(() => {
    const g = __game, M = g.mobs.all; g.start(); g.dest.settle(); g.mobs.asleep = true; T.run(2);
    const sag = g.dest.stones.filter((s) => s.state !== 0).map((s) => g.dest.structs[s.struct ?? 0]?.def?.name + '@' + [s.pos?.x, s.pos?.y, s.pos?.z].map((v) => v?.toFixed(1)));
    // walk the hero between landmarks so each pack is simulated in full
    const far = M.map(() => 0), moved = M.map(() => 0);
    for (const [x, z] of [[4, 6], [58, -8], [-47, -44], [-58, 22]]) { T.stand(x, z); for (let k = 0; k < 14; k++) { const b = M.map((m) => [m.pos.x, m.pos.z]); T.run(0.5); M.forEach((m, i) => { moved[i] += Math.hypot(m.pos.x - b[i][0], m.pos.z - b[i][1]); far[i] = Math.max(far[i], Math.hypot(m.pos.x - m.home.x, m.pos.z - m.home.z)); }); } }
    const lost = M.filter((m) => !m.alive || m.pos.y < -10).length;
    // R must revive monsters even when no stone has fallen
    const up = g.aim.point.clone().set(0, 8, 0); M.slice(0, 6).forEach((m) => g.mobs.hurt(m, 9999, up.clone(), m.s.glow)); T.run(3); const slain = g.mobs.defeated; g.rebuild(); T.run(4);
    return { sag, lost, moved: M.map((m, i) => `${m.kind}@${m.home.x},${m.home.z}: ${moved[i].toFixed(0)}m`), strayed: Math.max(...far).toFixed(1), slain, alive: M.filter((m) => m.alive && m.hp === m.s.hp && m.root.visible).length, total: M.length, defeated: g.mobs.defeated, felled: g.dest.felled };
  });
  console.log(JSON.stringify(r, null, 1));
  ok = !r.sag.length && !r.lost && r.slain === 6 && r.alive === r.total && r.defeated === 0;
} else {
  const r = await p.evaluate(() => {
    const g = __game, M = g.mobs.all, out = {}; g.start(); g.mobs.asleep = true; T.run(1);
    for (const kind of ['ogre', 'demon', 'golem', 'fenrir']) {
      g.rebuild(); T.stand(0, 50); g.mobs.asleep = false; const pack = M.filter((m) => m.kind === kind).slice(0, 3); M.forEach((m) => { if (!pack.includes(m)) { m.home.y = 0; m.cool = 1e9; } });
      pack.forEach((m, k) => { m.home0 = m.home.clone(); T.put(m, -6 + k * 6, 38); m.home.set(m.pos.x, m.pos.y, m.pos.z); });
      let hits = 0, last = -9, gap = 99, warned = 0, first = 0, t = 0; const real = g.struck.bind(g);
      g.struck = (d, v) => { const s = g.player.safe <= 0; real(d, v); if (s) { if (!hits) first = t; hits++; gap = Math.min(gap, t - last); last = t; } };
      for (let k = 0; k < 14 * 60; k++) { t = k / 60; g.tick(1 / 60); if (pack.some((m) => m.state === 3)) warned++; }
      g.mp = 100; g.cd = g.cd.map(() => 0); g.sel = 0; const before = g.mp; const can = (g.tryCast(), g.mp < before); // attacked or not, casting works
      delete g.struck; T.run(1); out[kind] = { hits, first: +first.toFixed(1), gap: +gap.toFixed(2), warnedSeconds: +(warned / 60).toFixed(1), castsAfter: can, y: +g.player.pos.y.toFixed(1) };
      pack.forEach((m) => m.home.copy(m.home0)); M.forEach((m) => { m.cool = 1; m.home.y = m.home0?.y ?? m.home.y; });
    }
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
  ok = Object.values(r).every((o) => o.hits > 0 && o.gap > 1.5 && o.warnedSeconds > 0.4 && o.castsAfter);
}
await close(); finish(mode, ok, errs);
