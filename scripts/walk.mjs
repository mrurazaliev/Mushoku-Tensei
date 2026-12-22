// The hero must be able to run between all landmarks, in both directions, without getting stuck.  usage: node scripts/walk.mjs
import { boot, finish } from './harness.mjs';
const { p, errs, close } = await boot(320, 200);
const r = await p.evaluate(() => {
  const g = __game; g.start(); g.mobs.asleep = true; T.run(1);
  const V = g.player.pos.clone().constructor, out = {};
  const legs = { citadel: [[0, 60], [0, 46], [0, 34], [0, 24], [2, 12]], bridge: [[0.4, 21], [9, 19.5], [17.4, 14.7], [22, 8], [26.6, 1.3], [33, -7], [40, -15], [46, -18], [57, -18], [68, -18], [77, -19]], sanctuary: [[0, 20], [-8, 17], [-14.8, 9.6], [-24, -3.4], [-36, -6], [-39.5, -16], [-36, -27], [-40, -38], [-46, -48]], outpost: [[-32, -7], [-41, -2], [-50, 7], [-60, 13]] };
  for (const [n, way] of Object.entries(legs)) for (const [tag, pts] of [['there', way], ['back', way.slice().reverse()]]) {
    T.stand(pts[0][0], pts[0][1]); let t = 0, low = 99, top = 0, fail = null;
    for (const [x, z] of pts.slice(1)) {
      let k = 0, side = 0, best = 1e9, still = 0;
      while (Math.hypot(x - g.player.pos.x, z - g.player.pos.z) > 2.5 && k++ < 900) {
        const a = Math.atan2(x - g.player.pos.x, z - g.player.pos.z) + side, d = Math.hypot(x - g.player.pos.x, z - g.player.pos.z);
        if (d < best - 0.05) { best = d; still = 0; } else if (++still > 40) { side = side ? 0 : (k % 2 ? 1.2 : -1.2); still = 0; best = 1e9; }
        g.player.update(1 / 60, new V(Math.sin(a), 0, Math.cos(a)), still > 25, k === 1, true, a); g.world.step(); t++;
        low = Math.min(low, g.player.pos.y); top = Math.max(top, Math.hypot(g.player.vel.x, g.player.vel.z));
      }
      if (k >= 900) { fail = [x, z, g.player.pos.x.toFixed(1), g.player.pos.y.toFixed(1), g.player.pos.z.toFixed(1)]; break; }
    }
    out[n + ' ' + tag] = { seconds: +(t / 60).toFixed(1), low: +low.toFixed(1), top: +top.toFixed(1), fail };
  }
  return out;
});
for (const [k, v] of Object.entries(r)) console.log(k, JSON.stringify(v));
await close(); finish('walk', Object.values(r).every((o) => !o.fail), errs);
