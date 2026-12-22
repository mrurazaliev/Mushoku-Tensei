import { heightAt, noise2 } from './Terrain';
import type { Kind } from './masonry';

/** Prefab blueprint language: every ruin is a list of stones in its own local frame. */
export interface StoneDef {
  k: Kind; p: [number, number, number]; s: [number, number, number];
  rz?: number; ry?: number; tint?: string; moss?: number;
  /** carves a dark arched window into the faces */
  win?: number;
  /** part of a load-sharing arch ring */
  arch?: boolean;
  /** > 0 wedge that widens upward, < 0 narrows upward on both axes */
  taper?: number;
}
export interface Structure { name: string; x: number; z: number; yaw: number; stones: StoneDef[]; loose?: boolean }

const J = (i: number, j = 0) => noise2(i * 7.31 + 0.5, j * 3.77 + 0.5) - 0.5;

/** Attic base, fluted shaft with entasis, carved capital. Negative heights end in a broken stump. */
function pillar(o: StoneDef[], x: number, z: number, drums: number, whole = true, r = 1.5, sc = 1) {
  o.push({ k: 'base', p: [x, 0.42 * sc, z], s: [2.15 * sc, 0.84 * sc, 2.15 * sc], moss: 0.7 });
  let y = 0.84 * sc;
  for (let i = 0; i < drums; i++) {
    const h = [1.3, 1.02, 1.2, 1.08, 1.15][(i + Math.abs(Math.round(x))) % 5] * sc, d = r * sc * (1 - 0.035 * i * (i / 5 + 0.5)), last = !whole && i === drums - 1;
    o.push({ k: last ? 'stump' : 'shaft', p: [x + J(i, x) * 0.05, y + h / 2, z + J(i, z) * 0.05], s: [d, h, d], ry: J(i, x + z) * (last ? 6 : 0.12), moss: 0.5 });
    y += h;
  }
  if (whole) { o.push({ k: 'capital', p: [x, y + 0.55 * sc, z], s: [2.0 * sc, 1.1 * sc, 2.0 * sc], moss: 0.6 }); y += 1.1 * sc; }
  return y;
}

type WallOpts = { hole?: (x: number, y: number) => boolean; win?: (x: number, course: number) => boolean; crenel?: boolean; alongZ?: boolean };
/** Random ashlar: stone lengths and course heights vary so nothing lines up into a grid. */
function wall(out: StoneDef[], x0: number, x1: number, z: number, t: number, top: (x: number) => number, w: WallOpts = {}) {
  const o: StoneDef[] = [];
  let y0 = 0, prev: [number, number][] = [];
  for (let c = 0; c < 30; c++) {
    const H = [1.15, 0.98, 1.08, 0.94, 1.12][c % 5], y = y0 + H / 2;
    let x = x0 - (c % 2 ? 0.95 : 0) - (c % 3) * 0.2, any = false, i = 0;
    const row: [number, number][] = [], held = (q: number) => !c || prev.some(([l, r]) => q > l - 0.02 && q < r + 0.02);
    while (x < x1 - 0.01) {
      const L = 1.7 + (J(c * 3 + i, x0) + 0.5) * 1.0;
      let a = Math.max(x0, x), b = Math.min(x1, x + L);
      if (x1 - b < 0.6) b = x1;
      if (a - x0 < 0.4) a = x0;
      const m = (a + b) / 2;
      if (b - a > 0.3 && y < top(m) && !w.hole?.(m, y) && (held(m) || (held(a + 0.2) && held(b - 0.2)))) {
        row.push([a, b]);
        const cap = y + H > top(m), th = t * (1 + J(m, c * 2) * 0.1);
        o.push({ k: c === 0 ? 'plinth' : 'box', p: [m, y, z + J(c, m) * 0.08], s: [b - a, H, c === 0 ? t * 1.2 : th], moss: (cap ? 0.95 : 0.45) + J(m, c), win: w.win?.(m, c) ? 1 : 0 });
        any = true;
      }
      x = b >= x1 ? x1 : b; i++;
      if (x === x1) break;
    }
    if (!any) break;
    y0 += H; prev = row;
  }
  if (w.crenel) for (let x = x0 + 0.55, i = 0; x < x1 - 0.3; x += 1.62, i++) if (J(i, x0 + z) > -0.3 && prev.some(([a, b]) => x > a + 0.1 && x < b - 0.1)) o.push({ k: 'box', p: [x, y0 + 0.45, z], s: [0.92, 0.9, t * 0.72], moss: 0.7 });
  if (w.alongZ) for (const s of o) { s.p = [s.p[2], s.p[1], s.p[0]]; s.s = [s.s[2], s.s[1], s.s[0]]; }
  out.push(...o);
}

/** Ring of wedge stones carrying its own weight between two piers. */
function arch(o: StoneDef[], cx: number, y: number, z: number, R: number, th: number, depth: number, n: number) {
  for (let i = 0; i < n; i++) {
    const a = Math.PI * ((i + 0.5) / n), w = (Math.PI * (R + th / 2)) / n, key = i === (n - 1) / 2, j = 1 + J(i, cx) * 0.05;
    o.push({
      k: 'box', p: [cx - Math.cos(a) * (R + th / 2), y + Math.sin(a) * (R + th / 2) + (key ? 0.06 : 0), z],
      s: [w * 0.995, th * (key ? 1.18 : j), depth * (key ? 1.1 : j)], rz: Math.PI / 2 - a, moss: 0.55, arch: true, taper: th / (R + th / 2),
    });
  }
}

/** Four-square tower: two interlocking stones per course, corbelled top and battlements. `ruin` leaves the last courses sheared. */
function squareTower(o: StoneDef[], x: number, z: number, w: number, H: number, n: number, ruin = false) {
  const h = w / 2;
  for (let c = 0; c < n; c++) {
    const y = H * (c + 0.5), g = J(c, x + w) * 0.5, k: Kind = c === 0 ? 'plinth' : 'box', b = c === 0 ? 1.12 : 1 + J(c, x) * 0.03, win = c > 1 && (c + 1) % 4 === 0 ? 1 : 0;
    if (ruin && c === n - 1) { o.push({ k: 'box', p: [x - h / 2, y, z], s: [h, H, w], moss: 1 }); return; }
    if (c % 2) o.push({ k, p: [x, y, z - h / 2 + g / 2], s: [w * b, H, h + g], moss: 0.4, win }, { k, p: [x, y, z + h / 2 + g / 2], s: [w * b, H, h - g], moss: 0.4, win });
    else o.push({ k, p: [x - h / 2 + g / 2, y, z], s: [h + g, H, w * b], moss: 0.4 }, { k, p: [x + h / 2 + g / 2, y, z], s: [h - g, H, w * b], moss: 0.4 });
  }
  const y = H * n, q = w * 0.53, m = w * 0.27;
  o.push({ k: 'cornice', p: [x, y + 0.4, z], s: [w * 1.24, 0.8, w * 1.24], moss: 0.6 });
  for (const [i, j] of [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]) if (J(i * 3 + x, j * 5) > -0.36) o.push({ k: 'box', p: [x + i * q, y + 1.3, z + j * q], s: [i && !j ? 0.7 : m, 1, j && !i ? 0.7 : m], moss: 0.7 });
}

/** Round tower of drum courses with a flared parapet. */
function roundTower(o: StoneDef[], x: number, z: number, d: number, H: number, n: number, ruin = false) {
  for (let c = 0; c < n; c++) o.push({ k: 'drum', p: [x, H * (c + 0.5), z], s: [d * (c ? 1 : 1.1), H, d * (c ? 1 : 1.1)], ry: c * 0.4, moss: c ? 0.35 : 0.9, win: c > 1 && c % 3 === 0 ? 1 : 0 });
  const y = H * n;
  if (ruin) { // a bite out of the crown
    for (let i = 0; i < 5; i++) { const a = 2.4 + i * 0.72; o.push({ k: 'box', p: [x + Math.sin(a) * d * 0.36, y + 0.5, z + Math.cos(a) * d * 0.36], s: [1.25, 1 + J(i, x) * 0.3, 0.95], ry: a, moss: 1 }); }
    return;
  }
  o.push({ k: 'drum', p: [x, y + 0.45, z], s: [d * 1.2, 0.9, d * 1.2], moss: 0.5 });
  for (let i = 0; i < 8; i++) if (J(i, x + z) > -0.38) { const a = (i / 8) * Math.PI * 2; o.push({ k: 'box', p: [x + Math.sin(a) * d * 0.52, y + 1.35, z + Math.cos(a) * d * 0.52], s: [d * 0.27, 0.9, 0.55], ry: a, moss: 0.6 }); }
}

/** The castle on the approach: gatehouse curtain, round corner towers and a tall keep, already half in ruin. */
function castle(): Structure {
  const o: StoneDef[] = [];
  roundTower(o, -9.6, 7, 4.2, 1.35, 6);
  roundTower(o, 9.6, 7, 4.2, 1.35, 5, true);
  roundTower(o, -7.2, -5.5, 3.9, 1.4, 9);
  roundTower(o, 10.4, -5.5, 3.7, 1.4, 8);
  squareTower(o, 3.4, -4.6, 5.2, 1.5, 11);
  // front curtain with the gate; the right flank has started to slump
  wall(o, -7.4, 7.4, 7, 1.7, (x) => (x > 3 ? 6.6 - (x - 3) * 0.75 : 6.4), { hole: (x, y) => Math.abs(x) < 1.75 && y < 4.1, win: (x, c) => c === 3 && Math.abs(Math.abs(x) - 4.8) < 0.9, crenel: true });
  wall(o, -5.1, 0.7, -5.5, 1.5, () => 8.4, { win: (x, c) => (c === 4 || c === 6) && (Math.round(x * 2) & 1) === 0, crenel: true });
  wall(o, -3.2, 4.8, -8.2, 1.5, () => 6.4, { alongZ: true, crenel: true });
  wall(o, -3.5, 4.7, 10.2, 1.5, (x) => 5.6 + J(x, 3) * 3, { alongZ: true });
  // broken spurs of wall in the yard, like teeth
  squareTower(o, -4.3, 11.4, 1.9, 1.05, 4, true);
  squareTower(o, 5.4, 11.6, 2.2, 1.05, 5, true);
  return { name: 'Castle', x: 0, z: -9, yaw: 0, stones: o };
}

/** Roman arcade: piers, round arches, engaged columns and an entablature. `gone` lists fallen bays, `attic` adds a small second tier. */
function arcade(name: string, x: number, z: number, yaw: number, bays: number, gone: number[], columns: boolean, attic = false): Structure {
  const o: StoneDef[] = [], span = 6.4, X = (i: number) => (i - bays / 2) * span;
  for (let i = 0; i <= bays; i++) {
    const px = X(i), lone = gone.includes(i) && gone.includes(i - 1), stub = lone || (i === bays && gone.includes(i - 1)) || (i === 0 && gone.includes(0));
    for (let c = 0; c < (stub ? 3 : 5); c++) o.push({ k: c ? 'box' : 'plinth', p: [px, 0.55 + c * 1.1, 0], s: [c ? 1.95 - J(c, i) * 0.1 : 2.3, 1.1, c ? 2.5 - J(i, c) * 0.12 : 2.9], moss: 0.5 + (stub && c === 2 ? 0.6 : 0) });
    if (columns) pillar(o, px, 2.25, stub ? 3 : 6, !stub, 1.3, 0.98);
    if (stub) continue;
    o.push({ k: 'cornice', p: [px, 5.7, 0], s: [2.35, 0.4, 2.95], moss: 0.8 }, { k: 'box', p: [px, 6.75, 0], s: [1.25, 1.7, 2.2], moss: 0.4 }, { k: 'box', p: [px, 8.2, 0], s: [1.25, 1.2, 2.2], moss: 0.5 });
  }
  for (let i = 0; i < bays; i++) {
    if (gone.includes(i)) continue;
    const cx = X(i) + span / 2;
    arch(o, cx, 5.9, 0, 1.95, 0.75, 2.1, 9);
    for (const k of [-1, 1]) {
      const ex = cx + (k * span) / 4;
      o.push({ k: 'cornice', p: [ex, 9.15, columns ? 0.75 : 0], s: [span / 2 - 0.02, 0.7, columns ? 4.6 : 3.1], moss: 1.1 });
      if (!attic && J(i * 2 + k, x) > -0.2) o.push({ k: 'box', p: [ex + J(k, i) * 0.6, 9.5 + 0.55, columns ? 0.5 : 0], s: [2.5 + J(i, k), 1.1, columns ? 2.6 : 1.6], moss: 1 });
      if (attic) { o.push({ k: 'box', p: [cx + k * 2.08, 10.4, 0], s: [2.16, 1.8, 1.4], moss: 0.5 }); if (J(i + k, z) > -0.25) o.push({ k: 'box', p: [cx + k * 2.42, 11.3 + 0.55 + J(i, k) * 0.2, 0], s: [1.45, 1.1 + J(i, k) * 0.4, 1.3], moss: 0.9 }); }
    }
    if (attic) arch(o, cx, 11.3, 0, 1.0, 0.55, 1.25, 7);
  }
  return { name, x, z, yaw, stones: o };
}

/** Watchtower tied to the castle by a run of low arches. */
function watchtower(): Structure {
  const o: StoneDef[] = [];
  squareTower(o, 6.6, 0, 4.6, 1.35, 9);
  const span = 3.7;
  for (let i = 0; i < 3; i++) {
    const x = -7 + i * span;
    for (let c = 0; c < 4; c++) o.push({ k: c ? 'box' : 'plinth', p: [x, 0.6 + c * 1.2, 0], s: [c ? 1.2 : 1.5, 1.2, c ? 1.6 : 1.9], moss: 0.5 });
    if (i < 2) { arch(o, x + span / 2, 4.8, 0, 1.2, 0.5, 1.5, 7); }
    o.push({ k: 'box', p: [x, 5.65, 0], s: [0.75, 1.7, 1.5] });
  }
  for (let i = 0; i < 2; i++) for (const k of [-1, 1]) o.push({ k: 'cornice', p: [-7 + (i + 0.5) * span + (k * span) / 4, 6.8, 0], s: [span / 2 - 0.02, 0.6, 2.0], moss: 1 });
  return { name: 'Watchtower', x: 18.5, z: -17, yaw: -0.12, stones: o };
}

function colonnade(name: string, x: number, z: number, yaw: number, hs: number[], gap = 4.3): Structure {
  const o: StoneDef[] = [], tops: number[] = [];
  hs.forEach((h, i) => { tops[i] = pillar(o, (i - (hs.length - 1) / 2) * gap, 0, Math.abs(h), h > 0); });
  const top = Math.max(...tops);
  // level the capitals so one entablature can bridge them
  hs.forEach((h, i) => { if (h > 0 && top - tops[i] > 0.01) { const c = o.filter((s) => s.k === 'capital' && Math.abs(s.p[0] - (i - (hs.length - 1) / 2) * gap) < 0.1)[0], d = top - tops[i]; c.s[1] += d; c.p[1] += d / 2; tops[i] = top; } });
  hs.forEach((h, i) => {
    if (i && h > 0 && hs[i - 1] === h) {
      const cx = (i - hs.length / 2) * gap;
      o.push({ k: 'box', p: [cx, tops[i] + 0.42, 0], s: [gap - 0.03, 0.84, 1.6], moss: 0.8 });
      if (J(i, x) > -0.2) o.push({ k: 'cornice', p: [cx + J(i, z) * 0.6, tops[i] + 1.14, 0], s: [gap * 0.86, 0.6, 2.4], moss: 1.1 });
    }
  });
  return { name, x, z, yaw, stones: o };
}

const TOTAL = 650;

/** Toppled slabs, drums and boulders in the grass. Fills the count up to exactly TOTAL. */
function fallen(standing: number): Structure {
  const o: StoneDef[] = [], at = (x: number, z: number, y: number) => [x, heightAt(x, z) + y, z] as [number, number, number], H = Math.PI / 2;
  const drum = (x: number, z: number, ry: number, d = 1.3, k: Kind = 'shaft') => o.push({ k, p: at(x, z, d * 0.47), s: [d, k === 'stump' ? 1.9 : 1.25, d], rz: H, ry, moss: 0.4 });
  for (const [x, z, r] of [[-13.6, 17.4, 0.5], [-12.1, 18.1, 0.6], [15.2, 16.4, 1.2], [13.4, 17.2, 1.4], [-20.2, 14.8, 2.1]]) drum(x, z, r);
  drum(-10.4, 18.6, 0.9, 1.3, 'stump');
  o.push({ k: 'capital', p: at(-8.4, 16.9, 0.7), s: [1.9, 1.05, 1.9], ry: 0.4, rz: 1.15, moss: 0.8 }, { k: 'capital', p: at(12.0, 15.0, 0.45), s: [1.9, 1.0, 1.9], ry: 1.1, moss: 0.8 });
  // angular slabs beside the path and the skirt of rubble at the castle's foot
  for (const [x, z, w, ry, rz] of [[6.4, 24.5, 1.9, 0.4, 0.2], [8.6, 21.8, 1.5, 1.2, -0.25], [5.2, 17.2, 1.7, 2.0, 0.15], [-5.8, 20.6, 1.6, 0.9, 0.3], [-7.4, 25.6, 2.0, 2.6, -0.2], [10.8, 27.0, 1.6, 0.2, 0.3]]) o.push({ k: 'rock', p: at(x, z, w * 0.2), s: [w * 1.5, w * 0.8, w], ry, rz, moss: 0.35 });
  for (let i = 0; standing + o.length < TOTAL; i++) {
    const skirt = i < 46, a = i * 2.39996, r = skirt ? 0 : 27 + (J(i, 2) + 0.5) * 14;
    const x = skirt ? (((i * 0.5698) % 1) - 0.5) * 30 : Math.sin(a) * r, z = skirt ? 1.5 + ((i * 0.7549) % 1) * 12 - Math.abs(x) * 0.2 : Math.cos(a) * r, w = skirt ? 0.55 + (J(i, 8) + 0.5) * 1.15 : 0.8 + (J(i, 8) + 0.5) * 2.4;
    if (Math.abs(x) < 1.9 || (Math.abs(x) < 4.5 && z > 12) || (skirt && (Math.hypot(x + 9.6, z + 2) < 3 || Math.hypot(x - 9.6, z + 2) < 3))) continue;
    if (i % 3) o.push({ k: 'rock', p: at(x, z, w * 0.22), s: [w * (1.2 + J(i, 1) * 0.5), w * (0.8 + J(i, 3) * 0.6), w], ry: a * 3, rz: J(i, 4) * 0.7, moss: 0.4 });
    else o.push({ k: 'box', p: at(x, z, 0.3), s: [w * 1.15, 0.62, w * 0.85], ry: a, rz: J(i, 5) * 0.5, moss: 0.4 });
  }
  return { name: 'Fallen Stones', x: 0, z: 0, yaw: 0, stones: o, loose: true };
}

export function buildRuins(): Structure[] {
  const s = [
    castle(), watchtower(),
    arcade('West Arcade', -17.4, 25.6, 0.5, 2, [], true),
    arcade('East Arcade', 17.8, 25, -0.52, 2, [1], true),
    arcade('Broken Aqueduct', -22, 5, 0.62, 2, [], false, true),
    arcade('East Gate', 22, 8, -0.6, 1, [], true),
    colonnade('North Colonnade', -9, -31, 0.2, [4, 4, -2]),
    colonnade('Lone Columns', 9, -33, -0.3, [-3, -4]),
  ];
  return [...s, fallen(s.reduce((n, q) => n + q.stones.length, 0))];
}
