import * as THREE from 'three';
import type { Game } from '../game/Game';
import type { Handle } from '../vfx/Effects';
import { S, type Stone } from '../world/Destruction';

export interface SpellDef { name: string; hint: string; mp: number; cd: number; color: string; cast(g: Game): void }
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const K = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
const UP = V(0, 1, 0);

const FIRE = K(3.2, 0.95, 0.16), EMBER = K(4, 1.9, 0.35), STORM = K(0.7, 1.5, 3.6), GOLD = K(3, 2.2, 0.8), RED = K(3.2, 0.25, 0.32), BLUE = K(0.2, 0.75, 3.6), VIOLET = K(1.9, 0.5, 3.8);
const GILT = K(3.4, 2.15, 0.42), AMBER = K(2.9, 1.25, 0.12), BLOOD = K(2.3, 0.02, 0.06), STAR = K(1.5, 1.1, 3.6), WHITE = K(3, 3, 3.2);
const LIT = K(2.3, 1.55, 0.55);
const DUST = K(0.86, 0.78, 0.68), ASH = K(0.34, 0.27, 0.33), CHIP = K(0.62, 0.55, 0.5);

/** Shared impact language: flash, ring, dome, cel smoke, chips, grass push, shake. */
function impact(g: Game, p: THREE.Vector3, r: number, col: THREE.Color, smoke: THREE.Color, power: number) {
  const low = V(p.x, Math.max(-9, g.groundY(p) + 0.12), p.z), near = p.y - low.y < r * 0.8;
  g.fx.flare(p, r * 1.7, col, 0.22);
  g.fx.dome(p, r * 1.05, col, 0.42);
  if (near) g.fx.ring(low, r * 1.9, col, 0.6);
  g.fx.light(p.clone().add(V(0, 1, 0)), col, 55 * power, 0.5);
  g.parts.smoke({ p, n: 9 + 9 * power, color: smoke, spread: r * 0.35, speed: r * 2.6, up: 2.5, life: 1.25, size: r * 0.2 });
  g.parts.chips({ p, n: 14 * power + 6, color: CHIP, speed: r * 3.2, up: 6, spread: r * 0.2 });
  g.parts.glow({ p, n: 26 * power + 10, color: col, color2: WHITE, speed: r * 4.4, type: 1, size: 0.34, life: 0.55, drag: 2.6 });
  g.push(p, power);
  g.ripple(p, 0.7 * power);
  g.trauma(0.35 * power + 0.1);
}

export const SPELLS: SpellDef[] = [
  // ------------------------------------------------------------------ 1
  {
    name: 'Fireball', hint: 'Ember Lance: Swift Exploding Flame', mp: 7, cd: 0.42, color: '#ff8a3d',
    cast(g) {
      const p = g.hero.tip.clone(), d = g.aim.point.clone().sub(p).normalize(), vel = d.multiplyScalar(62);
      g.pose(0.28, 0); g.sfx.play('fire');
      g.fx.sigil(p.clone().addScaledVector(d, 0.006), 0.85, FIRE, 0.34, d.clone().normalize());
      const orb = g.fx.spawn('orb', FIRE, 0), halo = g.fx.spawn('halo', FIRE, 0);
      orb.m.scale.setScalar(0.36); halo.m.scale.setScalar(1.7);
      let t = 0;
      g.run((dt) => {
        t += dt;
        const step = vel.length() * dt, hit = g.cast(p, vel, step + 0.4);
        if (hit || t > 2.6) {
          const c = hit ?? p;
          orb.end(0.02); halo.end(0.1);
          g.blast(c, 4.6, 17, 62, { up: 0.45, glow: FIRE });
          impact(g, c, 4.2, FIRE, ASH, 0.8);
          g.parts.glow({ p: c, n: 40, color: EMBER, color2: FIRE, speed: 9, up: 7, grav: -7, drag: 0.8, life: 1.5, size: 0.1 });
          g.parts.smoke({ p: c, n: 7, color: K(1.5, 0.62, 0.2), speed: 7, up: 3, life: 0.45, size: 0.95 });
          if (c.y - g.groundY(c) < 3) g.scorch.paint(c.x, c.z, 3.4, 0.95, 1, 0);
          g.sfx.play('boom', 0.7); g.hitstop(0.045);
          return false;
        }
        p.addScaledVector(vel, dt);
        orb.m.position.copy(p); halo.m.position.copy(p);
        orb.m.rotation.set(t * 9, t * 7, 0);
        g.parts.glow({ p, n: 90 * dt * 2, color: EMBER, color2: FIRE, v: vel.clone().multiplyScalar(0.12), speed: 2.4, spread: 0.25, life: 0.5, size: 0.24, drag: 2, grav: 2 });
        g.parts.smoke({ p, n: 30 * dt, color: ASH, v: vel.clone().multiplyScalar(0.05), speed: 0.6, life: 0.7, size: 0.22 });
        return true;
      });
    },
  },
  // ------------------------------------------------------------------ 2
  {
    name: 'Sunder Storm', hint: 'Eightfold Thunder: Sky-Splitting Barrage', mp: 26, cd: 6, color: '#63a8ff',
    cast(g) {
      const c = g.aim.point.clone(), sky = V(c.x, c.y + 27, c.z), ground = V(c.x, g.groundY(c) + 0.15, c.z);
      g.pose(0.8, 1); g.sfx.play('charge');
      g.fx.sigil(sky, 9, STORM, 2.4); g.fx.sigil(sky.clone().add(V(0, -2.5, 0)), 5.5, GOLD, 2.2); g.fx.sigil(ground, 6.5, STORM, 2.2);
      g.dimTo(0.62, 2.1);
      let t = 0, n = 0, next = 0.55;
      g.run((dt) => {
        t += dt;
        g.parts.glow({ p: sky, n: 40 * dt, color: STORM, spread: 7, speed: 2, life: 0.5, size: 0.14, type: 2 });
        if (Math.random() < dt * 14) { const a = Math.random() * 6.28; g.fx.bolt(sky, V(sky.x + Math.cos(a) * 8, sky.y - Math.random() * 3, sky.z + Math.sin(a) * 8), 0.13, STORM, 0.16, g.camera.position, 1.6); }
        while (t > next && n < 8) {
          const last = n === 7;
          // bolts hunt standing masonry around the target
          let q = c.clone();
          if (!last) {
            const a = n * 2.4 + Math.random(), r = 1.5 + Math.random() * 5.5, w = V(c.x + Math.cos(a) * r, 0, c.z + Math.sin(a) * r);
            q = g.castDown(w.x, w.z, sky.y - 1) ?? w;
            const prey = g.mobs.all.filter((m) => m.alive && Math.hypot(m.pos.x - c.x, m.pos.z - c.z) < 9); // lightning finds the living first
            if (prey.length && n % 2) q = prey[(n >> 1) % prey.length].center().add(V(0, 0.8, 0));
          } else q = g.castDown(c.x, c.z, sky.y - 1) ?? c;
          const from = V(sky.x + (q.x - sky.x) * 0.45, sky.y, sky.z + (q.z - sky.z) * 0.45), w = last ? 0.95 : 0.42;
          g.fx.bolt(from, q, w, STORM, last ? 0.42 : 0.26, g.camera.position, last ? 0.8 : 1);
          for (let i = 0; i < (last ? 5 : 2); i++) { const m = from.clone().lerp(q, 0.25 + Math.random() * 0.5); g.fx.bolt(m, m.clone().add(V((Math.random() - 0.5) * 9, -3 - Math.random() * 5, (Math.random() - 0.5) * 9)), w * 0.35, STORM, 0.2, g.camera.position, 1.5); }
          g.blast(q.clone().add(V(0, -1, 0)), last ? 7.5 : 4, last ? 24 : 9, last ? 120 : 34, { up: 1.5, glow: STORM, spin: 10 });
          impact(g, q, last ? 6 : 3.4, STORM, DUST, last ? 1.25 : 0.6);
          g.flash(last ? 0.55 : 0.2, K(0.85, 0.92, 1)); g.sfx.play('thunder'); g.hitstop(last ? 0.09 : 0.025);
          g.scorch.paint(q.x, q.z, last ? 4 : 1.9, 0.8, 0.7, 1);
          n++; next += last ? 9 : n === 7 ? 0.34 : 0.11 + Math.random() * 0.09;
        }
        return t < 2.2;
      });
    },
  },
  // ------------------------------------------------------------------ 3
  {
    name: 'Hollow Purple', hint: 'Converging Void: All-Erasing Sphere', mp: 42, cd: 9, color: '#b06bff',
    cast(g) {
      const CH = 0.95;
      g.pose(CH + 0.5, 2); g.sfx.play('charge'); g.root(CH + 0.15); g.dimTo(0.5, CH + 0.35);
      const a = g.fx.spawn('orb', RED, 0), b = g.fx.spawn('orb', BLUE, 0), ha = g.fx.spawn('halo', RED, 0), hb = g.fx.spawn('halo', BLUE, 0);
      const c = V(), s = V(), d = V(), pa = V(), pb = V();
      let t = 0, phase = 0, orb: Handle, halo: Handle, life = 0;
      const start = V(), seen = new Set<Stone>(), torn = new Set<object>();
      const place = () => {
        d.copy(g.aim.point).sub(g.chest()).normalize();
        c.copy(g.chest()).addScaledVector(d, 2.1).add(V(0, 0.55, 0)); s.crossVectors(d, UP).normalize();
      };
      place();
      g.fx.sigil(V(g.player.pos.x, g.player.pos.y + 0.06, g.player.pos.z), 3, VIOLET, CH + 0.3);
      g.run((dt) => {
        t += dt;
        if (phase === 0) {
          place();
          const k = Math.min(1, t / CH), e = k * k * k, r = 2.3 * (1 - e), w = t * (3 + 13 * k), up = V().crossVectors(s, d);
          pa.copy(c).addScaledVector(s, Math.cos(w * 0.5) * r).addScaledVector(up, Math.sin(w * 0.5) * r * 0.55);
          pb.copy(c).addScaledVector(s, -Math.cos(w * 0.5) * r).addScaledVector(up, -Math.sin(w * 0.5) * r * 0.55);
          const z = 0.32 * Math.min(1, t * 5) + e * 0.14;
          a.m.position.copy(pa); b.m.position.copy(pb); ha.m.position.copy(pa); hb.m.position.copy(pb);
          a.m.scale.setScalar(z); b.m.scale.setScalar(z); ha.m.scale.setScalar(z * 3.4); hb.m.scale.setScalar(z * 3.4);
          g.parts.converge(pb, 2.2, 60 * dt, BLUE, 0.3, 0.07); // attraction
          g.parts.glow({ p: pa, n: 60 * dt, color: RED, speed: 7, type: 1, life: 0.25, size: 0.08 }); // repulsion
          if (Math.random() < dt * 22 * k) g.fx.bolt(pa, pb, 0.07, VIOLET, 0.12, g.camera.position, 1.8);
          if (k >= 1) {
            phase = 1; t = 0;
            for (const h of [a, b, ha, hb]) h.end(0.05);
            orb = g.fx.spawn('void', VIOLET, 0); halo = g.fx.spawn('halo', VIOLET, 0);
            start.copy(c); d.copy(g.aim.point).sub(c).normalize();
            if (d.y < 0 && c.y - g.groundY(c) < 6) d.setY(Math.max(d.y, -0.035)).normalize(); // hug the earth, don't dive into it
            g.invert(0.09); g.flash(0.35, K(0.9, 0.8, 1)); g.hitstop(0.13); g.trauma(0.6); g.speed(1, 0.7); g.sfx.play('void');
            g.fx.flare(c, 9, VIOLET, 0.4); g.ripple(c, 1.2);
          }
          return true;
        }
        life += dt;
        const R = Math.min(2.3, 0.7 + life * 6), v = 40;
        c.addScaledVector(d, v * dt);
        const gy = g.groundY(c);
        if (gy > -20 && c.y < gy + R * 0.62) c.y = gy + R * 0.62;
        orb.m.position.copy(c); orb.m.scale.setScalar(R); halo.m.position.copy(c); halo.m.scale.setScalar(R * 2.5);
        orb.m.rotation.z += dt * 8;
        const pw = 1 - Math.exp(-dt * 9);
        g.dest.near(c, 8.5, (st, dist) => {
          if (dist < R + 0.15) { if (!seen.has(st)) { seen.add(st); if (st.frag || Math.random() < 0.45) g.dest.dissolve(st, VIOLET, 5); else g.dest.shatter(st, c, 15, VIOLET); } return; }
          if (st.state === S.Intact) { if (dist < 4.4) g.dest.release(st); else return; }
          const q = V().copy(c).sub(st.pos), l = q.length(); q.divideScalar(l);
          const f = (48 * pw * (1 - dist / 8.5)) / (0.6 + 0.4 * Math.cbrt(st.vol));
          g.dest.impulse(st, q.x * f + d.x * f * 0.55, q.y * f + 7 * pw, q.z * f + d.z * f * 0.55, 1.2);
          g.dest.addGlow(st, VIOLET, 0.35);
        });
        // the living are dragged in and unmade; the largest survive a single touch, barely
        g.mobs.drag(c, 8.5, (m, gap) => {
          if (gap < R + 0.2) { if (!torn.has(m)) { torn.add(m); g.mobs.hurt(m, 330, d.clone().multiplyScalar(13).add(V(0, 6, 0)), VIOLET); } return; }
          m.push.addScaledVector(V(c.x - m.pos.x, 0, c.z - m.pos.z).normalize(), 34 * dt);
        });
        g.parts.converge(c, 6, 150 * dt, VIOLET, 0.22, 0.13);
        g.parts.glow({ p: c, n: 130 * dt, color: RED, color2: BLUE, speed: 7, spread: R, life: 0.8, size: 0.14, type: 1, drag: 2 });
        if (gy > -20 && c.y - gy < 4) {
          g.scorch.paint(c.x, c.z, 3.1, 1, 1, 1);
          g.parts.smoke({ p: V(c.x, gy + 0.3, c.z), n: 36 * dt, color: DUST, v: V(-d.x * 6, 3, -d.z * 6), speed: 6, life: 1.2, size: 0.9, spread: 1.6 });
          g.push(c, 0.8);
        }
        if (Math.random() < dt * 26) { const o = V().randomDirection().multiplyScalar(R * 2.6).add(c); g.fx.bolt(c, o, 0.13, VIOLET, 0.12, g.camera.position, 1.6); }
        g.trauma(dt * 1.1);
        if (life > 1.65) {
          orb.end(0.05); halo.end(0.3);
          g.blast(c, 11, 30, 190, { up: 0.5, glow: VIOLET, spin: 12 });
          impact(g, c, 9, VIOLET, DUST, 1.5); g.fx.dome(c, 14, BLUE, 0.7); g.fx.dome(c, 11, RED, 0.6);
          g.flash(0.25, K(0.9, 0.8, 1)); g.sfx.play('boom', 1.3); g.hitstop(0.08); g.trauma(0.5);
          return false;
        }
        return true;
      });
    },
  },
  // ------------------------------------------------------------------ 4
  {
    name: 'Disintegration', hint: 'Sacred Golden Judgment: Catastrophic Annihilation Beam', mp: 28, cd: 4.6, color: '#ffc93c',
    cast(g) {
      const CHARGE = 0.95, HOLD = 1.35, END = CHARGE + 0.2 + HOLD;
      const hit = g.aim.point.clone(), gy = Math.max(g.groundY(hit), -10), low = V(hit.x, gy + 0.14, hit.z), c = V(hit.x, Math.max(hit.y, gy + 1.6), hit.z);
      const view = g.flatAim(), right = V(-view.z, 0, view.x), Z = V(0, 0, 1);
      // the formation is sized by how far away the target is, so it always fills the sky without leaving the frame
      const far = Math.hypot(hit.x - g.camera.position.x, hit.z - g.camera.position.z), k = THREE.MathUtils.clamp(far / 25, 0.55, 1.4), wide = Math.min(1, g.camera.aspect / 1.6);
      g.pose(END, 3); g.sfx.play('charge'); g.dimTo(0.16, END + 0.1);
      // [sideways, up, away from the caster, seal radius, beam radius, landing offset sideways, fires at, landing offset away]
      const L = [
        [0, 11.4, -3, 8.2, 1.75, 0, 0, -4], //                                                 the great seal
        [-14.6, 7.6, -2, 4.8, 1.25, -7.4, 0.09, -5.5], [14.6, 7.6, -2, 4.8, 1.25, 7.4, 0.13, -5.5], //  flanking pair, leaning in
        [-8.4, 8.2, 6, 3.9, 0.8, -5.6, 0.2, 2], [8.4, 8.2, 6, 3.9, 0.8, 5.6, 0.24, 2], //     two more behind
      ];
      const rays = L.map(([x, y, z, r, w, off, at, deep], i) => {
        const p = c.clone().addScaledVector(right, x * k * wide).addScaledVector(view, z * k).add(V(0, y * k, 0)), q = V(low.x, gy - 0.3, low.z).addScaledVector(right, off * k * wide).addScaledVector(view, deep * k), d = q.clone().sub(p), len = d.length();
        return { p, q, d: d.divideScalar(len), len, r: r * k * (i ? 0.6 + 0.4 * wide : 0.5 + 0.5 * wide), w: w * (0.3 + 0.7 * k) * (0.35 + 0.65 * wide), i, born: 0.04 + i * 0.07, fire: CHARGE + at, seals: [] as Handle[], halo: null as Handle | null, col: null as Handle | null, helix: null as Handle | null, aura: null as Handle | null, landed: false, ringT: 0 };
      });
      const seen = new Set<Stone>(), rel = V(), q = V(), dust = K(0.98, 0.76, 0.46);
      let t = 0, second = false;
      const burst = (n: number, speed: number, size: number) => { for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, x = Math.cos(a), z = Math.sin(a); g.parts.smoke({ p: V(low.x + x * 2.6, gy + 0.6, low.z + z * 2.6), n: 2, color: i % 3 ? DUST : dust, v: V(x * speed, 2.6, z * speed), speed: 3, up: 2, life: 1.8, size, drag: 1.9, spread: 0.8 }); } };
      g.run((dt) => {
        t += dt;
        g.heat(c, 10, 0.25);
        for (const R of rays) {
          if (t < R.born) continue;
          if (!R.seals.length) {
            const h = g.fx.seal(R.p, R.r, GILT, R.d); h.u.k.value = 0; R.seals.push(h);
            R.halo = g.fx.spawn('halo', LIT, 0); R.halo.m.position.copy(R.p); R.halo.m.scale.setScalar(R.r * 1.7); R.halo.u.a.value = 0;
            g.fx.flare(R.p, R.r * 0.7, LIT, 0.2);
          }
          const o = Math.min(1, (t - R.born) / 0.34), heat = Math.min(1, (t - R.born) / (R.fire - R.born)), on = t - R.fire, kick = on >= 0 ? Math.max(0, 1 - on * 4) : 0;
          R.seals.forEach((h, j) => {
            h.u.k.value = Math.min(1, Math.max(0, (t - R.born - j * 0.12) / 0.34)); h.u.h.value = on >= 0 ? 1.1 : heat * heat;
            h.m.position.copy(R.p).addScaledVector(R.d, -R.r * 0.12 * kick); h.m.scale.setScalar(R.r * (0.7 + 0.3 * o + 0.09 * kick));
          });
          R.halo!.u.a.value = 0.05 * heat + 0.2 * kick + (on >= 0 ? 0.06 : 0);
          if (on < 0) { if (heat > 0.2) g.parts.converge(R.p, R.r * 0.95, (R.i ? 40 : 110) * dt, LIT, 0.32, 0.07); continue; }
          if (!R.col) {
            R.col = g.fx.spawn('column', GILT, 0); R.aura = g.fx.spawn('beam', AMBER, 0); R.helix = g.fx.spawn('helix', GILT, 0);
            for (const h of [R.col, R.aura, R.helix]) { h.m.position.copy(R.p); h.m.quaternion.setFromUnitVectors(Z, R.d); }
            g.fx.flare(R.p, R.r * 0.8, LIT, 0.22); g.trauma(R.i ? 0.12 : 0.3);
            if (!R.i) { g.sfx.play('ray'); g.flash(0.3, K(1, 0.93, 0.72)); }
          }
          // the head races down, the column swells, holds, then pinches shut
          const reach = Math.min(1, on / 0.1), close = Math.min(1, Math.max(0, (END - t) / 0.2)), swell = (0.35 + 0.65 * Math.min(1, on / 0.16)) * (1 + 0.22 * kick + 0.035 * Math.sin(t * 46 + R.i)) * close, len = Math.max(0.1, R.len * reach), w = R.w * swell;
          for (const [h, s, a] of [[R.col, 1.55, 1], [R.aura!, 1.9, 0.10], [R.helix!, 1.15, R.i > 2 ? 0.4 : 1.5]] as const) { h.m.scale.set(w * s, w * s, len); h.u.len.value = len; h.u.a.value = a; }
          R.col.u.land.value = reach;
          if (reach < 1) continue;
          if (!R.landed) {
            R.landed = true;
            const land = V(R.q.x, gy + 0.16, R.q.z);
            g.fx.ring(land, R.w * 5.5, LIT, 0.6); g.fx.flare(V(land.x, gy + 1, land.z), R.w * 3, LIT, 0.3); g.push(land, 1);
            g.scorch.paint(land.x, land.z, R.w * 1.9, 1, 1, 0); g.fx.light(V(land.x, gy + 3, land.z).addScaledVector(view, -2), LIT, R.i ? 45 : 110, 1.7);
            if (!R.i) {
              g.blast(V(low.x, gy + 1.2, low.z), 11, 30, 230, { up: 0.95, glow: LIT, spin: 11 }); impact(g, V(low.x, gy + 1, low.z).addScaledVector(view, -4 * k), 5.6, LIT, dust, 1.7);
              g.fx.ring(land, 24, LIT, 0.95); g.fx.dome(land, 7, AMBER, 0.45); burst(16, 17, 1.35);
              g.hitstop(0.09); g.trauma(0.6); g.sfx.play('boom', 1.35);
            } else { g.blast(V(land.x, gy + 1, land.z), 6.5, 15, 90, { up: 0.8, glow: LIT }); g.trauma(0.2); }
          }
          // collars of light slide down the big columns and pulse out along the ground
          R.ringT -= dt;
          if (R.ringT <= 0) { R.ringT = R.i ? 0.34 : 0.2; g.fx.ring(V(R.q.x, gy + 0.2, R.q.z), R.w * (R.i ? 4 : 6.5), R.i ? AMBER : LIT, 0.5); }
          g.mobs.drag(q.copy(R.p).addScaledVector(R.d, R.len - 1.2), R.w + 0.8, (m) => { m.u.uHit.value = 0.6; g.mobs.hurt(m, 150 * dt, V(), LIT); });
          // anything inside a column burns away; a few big stones burst into chunks first
          let budget = 5;
          for (const list of [g.dest.stones, g.dest.frags]) for (const st of list.slice()) {
            if (budget <= 0) break;
            if (st.state === S.Gone || st.state === S.Mending || st.dissRate || seen.has(st)) continue;
            rel.copy(st.pos).sub(R.p); const along = rel.dot(R.d);
            if (along < R.r * 0.5 || along > R.len + 1) continue;
            const off = Math.sqrt(Math.max(0, rel.lengthSq() - along * along)), half = Math.min(st.size.x, st.size.y, st.size.z) * 0.5;
            if (off > half + R.w * 0.85) { if (off < half + R.w * 2.6) g.dest.addGlow(st, AMBER, 0.25); continue; }
            seen.add(st); budget--;
            if (!st.frag && seen.size % 3) g.dest.shatter(st, q.copy(st.pos).addScaledVector(R.d, 0.8).addScaledVector(rel.addScaledVector(R.d, -along), -0.4), 15, LIT); else g.dest.dissolve(st, LIT, st.frag ? 4 : 2.8);
            g.parts.glow({ p: st.pos, n: 8, color: LIT, color2: AMBER, speed: 7, up: 6, grav: -7, drag: 0.8, life: 1.4, size: 0.1 });
            g.combo(0);
          }
          const n = R.i ? 0.35 : 1;
          g.parts.glow({ p: V(R.q.x, gy + 0.4, R.q.z), n: 150 * n * dt, color: LIT, color2: WHITE, spread: R.w, speed: 9, up: 13, type: 1, life: 0.8, size: 0.12, grav: -15, drag: 0.8 });
          g.parts.glow({ p: V(R.q.x, gy + 1, R.q.z), n: 70 * n * dt, color: LIT, color2: AMBER, spread: R.w * 2.4, speed: 3, up: 5, life: 1.9, size: 0.1, drag: 0.6 });
          g.parts.smoke({ p: V(R.q.x, gy + 0.6, R.q.z), n: 34 * n * dt, color: Math.random() < 0.6 ? dust : DUST, spread: R.w * 2.2, speed: 8, up: 2.2, life: 1.6, size: 1.05 });
        }
        if (t > CHARGE) g.trauma(dt * 1.5);
        // second heave once every column is down: the rest of the cluster lets go
        if (!second && t > CHARGE + 0.62) { second = true; const p = V(low.x, gy + 2.5, low.z); g.blast(p, 19, 27, 130, { up: 0.8, glow: LIT, spin: 10 }); g.fx.ring(low, 30, AMBER, 1.0); burst(14, 21, 1.5); g.trauma(0.45); g.sfx.play('boom', 0.9); g.ripple(p, 1.1); }
        if (t < END) return true;
        const p = V(low.x, gy + 2, low.z);
        g.blast(p, 8, 15, 80, { up: 0.9, glow: LIT }); g.fx.flare(p, 11, LIT, 0.35); g.fx.ring(low, 20, LIT, 0.8);
        g.parts.glow({ p, n: 170, color: LIT, color2: AMBER, spread: 4, speed: 8, up: 9, grav: -4, drag: 0.9, life: 2.6, size: 0.11 });
        g.flash(0.2, K(1, 0.93, 0.72)); g.trauma(0.3);
        for (const R of rays) { for (const h of [R.col, R.aura, R.helix]) h?.end(0.06); R.halo?.end(0.3); R.seals.forEach((h, j) => h.end(0.35 + R.i * 0.04 + j * 0.05)); }
        return false;
      });
    },
  },
  // ------------------------------------------------------------------ 5
  {
    name: 'Katana Man', hint: 'Crimson Iaido: Executioner’s Crossing Cuts', mp: 20, cd: 3.2, color: '#ff2338',
    cast(g) {
      const DRAW = 0.16, POSE = 0.95;
      g.pose(POSE, 4); g.root(DRAW); g.sfx.play('pick'); g.dimTo(0.7, 0.7);
      const d = g.flatAim(), s = V(-d.z, 0, d.x), eye = g.chest().addScaledVector(s, -0.3).add(V(0, -0.35, 0));
      g.fx.cut(eye, V(s.x, 0.12, s.z), UP, 2.4, 0.03, BLOOD, 0.22, 0); // glint as the blade leaves the sheath
      // [time, roll, half width, lift, reach]
      const cuts = [[DRAW, -0.07, 8, 0.0, 21], [DRAW + 0.17, 0.74, 8.5, 2.1, 21], [DRAW + 0.25, -0.74, 8.5, 2.1, 21], [DRAW + 0.45, 0.1, 10, 1.1, 25]];
      let t = 0, n = 0, dashed = false;
      g.run((dt) => {
        t += dt;
        if (t >= DRAW && !dashed) { dashed = true; g.player.lunge(d, 34, 0.17); g.speed(1, 0.42); g.sfx.play('dash'); g.streaks(d, 7, BLOOD, 8.5, 0.34); }
        while (n < 4 && t >= cuts[n][0]) { shear(g, cuts[n], n); n++; }
        return n < 4;
      });
    },
  },
  // ------------------------------------------------------------------ 6
  {
    name: 'Ruin Nova', hint: 'Falling Star: Island-Shaking Impact', mp: 55, cd: 12, color: '#ffd76a',
    cast(g) {
      const c = g.aim.point.clone(); c.y = Math.max(g.groundY(c), -10) + 0.12;
      const FALL = 1.75, from = c.clone().add(V(-38, 62, -30)), R = 11;
      g.pose(1.1, 5); g.sfx.play('meteor'); g.dimTo(0.42, FALL + 0.1);
      g.fx.sigil(c, R, STAR, FALL + 0.25); g.fx.sigil(c.clone().add(V(0, 0.5, 0)), R * 0.55, GOLD, FALL + 0.2);
      for (let i = 0; i < 3; i++) g.fx.sigil(from.clone().lerp(c, 0.18 + i * 0.22), 7 - i * 1.4, i % 2 ? GOLD : STAR, FALL, from.clone().sub(c).normalize());
      const rock = g.fx.spawn('orb', K(2.6, 1.5, 0.7), 0), halo = g.fx.spawn('halo', STAR, 0), p = V(), v = c.clone().sub(from).divideScalar(FALL);
      let t = 0;
      g.run((dt) => {
        t += dt;
        const k = Math.min(1, t / FALL);
        p.lerpVectors(from, c, k * k * (1.6 - 0.6 * k));
        rock.m.position.copy(p); rock.m.scale.setScalar(2.1 + k * 0.5); rock.m.rotation.set(t * 3, t * 2, 0); halo.m.position.copy(p); halo.m.scale.setScalar(9);
        g.parts.glow({ p, n: 210 * dt, color: GOLD, color2: STAR, spread: 1.6, v: v.clone().multiplyScalar(0.1), speed: 5, life: 0.9, size: 0.42 });
        g.parts.smoke({ p, n: 40 * dt, color: K(0.75, 0.6, 0.85), spread: 1.4, speed: 1.4, life: 1.4, size: 1.1 });
        // reverse gravity inside the sigil while it falls
        if (t > 0.45) {
          g.dest.near(c, R * 0.82, (st) => {
            if (st.state === S.Intact) { if (Math.random() < dt * 1.5) g.dest.release(st); return; }
            if (st.pos.y < c.y + 7) g.dest.impulse(st, 0, 38 * dt, 0, 0.5);
            g.dest.addGlow(st, STAR, 0.4);
          });
          const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * R;
          g.parts.glow({ p: V(c.x + Math.cos(a) * r, c.y, c.z + Math.sin(a) * r), n: 120 * dt, color: STAR, color2: GOLD, spread: 2, v: V(0, 9, 0), type: 1, life: 0.7, size: 0.1, drag: 0.5 });
        }
        g.trauma(dt * k * 0.7);
        if (k >= 1) {
          rock.end(0.03); halo.end(0.2);
          const e = c.clone().add(V(0, 0.8, 0));
          g.blast(e, R + 4, 36, 400, { up: 0.55, glow: K(3, 1.4, 0.8), spin: 14 });
          impact(g, e, R, GOLD, DUST, 1.9); g.fx.dome(e, R * 1.6, STAR, 0.8); g.fx.ring(c, R * 2.6, STAR, 0.95);
          for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.28; g.parts.smoke({ p: V(c.x + Math.cos(a) * 3, c.y + 0.5, c.z + Math.sin(a) * 3), n: 3, color: DUST, v: V(Math.cos(a) * 20, 1.5, Math.sin(a) * 20), speed: 3, life: 1.6, size: 1.5, drag: 2.2 }); }
          g.scorch.paint(c.x, c.z, R * 0.85, 1, 1, 0); g.invert(0.06); g.flash(0.6, K(1, 0.95, 0.85)); g.hitstop(0.16); g.trauma(1); g.speed(1, 0.4); g.sfx.play('boom', 1.5);
          return false;
        }
        return true;
      });
    },
  },
];

/** One iaido cut: draws the slash, then races a flat blade plane outward, splitting stones exactly along it. */
function shear(g: Game, [, roll, W, lift, reach]: number[], i: number) {
  const d = g.aim.point.clone().sub(g.chest()); d.y = THREE.MathUtils.clamp(d.y / Math.max(1, Math.hypot(d.x, d.z)), -0.05, 0.3) * Math.hypot(d.x, d.z); d.normalize();
  const s = V().crossVectors(d, UP).normalize(), up = V().crossVectors(s, d).normalize();
  const ax = s.clone().multiplyScalar(Math.cos(roll)).addScaledVector(up, Math.sin(roll)), nn = V().crossVectors(ax, d).normalize();
  const o = g.chest().add(V(0, lift - 0.1, 0)), p = o.clone(), last = i === 3, seen = new Set<Stone>(), cutM = new Set<object>(), rel = V();
  const show = o.clone().addScaledVector(d, last ? 6.5 : 5.5), dir = i % 2 ? ax.clone().negate() : ax;
  g.fx.cut(show, dir, nn, W * 2.1, last ? 0.55 : 0.42, BLOOD, last ? 0.5 : 0.4);
  g.fx.cut(show.clone().addScaledVector(nn, 0.5).addScaledVector(d, 0.6), dir, nn, W * 1.5, 0.045, BLOOD, 0.3, 0); // hairline echo
  if (i === 0 || last) g.fx.arc(g.chest().add(V(0, -0.25, 0)), ax, d, last ? 4.2 : 3.2, BLOOD, 0.17);
  g.sfx.play('slash'); g.trauma(last ? 0.32 : 0.18); g.hitstop(last ? 0.06 : 0.03);
  if (last) g.flash(0.2, K(0.75, 0.02, 0.05));
  let t = 0, z = 0, marks = 0;
  g.run((dt) => {
    t += dt;
    const step = 120 * dt, z0 = z;
    z = Math.min(reach, z + step); p.copy(o).addScaledVector(d, z);
    let cuts = 0;
    g.dest.near(p, W + 2 + step, (st) => {
      if (seen.has(st)) return;
      rel.copy(st.pos).sub(o);
      const f = rel.dot(d), u = Math.abs(rel.dot(ax)), v = rel.dot(nn);
      if (f < z0 - 1.5 || f < -0.3 || f > z || u > W * Math.sqrt(Math.max(0.2, 1 - 0.4 * (f / reach)))) return;
      if (Math.abs(v) > (st.size.y * Math.abs(nn.y) + Math.max(st.size.x, st.size.z) * 0.7 * Math.sqrt(1 - nn.y * nn.y)) * 0.5) return;
      seen.add(st); cuts++;
      // a full rubble budget never blunts the blade: each half retires the oldest piece, which dissolves away
      // the upper half slides along the cut face
      const sl = (i % 2 ? -1 : 1) * (Math.abs(roll) > 0.3 ? -Math.sign(roll) * (i % 2 ? -1 : 1) : 1) * 4.2;
      const at = st.pos.clone().addScaledVector(nn, -v);
      g.dest.slice(st, { p: at, n: nn }, V(ax.x * sl + d.x * 2.6, ax.y * sl * 0.4, ax.z * sl + d.z * 2.6), BLOOD);
      if (marks < 7 && !st.frag) { marks++; g.fx.cut(at.addScaledVector(d, -Math.max(st.size.x, st.size.z) * 0.75), dir, nn, 3.4, 0.05, BLOOD, 0.26, 0); g.parts.glow({ p: at, n: 5, color: BLOOD, color2: EMBER, v: dir.clone().multiplyScalar(12), speed: 5, type: 1, life: 0.28, size: 0.1 }); }
    });
    for (const m of g.mobs.all) {
      if (!m.alive || cutM.has(m)) continue;
      m.center(rel).sub(o); const f = rel.dot(d);
      if (f < z0 - 1.5 || f < -1 || f > z + m.s.r || Math.abs(rel.dot(ax)) > W + m.s.r || Math.abs(rel.dot(nn)) > m.cy * 1.5 + 0.4) continue;
      cutM.add(m); cuts++;
      const at = m.center();
      g.mobs.hurt(m, last ? 95 : 58, d.clone().multiplyScalar(last ? 15 : 5).addScaledVector(ax, (i % 2 ? -1 : 1) * 4).add(V(0, last ? 6 : 1.5, 0)), BLOOD);
      g.fx.cut(at, dir, nn, m.cy * 3.4, 0.09, BLOOD, 0.24, 0); g.parts.glow({ p: at, n: 16, color: BLOOD, color2: EMBER, v: dir.clone().multiplyScalar(14), speed: 6, type: 1, life: 0.32, size: 0.13 });
    }
    if (cuts) { g.hitstop(0.02); g.trauma(0.06); }
    return z < reach && t < 1;
  });
}
