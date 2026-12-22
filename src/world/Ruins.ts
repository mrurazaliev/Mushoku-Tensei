import { BRIDGE, heightAt, noise2, onIsland, roadAt } from './Terrain';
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
  /** rests on earth even though it sits above the structure's own zero */
  g?: boolean;
  /** hangs in the air until struck */
  float?: boolean;
}
export interface Structure { name: string; x: number; y?: number; z: number; yaw: number; stones: StoneDef[]; loose?: boolean }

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

/** Course of blocks filling the shoulders of an arch, from its outer curve to `half`. */
function spandrel(o: StoneDef[], cx: number, y: number, z: number, R: number, half: number, top: number, depth: number, sides = [-1, 1]) {
  const n = Math.max(1, Math.round((top - y) / 1.15)), H = (top - y) / n;
  for (let c = 0; c < n; c++) {
    const ym = y + H * (c + 0.5), low = y + H * c, inner = low - y < R ? Math.sqrt(R * R - (low - y) ** 2) : 0, w = half - inner;
    if (w < 0.35) continue;
    const m = Math.ceil(w / 2.3), L = w / m;
    for (const s of sides) for (let i = 0; i < m; i++) o.push({ k: 'box', p: [cx + s * (inner + L * (i + 0.5)), ym, z], s: [L, H, depth * (1 + J(c, i) * 0.03)], moss: 0.4 + (c === n - 1 ? 0.4 : 0) });
  }
}

/** Grand Archway: the ceremonial mouth of the sunken citadel. */
function grandArch(): Structure {
  const o: StoneDef[] = [], spring = 7.7, R = 3.9, th = 1.1, px = 6.35;
  for (const s of [-1, 1]) {
    for (let c = 0; c < 6; c++) {
      const y = 1.2 * (c + 0.5), k: Kind = c ? 'box' : 'plinth', b = c ? 1 + J(c, s) * 0.03 : 1.1, g = J(c, s + 4) * 0.5;
      if (c % 2) o.push({ k, p: [s * px, y, -1.1 + g / 2], s: [4.2 * b, 1.2, 2.2 + g], moss: 0.4 }, { k, p: [s * px, y, 1.1 + g / 2], s: [4.2 * b, 1.2, 2.2 - g], moss: 0.4 });
      else o.push({ k, p: [s * px - 1.05 + g / 2, y, 0], s: [2.1 + g, 1.2, 4.4 * b], moss: 0.5 }, { k, p: [s * px + 1.05 + g / 2, y, 0], s: [2.1 - g, 1.2, 4.4 * b], moss: 0.5 });
    }
    o.push({ k: 'cornice', p: [s * px, 7.45, 0], s: [4.9, 0.5, 5.1], moss: 0.8 });
    for (const q of [-1.35, 1.35]) pillar(o, s * px + q, 3.35, 5, true, 1.2, 0.943);
    o.push({ k: 'cornice', p: [s * px, 7.55, 3.35], s: [4.7, 0.6, 1.9], moss: 1 });
  }
  arch(o, 0, spring, 0, R, th, 3.7, 13);
  const top = spring + R + th + 0.05;
  spandrel(o, 0, spring, 0, R + th, 8.45, top, 3.5);
  for (let i = 0; i < 7; i++) o.push({ k: 'cornice', p: [(i - 3) * 2.45, top + 0.35, 0], s: [2.44, 0.7, 4.7], moss: 1 });
  // attic, its right shoulder torn away
  for (let i = 0; i < 7; i++) for (let c = 0; c < (i === 6 ? 0 : i === 5 ? 1 : 2); c++) o.push({ k: 'box', p: [(i - 3) * 2.3 - 0.3 + (c ? 0.4 : 0), top + 0.7 + 0.6 + c * 1.2, 0], s: [2.28, 1.2, 3.1 + J(i, c) * 0.2], moss: 0.5 + c * 0.4, win: !c && i % 2 ? 1 : 0 });
  for (let i = 0; i < 5; i++) if (i !== 3) o.push({ k: 'box', p: [(i - 3) * 2.2 + 0.2, top + 3.1 + 0.4, 0], s: [1.5, 0.8 + J(i, 9) * 0.5, 2.4], moss: 1 });
  return { name: 'Grand Archway', x: 0, z: 32, yaw: 0, stones: o };
}

/** Three-arched road bridge standing on the canyon floor; the deck is flush with both roads. */
function bridge(): Structure {
  const o: StoneDef[] = [], top = BRIDGE.top - BRIDGE.floor + 0.04, S = 7, deck = 0.55, R = 2.75, th = 0.8, spring = top - deck - th - R, n = Math.round(spring / 1.1), H = spring / n;
  for (const x of [-S / 2, S / 2]) {
    for (let c = 0; c < n; c++) for (const z of [-1.3, 1.3]) o.push({ k: c ? 'box' : 'plinth', p: [x, H * (c + 0.5), z], s: [c ? 1.55 : 2, H, 2.58], moss: 0.7 });
    for (const z of [-1, 1]) for (let c = 0; c < 5; c++) o.push({ k: 'box', p: [x, H * (c + 0.5), z * 3.05], s: [1.05 - c * 0.08, H, 0.95], moss: 0.8 }); // cutwaters
  }
  for (const s of [-1, 1]) for (let c = 0; c < 6; c++) for (const z of [-1.3, 1.3]) { const h = (top - deck) / 11; o.push({ k: 'box', p: [s * (S * 1.5 + 0.35), top - deck - h * (c + 0.5), z], s: [2.2, h, 2.58], moss: 0.8, g: true }); }
  for (let i = -1; i <= 1; i++) for (const z of [-1.3, 1.3]) { arch(o, i * S, spring, z, R, th, 2.5, 9); spandrel(o, i * S, spring, z, R + th, S / 2 - (i ? 0 : 0), top - deck, 2.4, i < 0 ? [1] : i > 0 ? [-1] : [-1, 1]); }
  for (const s of [-1, 1]) for (const z of [-1.3, 1.3]) spandrel(o, s * S, spring, z, R + th, S / 2 - 0.75, top - deck, 2.4, [s]);
  for (let i = 0; i < 13; i++) o.push({ k: 'box', p: [(i - 6) * 1.8, top - deck / 2, 0], s: [1.8, deck, 5.5], moss: 0.25 });
  for (let i = 0; i < 12; i++) for (const z of [-1, 1]) if (!(z > 0 && (i === 4 || i === 5)) && !(z < 0 && i === 9)) o.push({ k: i % 4 === 0 ? 'plinth' : 'box', p: [(i - 5.5) * 1.85, top + (i % 4 === 0 ? 0.75 : 0.42), z * 2.5], s: [i % 4 === 0 ? 0.95 : 1.84, i % 4 === 0 ? 1.5 : 0.84, i % 4 === 0 ? 0.85 : 0.5], moss: 0.8 });
  return { name: 'Canyon Bridge', x: BRIDGE.x, y: BRIDGE.floor, z: BRIDGE.z, yaw: 0, stones: o };
}

/** Tall aqueduct striding across the canyon on legs of every length, broken over the drop. */
function aqueduct(): Structure {
  const o: StoneDef[] = [], x0 = 56, z0 = -40, yaw = 0.1, y0 = -9, top = 15.4 - y0, S = 7, R = 2.6, th = 0.75, spring = top - th - R;
  const gone = (i: number) => i === 0 || i === 3;
  for (let i = -3; i <= 4; i++) {
    const lx = (i - 0.5) * S, wx = x0 + Math.cos(yaw) * lx, wz = z0 - Math.sin(yaw) * lx, foot = Math.max(0, heightAt(wx, wz) - 0.35 - y0), stub = i === 4, len = (stub ? spring * 0.8 : spring) - foot, n = Math.max(1, Math.round(len / 1.3)), H = len / n;
    if (len > 0.4) for (let c = 0; c < n; c++) o.push({ k: c ? 'box' : 'plinth', p: [lx, foot + H * (c + 0.5), 0], s: [(c ? 1.9 : 2.3) - c * 0.02, H, (c ? 2.7 : 3.1) - c * 0.03], moss: 0.5 + (c < 2 ? 0.3 : 0), g: !c });
    if (!stub) o.push({ k: 'cornice', p: [lx, spring + 0.02, 0], s: [2.3, 0.4, 3], moss: 0.8, g: n < 2 });
  }
  for (let i = -3; i < 4; i++) {
    const cx = i * S;
    if (gone(i)) continue;
    arch(o, cx, spring + 0.22, 0, R, th, 2.3, 9);
    spandrel(o, cx, spring + 0.22, 0, R + th, S / 2, top + 0.25, 2.2);
    for (const k of [-1, 1]) o.push({ k: 'cornice', p: [cx + (k * S) / 4, top + 0.55, 0], s: [S / 2 - 0.02 > 2.6 ? 2.58 : S / 2, 0.6, 3.1], moss: 1.1 });
    // water channel walls and a few arches of the vanished upper tier
    for (const k of [-1, 1]) if (J(i * 3 + k, 5) > -0.25) o.push({ k: 'box', p: [cx + (k * S) / 4, top + 1.4, 0], s: [2.5, 1.1, 1.9], moss: 0.8 });
  }
  return { name: 'Broken Aqueduct', x: x0, y: y0, z: z0, yaw, stones: o };
}

/** Rune-cut standing stones around a dais; crystals hang over it with nothing holding them. */
function sanctuary(): Structure {
  const o: StoneDef[] = [], TAU = Math.PI * 2;
  [[6.6, 0.55], [5.1, 0.5], [3.7, 0.5]].reduce((y, [d, h]) => (o.push({ k: 'drum', p: [0, y + h / 2, 0], s: [d, h, d], moss: 0.5 }), y + h), 0);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU + 0.35, h = 5 + J(i, 3) * 2.4, r = 9.3;
    if (i === 4) { o.push({ k: 'monolith', p: [Math.sin(a) * r, 0.55, Math.cos(a) * r], s: [1.8, 5, 1.1], ry: a, rz: 1.5, moss: 0.9, g: true }); continue; }
    o.push({ k: 'monolith', p: [Math.sin(a) * r, h / 2, Math.cos(a) * r], s: [1.9, h, 1.15], ry: a, moss: 0.5 });
  }
  // crystals: one heart, a crown of shards, sentinels high above
  const C = ['#8ff0ff', '#a9b8ff', '#c7a4ff'];
  o.push({ k: 'crystal', p: [0, 6.4, 0], s: [2.5, 6, 2.5], tint: C[0], float: true });
  for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU; o.push({ k: 'crystal', p: [Math.sin(a) * 3.3, 5 + J(i, 8) * 2.6, Math.cos(a) * 3.3], s: [0.75, 2 + J(i, 2), 0.75], ry: a, rz: 0.2, tint: C[i % 3], float: true }); }
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + 0.5, r = 8.5 + J(i, 6) * 5; o.push({ k: 'crystal', p: [Math.sin(a) * r, 11.5 + J(i, 5) * 6, Math.cos(a) * r], s: [1.7 + J(i, 1), 4.6 + J(i, 4) * 2, 1.7 + J(i, 1)], ry: a * 2, rz: J(i, 7) * 0.5, tint: C[(i + 1) % 3], float: true }); }
  for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU + 1.1; o.push({ k: 'rock', p: [Math.sin(a) * 6.4, 8.5 + J(i, 11) * 5, Math.cos(a) * 6.4], s: [1.5 + J(i, 12), 1 + J(i, 13) * 0.5, 1.4], ry: a, moss: 0.9, float: true }); }
  // grounded clusters pushing through the paving
  for (const [x, z] of [[11.6, 2.2], [-10.8, -6.2], [-3.2, 11.8]]) for (let i = 0; i < 4; i++) { const h = 1.1 + (J(i, x) + 0.5) * 1.7; o.push({ k: 'crystal', p: [x + J(i, 21) * 1.9, h * 0.32, z + J(i, 22) * 1.9], s: [0.62, h, 0.62], ry: i, rz: J(i, 23) * 0.9, tint: C[i % 3], g: true }); }
  for (const a of [2.2, 3.4, 5.1]) pillar(o, Math.sin(a) * 12.6, Math.cos(a) * 12.6, a > 5 ? 3 : 5, a < 5, 1.2, 0.95);
  return { name: 'Runic Sanctuary', x: -47, z: -50, yaw: 0, stones: o };
}

/** Log-framed lookout: braced legs, plank deck, shingled roof. */
function lookout(o: StoneDef[], x: number, z: number, h: number, y = 0) {
  const w = 1.75, at = (k: Kind, p: [number, number, number], s: [number, number, number], e: Partial<StoneDef> = {}) => o.push({ k, p: [x + p[0], y + p[1], z + p[2]], s, moss: 0.3, ...e });
  for (const i of [-1, 1]) for (const j of [-1, 1]) for (const c of [0, 1]) at('log', [i * w, (h / 2) * (c + 0.5), j * w], [0.46, h / 2, 0.46], { g: !c });
  const L = Math.hypot(w * 2, h / 2) * 0.96, a = Math.atan2(w * 2, h / 2);
  for (const c of [0, 1]) for (const s of [-1, 1]) { at('log', [0, (h / 2) * (c + 0.5), s * (w + 0.12)], [0.24, L, 0.24], { rz: s * (c ? -a : a) }); at('log', [s * (w + 0.12), (h / 2) * (c + 0.5), 0], [0.24, L, 0.24], { rz: s * (c ? a : -a), ry: Math.PI / 2 }); }
  for (const i of [-1, 1]) at('plank', [i * w, h + 0.17, 0], [0.4, 0.34, 4.9]);
  for (let i = 0; i < 4; i++) at('plank', [0, h + 0.45, (i - 1.5) * 1.22], [4.9, 0.22, 1.2]);
  const f = h + 0.56;
  for (const i of [-1, 1]) for (const j of [-1, 1]) at('log', [i * 2.1, f + 1.3, j * 2.1], [0.3, 2.6, 0.3]);
  for (const s of [-1, 1]) { for (const q of [-1, 1]) at('plank', [q * 0.98, f + 0.85, s * 2.15], [1.95, 0.3, 0.16]); at('plank', [s * 2.15, f + 0.85, 0], [0.16, 0.3, 3.9]); at('plank', [s * 2.1, f + 2.7, 0], [0.26, 0.22, 4.6]); }
  at('roof', [0, f + 2.81 + 1.25, 0], [6.1, 2.5, 6.1]);
}

/** Palisaded camp in the oakwood. */
function outpost(): Structure {
  const o: StoneDef[] = [];
  lookout(o, 10.5, -8, 7.4); lookout(o, -9.5, 7.5, 8.2);
  roundTower(o, -8.5, -8.5, 4.4, 1.35, 6);
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2, gate = Math.abs(((a - 1.98 + Math.PI * 3) % (Math.PI * 2)) - Math.PI); // the road comes in from the north-east
    if (gate < 0.42 || J(i, 31) < -0.3 || (i > 26 && i < 33) || (i > 49 && i < 55)) continue;
    const r = 14.2 + J(i, 30) * 0.5, h = 3.1 + J(i, 32) * 0.9; o.push({ k: 'stake', p: [Math.sin(a) * r, h / 2 - 0.1, Math.cos(a) * r], s: [0.62, h, 0.62], ry: i, rz: J(i, 33) * 0.16, moss: 0.4, g: true });
  }
  // gate: two great posts and a lintel
  for (const d of [-0.36, 0.36]) { const a = 1.98 + d; o.push({ k: 'log', p: [Math.sin(a) * 14, 2.6, Math.cos(a) * 14], s: [0.8, 5.2, 0.8], moss: 0.4 }); }
  const t: [number, number, number, number][] = [[-1.5, 6.8, 4.2, 0.3], [4.8, 5.8, 3.8, 1.1], [-5.6, -0.6, 4, 2.0]];
  for (const [x, z, w, ry] of t) o.push({ k: 'roof', p: [x, w * 0.33, z], s: [w, w * 0.66, w], ry, tint: '#d8c3a0', g: true });
  for (const [x, z, s, ry] of [[7.2, 3, 1, 0.3], [8.2, 3.7, 0.9, 1], [7.7, 3.3, 0.8, 0.7], [-3.8, -5.2, 1.1, 0.2], [2, -8.8, 1, 0.9], [3.2, -9.2, 0.9, 0.1]] as const) o.push({ k: 'plank', p: [x, s / 2 + (x === 7.7 ? 0.95 : 0), z], s: [s, s, s], ry });
  for (const [x, z] of [[6, 2.2], [-2.7, -5.8], [-3.2, -4.2], [1, -9.3], [8.8, 1.9]]) o.push({ k: 'log', p: [x, 0.55, z], s: [0.85, 1.1, 0.85], tint: '#d9a878' });
  return { name: 'Forest Outpost', x: -62, z: 14, yaw: 0, stones: o };
}
function lone(name: string, x: number, z: number, h: number): Structure { const o: StoneDef[] = []; lookout(o, 0, 0, h); return { name, x, z, yaw: 0.5, stones: o }; }

/** Round shrine at the end of the eastern road. */
function shrine(): Structure {
  const o: StoneDef[] = [];
  roundTower(o, 4, -2.5, 3.8, 1.35, 7, true);
  for (const [x, z, n] of [[-3.6, -3.4, 5], [-4.6, 1.2, -3], [-2.2, 4.6, 5], [2.6, 5, -2]]) pillar(o, x, z, Math.abs(n), n > 0, 1.3, 0.95);
  return { name: 'Pilgrim Shrine', x: 86, z: -14, yaw: 0.2, stones: o };
}

/** Toppled slabs, drums and boulders in the grass, each lying on its own patch of ground. */
function fallen(): Structure {
  const o: StoneDef[] = [], at = (x: number, z: number, y: number) => [x, heightAt(x, z) + y, z] as [number, number, number], H = Math.PI / 2;
  const drum = (x: number, z: number, ry: number, d = 1.3, k: Kind = 'shaft') => o.push({ k, p: at(x, z, d * 0.47), s: [d, k === 'stump' ? 1.9 : 1.25, d], rz: H, ry, moss: 0.4 });
  for (const [x, z, r] of [[-13.6, 17.4, 0.5], [-12.1, 18.1, 0.6], [15.2, 20.4, 1.2], [13.4, 21.2, 1.4], [-20.2, 14.8, 2.1], [78, -9, 0.4], [80, -8.6, 0.9]]) drum(x, z, r);
  drum(-10.4, 21.6, 0.9, 1.3, 'stump');
  o.push({ k: 'capital', p: at(-8.4, 23.9, 0.7), s: [1.9, 1.05, 1.9], ry: 0.4, rz: 1.15, moss: 0.8 }, { k: 'capital', p: at(12.0, 23.0, 0.45), s: [1.9, 1.0, 1.9], ry: 1.1, moss: 0.8 });
  for (const [x, z, w, ry, rz] of [[6.4, 24.5, 1.9, 0.4, 0.2], [5.2, 16.2, 1.7, 2.0, 0.15], [-5.8, 22.6, 1.6, 0.9, 0.3], [-7.4, 26.6, 2.0, 2.6, -0.2]]) o.push({ k: 'rock', p: at(x, z, w * 0.2), s: [w * 1.5, w * 0.8, w], ry, rz, moss: 0.35 });
  // what fell from the aqueduct lies in the canyon
  for (let i = 0; i < 14; i++) { const x = 55 + J(i, 41) * 8, z = -33 - (i % 7) * 2.1 + J(i, 42) * 3, w = 1.2 + (J(i, 43) + 0.5) * 1.3; o.push({ k: i % 3 ? 'box' : 'rock', p: at(x, z, w * 0.25), s: [w * 1.3, w * 0.75, w], ry: i, rz: J(i, 44) * 0.8, moss: 0.7 }); }
  for (let i = 0, made = 0; made < 74 && i < 400; i++) {
    const skirt = i < 34, a = i * 2.39996, r = skirt ? 0 : 29 + (J(i, 2) + 0.5) * 66;
    const x = skirt ? (((i * 0.5698) % 1) - 0.5) * 30 : Math.sin(a) * r, z = skirt ? 1.5 + ((i * 0.7549) % 1) * 12 - Math.abs(x) * 0.2 : Math.cos(a) * r, w = skirt ? 0.55 + (J(i, 8) + 0.5) * 1.15 : 0.8 + (J(i, 8) + 0.5) * 2.4;
    if (!onIsland(x, z, 5) || roadAt(x, z) < 2.6 + w * 0.6 || (skirt && (Math.hypot(x + 9.6, z + 2) < 3 || Math.hypot(x - 9.6, z + 2) < 3)) || (Math.abs(x) < 12 && z > 26 && z < 62) || Math.hypot(x + 62, z - 14) < 17 || Math.hypot(x + 47, z + 50) < 15) continue;
    made++;
    if (i % 3) o.push({ k: 'rock', p: at(x, z, w * 0.22), s: [w * (1.2 + J(i, 1) * 0.5), w * (0.8 + J(i, 3) * 0.6), w], ry: a * 3, rz: J(i, 4) * 0.7, moss: 0.4 });
    else o.push({ k: 'box', p: at(x, z, 0.3), s: [w * 1.15, 0.62, w * 0.85], ry: a, rz: J(i, 5) * 0.5, moss: 0.4 });
  }
  return { name: 'Fallen Stones', x: 0, y: 0, z: 0, yaw: 0, stones: o, loose: true };
}

export function buildRuins(): Structure[] {
  const s = [
    castle(), grandArch(), watchtower(),
    arcade('West Arcade', -17.4, 25.6, 0.5, 2, [], true),
    arcade('East Arcade', 17.8, 25, -0.52, 2, [1], true),
    arcade('West Gate', -22, 5, 0.62, 2, [], false, true),
    arcade('East Gate', 22, 8, -0.6, 1, [], true),
    colonnade('North Colonnade', -9, -31, 0.2, [4, 4, -2]),
    colonnade('Lone Columns', 9, -33, -0.3, [-3, -4]),
    bridge(), aqueduct(), shrine(), sanctuary(), outpost(),
    lone('Ridge Lookout', -66, -20, 7), lone('South Lookout', -36, 52, 7.6),
  ];
  for (const q of s) q.y ??= heightAt(q.x, q.z);
  return [...s, fallen()];
}
