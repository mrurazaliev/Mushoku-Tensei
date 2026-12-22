// Rebuilding in the middle of a collapse must still restore every stone.  usage: npm run build && node scripts/mend.mjs
import { boot, finish } from './harness.mjs';
const { p, errs, close } = await boot(320, 200);
const broken = await p.evaluate(() => {
  const g = __game, tick = (n) => { for (let i = 0; i < n; i++) g.tick(1 / 60); }, out = [];
  g.start(); g.mobs.asleep = true; tick(60);
  for (const [spell, wait] of [[3, 75], [3, 100], [3, 125], [3, 150], [5, 112], [5, 125], [5, 140], [1, 60], [1, 90], [4, 40], [2, 100], [2, 130]]) {
    T.stand(0, 22, 0, 0.13); tick(20);
    g.sel = spell; g.tryCast(); tick(wait);
    g.actors = []; // the spell itself ends here; only the collapse carries on
    g.rebuild(); tick(330);
    out.push(g.dest.stones.filter((s) => s.state !== 0).length);
  }
  return out;
});
await close();
console.log('stones still broken after each mid-collapse rebuild:', broken.join(' '));
finish('mend', broken.every((n) => n === 0), errs);
