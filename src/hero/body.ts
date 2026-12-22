import * as THREE from 'three';
import { Sculptor, hex, mixc, sstep, v3, type Bind, type V3 } from './sculpt';

/** Bone order used by the skin weights below. */
export const enum B { hips, chest, head, armL, armR, foreL, foreR, handL, handR, fing, legL, legR, shinL, shinR, footL, footR }

export const C = {
  coat: '#34669f', coatDk: '#234a7a', lining: '#1c3557', trim: '#e4e6e8', shirt: '#f3efe6', shirtSh: '#c9c5c0', pants: '#3b3234', pantsDk: '#262022',
  boot: '#5a3b29', bootDk: '#38251b', leather: '#7a4b2e', leatherDk: '#54321f', glove: '#4a3427', skin: '#ffdcc2', skinSh: '#eeb394', hairRoot: '#8f6630', hair: '#cfa04e', hairTip: '#ecca7c', shine: '#fff0bd',
  scarf: '#b3282f', scarfLt: '#c93a3c', scarfDk: '#6d161f', brass: '#d9b266', bronze: '#a8763a', bronzeLt: '#e6bd6e', wood: '#553624', woodLt: '#7d5335',
};
const TAU = Math.PI * 2;
const H = v3(0, 1.585, 0.005); // skull centre
export const HEAD_Y = 1.43;

/** Skull with cheeks, a tapered jaw, a small chin and nose. `d` is a unit direction. */
export function skull(d: V3, k = 1): V3 {
  const low = sstep(0.12, -0.95, d.y), front = Math.max(0, d.z);
  let x = d.x * 0.143, y = d.y * 0.154, z = d.z * 0.147;
  x *= 1 - 0.46 * Math.pow(low, 1.35); z *= d.z > 0 ? 1 - 0.16 * low : 1 - 0.42 * low;
  y -= front * low * 0.018; z += front * low * 0.016;
  z += 0.013 * Math.exp(-((d.x / 0.085) ** 2 + ((d.y + 0.2) / 0.11) ** 2)) * front;
  return v3(H.x + x * k, H.y + y * k, H.z + z * k);
}
const dir = (az: number, el: number) => v3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
/** ellipse at height y; a = 0 faces forward and grows toward the hero's left */
const ell = (a: number, rx: number, rz: number, y: number, z = 0) => v3(Math.sin(a) * rx, y, Math.cos(a) * rz + z);
const lerp = THREE.MathUtils.lerp;
const spine = (p: V3): Bind => [B.hips, B.chest, sstep(0.93, 1.07, p.y)];


function band(s: Sculptor, y: number, rx: number, rz: number, tube: [number, number], col: string, bind: Bind | ((p: V3) => Bind), tilt = 0, z = 0) {
  const pts = Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * TAU, p = ell(a, rx, rz, y, z); p.y += Math.sin(a) * tilt; return p; });
  s.loft({ path: pts, radii: pts.map(() => tube), closed: true, sub: 2, seg: 8, up: v3(0, 1, 0), paint: col, bind });
}

const Y_ = [0.8, 0.88, 0.965, 1.06, 1.18, 1.28, 1.35, 1.4], RX = [0.12, 0.148, 0.13, 0.148, 0.178, 0.184, 0.13, 0.055], RZ = [0.095, 0.11, 0.098, 0.111, 0.124, 0.112, 0.086, 0.052];
const bodyAt = (y: number) => { let i = 0; while (i < Y_.length - 2 && y > Y_[i + 1]) i++; const t = (y - Y_[i]) / (Y_[i + 1] - Y_[i]); return [lerp(RX[i], RX[i + 1], t), lerp(RZ[i], RZ[i + 1], t)]; };

function torso(s: Sculptor) {
  // white shirt with dark toggles
  s.loft({ path: Y_.map((y) => v3(0, y, y > 1.3 ? -0.008 : 0.004)), radii: Y_.map((_, i) => [RX[i], RZ[i]]), seg: 28, paint: (_t, a, p) => mixc(C.shirtSh, C.shirt, 0.4 + p.z * 5 - 0.25 * Math.exp(-(((a - Math.PI / 2) / 0.05) ** 2))), bind: spine });
  for (let i = 0; i < 5; i++) { const y = 1.285 - i * 0.068, z = bodyAt(y)[1] + 0.008; s.loft({ path: [v3(-0.03, y, z - 0.003), v3(0, y + 0.004, z + 0.005), v3(0.03, y, z - 0.003)], radii: [[0.004, 0.004], [0.0085, 0.007], [0.004, 0.004]], seg: 8, paint: C.leatherDk, bind: spine(v3(0, y, 0)) }); }
  // fitted coat body, open over the shirt, silver piping down both edges
  s.sheet(52, 12, (u, v) => { const y = lerp(1.37, 0.93, v), [x, z] = bodyAt(y), g = 0.42 + 0.1 * Math.sin(v * 3), a = lerp(g, TAU - g, u), f = 0.004 * Math.sin(a * 9 + v * 5) * v; return ell(a, x + 0.018 + f, z + 0.02 + f, y); },
    (u, v) => mixc(C.coat, C.coatDk, 0.15 + 0.35 * v + 0.25 * Math.sin(u * 60 + v * 6) * v), spine, false, (u) => (0.02 - Math.min(u, 1 - u)) / 0.02);
  // two belts: one level with a brass buckle, one slung low to the pouch
  band(s, 0.95, 0.158, 0.128, [0.021, 0.012], C.leather, [B.hips, B.chest, 0.15]); band(s, 0.905, 0.182, 0.15, [0.017, 0.011], C.leatherDk, [B.hips, 0, 0], -0.032);
  s.loft({ path: [v3(-0.034, 0.976, 0.142), v3(0.034, 0.976, 0.142), v3(0.034, 0.924, 0.144), v3(-0.034, 0.924, 0.144)], radii: [[0.007, 0.007], [0.007, 0.007], [0.007, 0.007], [0.007, 0.007]], closed: true, seg: 6, paint: C.brass, bind: [B.hips, 0, 0] });
  // satchel pouch on the right hip, with a flap and clasp
  const sq = (_t: number, q: number) => 1 / Math.pow(Math.abs(Math.cos(q)) ** 6 + Math.abs(Math.sin(q)) ** 6, 1 / 6);
  for (const [a, w, h, d] of [[-1.75, 0.078, 0.125, 0.036], [0.95, 0.036, 0.06, 0.024]]) {
    const o = ell(a, 0.212, 0.182, 0.905), n = ell(a, 1, 1, 0).normalize(), P = (y: number, k = 0) => v3(o.x + n.x * k, o.y + y, o.z + n.z * k), h0: Bind = [B.hips, 0, 0];
    s.loft({ path: [P(0.012), P(0), P(-h * 0.5), P(-h * 0.92), P(-h)], radii: [[w * 0.86, d * 0.6], [w, d], [w * 1.02, d * 1.1], [w * 0.98, d], [w * 0.8, d * 0.6]], up: n, seg: 24, shape: sq, paint: C.leather, bind: h0 });
    s.loft({ path: [P(0.02, d * 0.2), P(0.008, d * 0.3), P(-h * 0.36, d * 0.34), P(-h * 0.5, d * 0.3)], radii: [[w * 0.9, d * 0.8], [w * 1.07, d * 1.1], [w * 1.08, d * 1.12], [w * 0.8, d * 0.9]], up: n, seg: 24, shape: sq, paint: (t) => mixc(C.leatherDk, C.leather, 0.35 - t * 0.35), bind: h0 });
    s.loft({ path: [P(-h * 0.36, d * 1.38), P(-h * 0.62, d * 1.38)], radii: [[0.011, 0.006], [0.008, 0.005]], up: n, seg: 8, paint: C.brass, bind: h0 });
  }
  // baldric over the left shoulder, brooch where it crosses the coat
  const st = Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * TAU, y = 1.125 + 0.19 * Math.sin(a + 0.15), [x, z] = bodyAt(y); return ell(a, x + 0.03, z + 0.034, y); });
  s.loft({ path: st, radii: st.map(() => [0.017, 0.007] as [number, number]), closed: true, sub: 3, seg: 8, up: (p) => v3(p.x, 0, p.z).normalize(), paint: C.leather, bind: spine });
  s.loft({ path: [v3(0.105, 1.262, 0.118), v3(0.112, 1.262, 0.146)], radii: [[0.028, 0.028], [0.017, 0.017]], up: v3(0, 1, 0), seg: 7, paint: C.brass, bind: [B.chest, 0, 0] });
}

function skirts(s: Sculptor) {
  const legs = (k: number) => (p: V3, _u: number, v: number): Bind => [B.hips, p.x > 0 ? B.legL : B.legR, k * v * sstep(0.0, 0.11, Math.abs(p.x))];
  // shirt hem falling in two points below the belt
  s.sheet(56, 7, (u, v) => { const a = u * TAU, r = 0.007 * v * Math.sin(a * 9), pt = 0.05 * Math.abs(Math.sin(a)) ** 0.7; return ell(a, lerp(0.142, 0.176, v ** 0.8) + r, lerp(0.112, 0.15, v ** 0.8) + r, lerp(0.95, 0.735 + pt, v)); },
    (_u, v) => mixc(C.shirt, C.shirtSh, v * 0.6), legs(0.45), true);
  // hip yoke of the coat; the long tails below it are cloth
  s.sheet(52, 6, (u, v) => { const g = 0.5 + 0.12 * v, a = lerp(g, TAU - g, u); return ell(a, lerp(0.16, 0.206, v ** 0.8), lerp(0.13, 0.18, v ** 0.8), lerp(0.955, 0.79, v)); },
    (_u, v) => mixc(C.coat, C.coatDk, 0.3 + v * 0.35), legs(0.35), false, (u) => (0.02 - Math.min(u, 1 - u)) / 0.02);
}

function mantle(s: Sculptor) {
  // short shoulder cape, open at the front, silver-piped
  s.sheet(64, 10, (u, v) => { const g = 0.55 + 0.12 * v, a = lerp(g, TAU - g, u), k = Math.sin(v * Math.PI * 0.5), f = 0.006 * v * Math.sin(a * 8); return ell(a, lerp(0.085, 0.262, k) + f, lerp(0.08, 0.196, k) + f, 1.425 - 0.215 * v ** 1.75 - 0.02 * v * Math.cos(a * 2), -0.01); },
    (u, v) => mixc(C.coat, C.coatDk, 0.45 - v * 0.4 + 0.2 * Math.sin(u * 50) * v), (p) => [B.chest, p.x > 0 ? B.armL : B.armR, 0.42 * sstep(0.12, 0.26, Math.abs(p.x))], false, (u, v) => Math.max((0.016 - Math.min(u, 1 - u)) / 0.016, (v - 0.915) / 0.085));
  // thick scarf: three overlapping folded wraps
  for (const [y, r, tb, tilt, c, ph] of [[1.405, 0.112, 0.044, 0.016, C.scarf, 0], [1.45, 0.1, 0.039, -0.018, C.scarfLt, 1.4], [1.487, 0.085, 0.03, 0.012, C.scarf, 2.6]] as const) {
    const p = Array.from({ length: 18 }, (_, i) => { const a = (i / 18) * TAU, q = ell(a, r, r, y, 0.006); q.y += Math.sin(a + ph) * tilt - 0.028 * Math.max(0, Math.cos(a)); return q; });
    s.loft({ path: p, radii: p.map((_, i) => [tb * (0.95 + 0.2 * Math.sin(i * 2.1 + ph)), tb * (0.8 + 0.2 * Math.cos(i * 1.7))] as [number, number]), closed: true, sub: 3, seg: 18, up: v3(0, 1, 0), shape: (t, a) => 1 + 0.1 * Math.sin(a * 3 + ph + t * 7), paint: (t, a) => mixc(c, C.scarfDk, 0.7 * sstep(0.25, -0.9, Math.sin(a)) + 0.35 * sstep(0.6, 1, Math.sin(a * 3 + ph + t * 7 + 2))), bind: [B.chest, B.head, 0.25] });
  }
  s.loft({ path: [v3(0.09, 1.47, -0.09), v3(0.075, 1.44, -0.125), v3(0.05, 1.4, -0.13)], radii: [[0.02, 0.018], [0.04, 0.032], [0.024, 0.02]], seg: 12, paint: C.scarf, bind: [B.chest, 0, 0] });
}

function arms(s: Sculptor) {
  for (const sd of [1, -1]) {
    const x = sd * 0.2, arm = sd > 0 ? B.armL : B.armR, fore = sd > 0 ? B.foreL : B.foreR, hand = sd > 0 ? B.handL : B.handR;
    const bind = (p: V3): Bind => (p.y > 1.22 ? [arm, B.chest, 0.3 * sstep(1.27, 1.37, p.y)] : [arm, fore, sstep(1.115, 0.985, p.y)]);
    // continuous sleeve with gathered folds at the elbow
    s.loft({ path: [1.365, 1.32, 1.22, 1.12, 1.05, 0.98, 0.9, 0.845].map((y) => v3(x, y, 0)), radii: [[0.03, 0.034], [0.064, 0.068], [0.064, 0.066], [0.055, 0.058], [0.051, 0.056], [0.056, 0.06], [0.064, 0.066], [0.066, 0.068]], sub: 4, seg: 18,
      shape: (t, a) => 1 + 0.045 * Math.exp(-(((t - 0.56) / 0.16) ** 2)) * Math.sin(t * 95 + a) + 0.02 * Math.sin(a * 4 + t * 9), paint: (t, a) => mixc(C.coat, C.coatDk, 0.3 + 0.45 * Math.sin(a * 2 + t * 20) * Math.exp(-(((t - 0.56) / 0.2) ** 2))), bind });
    // deep turned-back cuff
    s.sheet(28, 5, (u, v) => { const r = 0.074 + 0.016 * v + 0.003 * Math.sin(u * TAU * 5); return v3(x, 0, 0).add(ell(u * TAU, r, r * 1.05, lerp(0.915, 0.806, v))); }, (_u, v) => mixc(C.shirt, C.shirtSh, v * 0.8), [fore, 0, 0], true);
    s.loft({ path: [v3(x, 0.9, 0), v3(x, 0.835, 0), v3(x, 0.775, 0)], radii: [[0.04, 0.036], [0.034, 0.03], [0.028, 0.024]], seg: 12, paint: C.glove, bind: (p) => [fore, hand, sstep(0.82, 0.775, p.y)] });
    if (sd > 0) gripHand(s, x, sd, hand); else openHand(s, x, sd, hand, B.fing);
  }
}
const glove = (cut: number) => (t: number) => (t < cut ? hex(C.glove) : mixc(C.skin, C.skinSh, (t - cut) * 0.5));

/** Closed fist. The rod it holds runs along z through (x, .73, 0). */
function gripHand(s: Sculptor, x: number, sd: number, b: number) {
  s.loft({ path: [v3(x, 0.79, 0), v3(x + sd * 0.016, 0.768, 0), v3(x + sd * 0.029, 0.742, 0), v3(x + sd * 0.03, 0.716, 0)], radii: [[0.026, 0.021], [0.036, 0.021], [0.043, 0.017], [0.038, 0.012]], up: v3(sd, 0, 0), seg: 16, paint: C.glove, bind: [b, 0, 0] });
  for (let i = 0; i < 4; i++) {
    const z = 0.0315 - i * 0.021, r = 0.0285, len = [3.5, 3.75, 3.65, 3.3][i];
    s.loft({ path: Array.from({ length: 7 }, (_, k) => { const q = -0.35 + (len * k) / 6; return v3(x + sd * Math.cos(q) * r, 0.73 - Math.sin(q) * r * 1.08, z); }), radii: [0.0112, 0.0128, 0.0112, 0.0122, 0.0106, 0.0104, 0.005].map((q) => [q, q] as [number, number]), up: v3(0, 0, 1), seg: 10, sub: 2, paint: glove(0.42), bind: [b, 0, 0] });
  }
  s.loft({ path: [v3(x + sd * 0.004, 0.775, 0.022), v3(x - sd * 0.016, 0.768, 0.043), v3(x - sd * 0.031, 0.748, 0.047), v3(x - sd * 0.034, 0.722, 0.04)], radii: [[0.015, 0.014], [0.0145, 0.014], [0.0125, 0.012], [0.006, 0.006]], up: v3(0, 0.3, 1), seg: 10, paint: glove(0.5), bind: [b, 0, 0] });
}
function openHand(s: Sculptor, x: number, sd: number, b: number, f: number) {
  s.loft({ path: [v3(x, 0.79, 0), v3(x, 0.768, 0), v3(x, 0.738, 0.002), v3(x, 0.71, 0.002)], radii: [[0.026, 0.021], [0.036, 0.02], [0.042, 0.016], [0.039, 0.011]], up: v3(sd, 0, 0), seg: 16, paint: C.glove, bind: [b, 0, 0] });
  for (let i = 0; i < 4; i++) {
    const z = 0.031 - i * 0.0205, L = [0.068, 0.078, 0.073, 0.056][i], sp = (1.5 - i) * 0.006;
    s.loft({ path: [v3(x, 0.722, z), v3(x + sd * 0.002, 0.722 - L * 0.36, z + sp * 0.4), v3(x - sd * 0.006, 0.722 - L * 0.7, z + sp * 0.8), v3(x - sd * 0.02, 0.722 - L, z + sp)], radii: [[0.0115, 0.0115], [0.0122, 0.0118], [0.0105, 0.0102], [0.005, 0.005]], up: v3(0, 0, 1), seg: 10, paint: glove(0.45), bind: (_p, t) => [b, f, sstep(0.05, 0.4, t)] });
  }
  s.loft({ path: [v3(x, 0.77, 0.024), v3(x - sd * 0.01, 0.75, 0.05), v3(x - sd * 0.016, 0.722, 0.06)], radii: [[0.015, 0.014], [0.0135, 0.013], [0.006, 0.006]], up: v3(sd, 0, 0), seg: 10, paint: glove(0.5), bind: [b, f, 0.3] });
}

function legs(s: Sculptor) {
  for (const sd of [1, -1]) {
    const x = sd * 0.092, leg = sd > 0 ? B.legL : B.legR, shin = sd > 0 ? B.shinL : B.shinR, foot = sd > 0 ? B.footL : B.footR;
    s.loft({ path: [0.93, 0.86, 0.74, 0.6, 0.48, 0.4, 0.34].map((y, i) => v3(x * (i ? 1 : 0.8), y, i === 4 ? 0.008 : 0)), radii: [[0.05, 0.07], [0.088, 0.1], [0.086, 0.093], [0.071, 0.078], [0.063, 0.07], [0.066, 0.071], [0.066, 0.07]], sub: 4, seg: 18,
      shape: (t, a) => 1 + 0.03 * Math.sin(t * 60 + a * 2) * sstep(0.45, 0.95, t), paint: (t) => mixc(C.pants, C.pantsDk, 0.2 + t * 0.6), bind: (p) => (p.y > 0.76 ? [leg, B.hips, sstep(0.78, 0.9, p.y)] : [leg, shin, sstep(0.54, 0.39, p.y)]) });
    // tall boot: calf, narrow ankle, instep, rounded toe
    s.loft({ path: [v3(x, 0.4, -0.002), v3(x, 0.33, -0.008), v3(x, 0.23, -0.008), v3(x, 0.135, 0), v3(x, 0.07, 0.006), v3(x, 0.045, 0.006)], radii: [[0.074, 0.08], [0.076, 0.084], [0.066, 0.072], [0.05, 0.056], [0.049, 0.062], [0.042, 0.055]], sub: 4, seg: 18, shape: (t, a) => 1 + 0.03 * Math.sin(t * 40 + a) * sstep(0.45, 0.7, t), paint: (t) => mixc(C.boot, C.bootDk, 0.25 * t + 0.2 * sstep(0.5, 0.75, t)), bind: (p) => [shin, foot, sstep(0.15, 0.08, p.y)] });
    s.loft({ path: [v3(x, 0.05, -0.064), v3(x, 0.054, -0.035), v3(x, 0.062, 0.03), v3(x + sd * 0.004, 0.05, 0.095), v3(x + sd * 0.006, 0.043, 0.145), v3(x + sd * 0.004, 0.034, 0.18)], radii: [[0.018, 0.026], [0.046, 0.046], [0.05, 0.05], [0.054, 0.038], [0.047, 0.029], [0.016, 0.012]], up: v3(0, 1, 0), sub: 4, seg: 18, paint: (t) => mixc(C.boot, C.bootDk, t > 0.72 ? 0.65 : 0.15), bind: [foot, 0, 0] });
    s.loft({ path: [v3(x, 0.014, -0.07), v3(x, 0.014, -0.03), v3(x, 0.013, 0.04), v3(x + sd * 0.004, 0.013, 0.1), v3(x + sd * 0.006, 0.015, 0.155), v3(x + sd * 0.004, 0.018, 0.192)], radii: [[0.024, 0.012], [0.052, 0.014], [0.05, 0.013], [0.059, 0.013], [0.05, 0.013], [0.014, 0.009]], up: v3(0, 1, 0), seg: 16, paint: C.bootDk, bind: [foot, 0, 0] });
    s.sheet(26, 5, (u, v) => { const r = 0.079 + 0.022 * v; return v3(x, 0, -0.004).add(ell(u * TAU, r, r * 1.07, lerp(0.412, 0.33, v) - 0.012 * Math.cos(u * TAU))); }, (_u, v) => mixc(C.leather, C.leatherDk, v), [shin, 0, 0], true);
    for (const y of [0.245, 0.165]) { const pts = Array.from({ length: 10 }, (_, i) => v3(x, 0, -0.005).add(ell((i / 10) * TAU, y > 0.2 ? 0.071 : 0.057, y > 0.2 ? 0.079 : 0.065, y))); s.loft({ path: pts, radii: pts.map(() => [0.011, 0.006] as [number, number]), closed: true, sub: 2, seg: 8, up: (p) => v3(p.x - x, 0, p.z).normalize(), paint: C.bootDk, bind: [shin, 0, 0] }); }
  }
}

function head(s: Sculptor) {
  const h: Bind = [B.head, 0, 0];
  s.loft({ path: [v3(0, 1.35, -0.012), v3(0, 1.42, -0.01), v3(0, 1.49, -0.004), v3(0, 1.54, 0)], radii: [[0.055, 0.05], [0.043, 0.042], [0.044, 0.044], [0.05, 0.05]], paint: C.skinSh, bind: (p) => [B.chest, B.head, sstep(1.38, 1.46, p.y)] });
  s.sheet(40, 26, (u, v) => skull(dir(u * TAU, lerp(1.5707, -1.5707, v))), (_u, v, p) => mixc(C.skin, C.skinSh, 0.8 * sstep(1.475, 1.43, p.y) + (v < 0.02 ? 1 : 0)), h, true);
  for (const sd of [1, -1]) s.loft({ path: [v3(sd * 0.128, 1.602, -0.004), v3(sd * 0.146, 1.585, -0.012), v3(sd * 0.141, 1.553, -0.006), v3(sd * 0.126, 1.538, 0.002)], radii: [[0.012, 0.007], [0.021, 0.01], [0.014, 0.008], [0.006, 0.004]], up: v3(sd, 0, 0.3), seg: 10, paint: (t, a) => mixc(C.skin, C.skinSh, 0.5 + 0.5 * Math.sin(a) * (1 - t)), bind: h });
  hair(s, h);
}

/** Overlapping swept locks. Each follows the skull, lifts away, then tapers to a soft point. */
function hair(s: Sculptor, h: Bind) {
  // under-layer hugging the skull so no scalp shows between locks
  s.sheet(40, 22, (u, v) => { const a = u * TAU, e = lerp(1.5707, -0.85, v), f = Math.cos(a), open = sstep(0.05, 0.42, f) * sstep(0.62, 0.42, e) + (f > -0.1 ? sstep(-0.02, -0.4, e) : 0); return skull(dir(a, e), lerp(1.075, 0.9, Math.min(1, open))); }, (_u, v) => mixc(C.hair, C.hairRoot, 0.35 + v * 0.7), h, true);
  const lock = (az: number, e0: number, e1: number, w: number, o: { lift?: number; flick?: number; sweep?: number; tone?: number } = {}) => {
    const { lift = 0.03, flick = 0.02, sweep = 0, tone = 0 } = o, P: V3[] = [], EL: number[] = [];
    for (let i = 0; i <= 5; i++) {
      const q = i / 5, e = lerp(e0, e1, q), hang = Math.min(0, e + 0.22), el = Math.max(e, -0.22), a = az + sweep * q * q, p = skull(dir(a, el), 1.03 + (lift * Math.sin(q * Math.PI * 0.62) + flick * q ** 3) / 0.147);
      p.y += hang * 0.142; P.push(p); EL.push(e);
    }
    s.loft({ path: P, radii: [[w * 0.42, w * 0.2], [w * 0.86, w * 0.42], [w, w * 0.46], [w * 0.86, w * 0.38], [w * 0.5, w * 0.24], [0.001, 0.001]], sub: 3, seg: 10, up: (p) => p.clone().sub(H).setY((p.y - H.y) * 0.8).normalize(),
      paint: (t, a) => { const e = lerp(EL[0], EL[5], t), out = Math.max(0, Math.sin(a)); const c = mixc(C.hairRoot, C.hair, sstep(-0.1, 0.35, t) * (0.55 + 0.45 * out)).lerp(hex(C.hairTip), sstep(0.45, 1, t) * 0.75 + tone * 0.2); return c.lerp(hex(C.shine), 0.8 * out * Math.exp(-(((e - 0.62) / 0.1) ** 2))); }, bind: h });
  };
  const J = (i: number) => Math.sin(i * 12.9898) * 0.5; // stable jitter
  for (let i = 0; i < 12; i++) lock(Math.PI + (i - 5.5) * 0.31, 0.15 + J(i) * 0.1, -0.8 - J(i + 3) * 0.28, 0.034, { lift: 0.008, flick: 0.004 + J(i + 7) * 0.022, sweep: (i - 5.5) * 0.035, tone: J(i) });
  for (let i = 0; i < 13; i++) lock(Math.PI + (i - 6) * 0.33, 0.8 + J(i + 20) * 0.1, -0.42 - J(i + 13) * 0.35, 0.042, { lift: 0.02, flick: 0.012 + J(i) * 0.03, sweep: (i - 6) * 0.05 + J(i + 9) * 0.2, tone: J(i + 4) });
  for (let i = 0; i < 13; i++) lock(Math.PI + (i - 6) * 0.42 + 0.1, 1.38, 0.02 + J(i + 31) * 0.4, 0.045, { lift: 0.032, flick: 0.008 + J(i + 2) * 0.026, sweep: J(i + 17) * 0.5, tone: J(i + 8) });
  for (const sd of [1, -1]) { // locks framing the face
    lock(sd * 1.28, 0.75, -0.78, 0.027, { lift: 0.026, flick: 0.012, sweep: -sd * 0.12 }); lock(sd * 1.52, 0.7, -0.66, 0.031, { lift: 0.018, flick: 0.012 }); lock(sd * 1.02, 0.95, -0.5, 0.028, { lift: 0.034, flick: 0.018, sweep: sd * 0.14 });
  }
  // side-parted fringe
  ([[-0.86, -0.12, -0.05], [-0.62, 0.02, -0.08], [-0.4, -0.02, -0.14], [-0.2, 0.1, -0.12], [0.0, -0.1, -0.16], [0.2, 0.08, 0.1], [0.42, 0.0, 0.14], [0.64, 0.05, 0.1], [0.86, -0.1, 0.06]] as const).forEach(([a, e, sw], i) => lock(a * 0.92, 1.22, e + 0.06, 0.032 + (i % 2) * 0.004, { lift: 0.034, flick: 0.012, sweep: sw * 1.6, tone: J(i) }));
  s.loft({ path: [v3(0.005, 1.735, -0.02), v3(0.015, 1.785, -0.012), v3(0.045, 1.812, 0.012), v3(0.082, 1.8, 0.03)], radii: [[0.008, 0.008], [0.009, 0.006], [0.007, 0.005], [0.001, 0.001]], seg: 8, paint: C.hairTip, bind: h });
}

export function sculptBody() {
  const s = new Sculptor();
  torso(s); skirts(s); mantle(s); arms(s); legs(s); head(s);
  return s.build(true);
}

/** Curved decal carrying the painted face, in head-bone space. */
export function faceDecal() {
  const s = 24, g = new THREE.PlaneGeometry(1, 1, s, s), p = g.attributes.position as THREE.BufferAttribute, uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { const q = skull(dir((uv.getX(i) - 0.5) * 2.2, lerp(-0.85, 0.5, uv.getY(i))), 1.008); p.setXYZ(i, q.x, q.y - HEAD_Y, q.z); uv.setXY(i, q.x / 0.28 + 0.5, (q.y - H.y + 0.02) / 0.28 + 0.5); }
  return g;
}

export function sculptStaff() {
  const s = new Sculptor(), z: Bind = [0, 0, 0], grain = (t: number, a: number) => mixc(C.wood, C.woodLt, 0.5 + 0.5 * Math.sin(a * 3 + t * 30));
  s.loft({ path: [v3(0, -0.86, 0), v3(0.003, -0.4, 0), v3(0, 0, 0), v3(-0.003, 0.3, 0), v3(0, 0.55, 0)], radii: [[0.0125, 0.0125], [0.015, 0.015], [0.0165, 0.0165], [0.0165, 0.0165], [0.019, 0.019]], sub: 5, seg: 10, paint: grain, bind: z });
  const ring = (y: number, r: number, t: number, c: string) => { const p = Array.from({ length: 10 }, (_, i) => ell((i / 10) * TAU, r, r, y)); s.loft({ path: p, radii: p.map(() => [t, t] as [number, number]), closed: true, sub: 2, seg: 8, up: v3(0, 1, 0), paint: c, bind: z }); };
  const metal = (t: number, a: number) => mixc(C.bronze, C.bronzeLt, 0.5 + 0.5 * Math.sin(a * 2 + t * 5));
  // turned bronze socket, then a jagged star of blades round the ember
  s.loft({ path: [v3(0, 0.5, 0), v3(0, 0.55, 0), v3(0, 0.6, 0), v3(0, 0.655, 0)], radii: [[0.02, 0.02], [0.027, 0.027], [0.021, 0.021], [0.034, 0.03]], sub: 4, seg: 12, paint: metal, bind: z });
  ring(0.5, 0.021, 0.008, C.bronzeLt); ring(0.6, 0.024, 0.008, C.bronzeLt); ring(0.2, 0.018, 0.006, C.bronze); ring(-0.62, 0.016, 0.007, C.bronze);
  const Q = 0.735, blade = (a: number, r0: number, r1: number, w: number, bend = 0) => {
    const P = [0, 0.35, 0.7, 1].map((t) => { const rr = lerp(r0, r1, t), q = a + bend * t * t; return v3(Math.sin(q) * rr, Q + Math.cos(q) * rr, 0); });
    s.loft({ path: P, radii: [[w, 0.017], [w * 0.8, 0.015], [w * 0.45, 0.01], [0.001, 0.001]], sub: 4, seg: 8, up: v3(0, 0, 1), paint: metal, bind: z });
  };
  const hoop = Array.from({ length: 14 }, (_, i) => { const q = (i / 14) * TAU; return v3(Math.sin(q) * 0.071, Q + Math.cos(q) * 0.082, 0); });
  s.loft({ path: hoop, radii: hoop.map(() => [0.014, 0.017] as [number, number]), closed: true, sub: 3, seg: 8, up: v3(0, 0, 1), paint: metal, bind: z });
  blade(0.1, 0.07, 0.3, 0.036, 0.1); blade(-0.62, 0.07, 0.15, 0.022, -0.2);
  for (const [a, l] of [[0.95, 0.155], [1.57, 0.17], [2.25, 0.145], [-1.35, 0.175], [-2.1, 0.145]]) blade(a, 0.066, l, 0.022);
  s.loft({ path: [v3(0, -0.8, 0), v3(0, -0.86, 0), v3(0, -0.93, 0), v3(0, -1.02, 0)], radii: [[0.014, 0.014], [0.021, 0.021], [0.017, 0.017], [0.001, 0.001]], seg: 10, paint: metal, bind: z });
  return s.build(false);
}

/** Conjured blade for the iaido spell: obsidian body, blood-red edge. */
export function sculptKatana() {
  const s = new Sculptor(), z: Bind = [0, 0, 0], red = new THREE.Color(5, 0.12, 0.16), hot = new THREE.Color(7, 1.6, 1.4), ob = new THREE.Color(0.012, 0.008, 0.016);
  const P = Array.from({ length: 8 }, (_, i) => { const t = i / 7; return v3(0, 0.12 + t * 1.12, -0.13 * t * t); });
  s.loft({ path: P, radii: P.map((_, i) => (i === 7 ? [0.0005, 0.0005] : [0.0055, 0.024 - i * 0.0014]) as [number, number]), sub: 4, seg: 12, paint: (_t, a) => (Math.sin(a) > 0.72 ? hot : Math.sin(a) > 0.3 ? red : ob), bind: z });
  s.loft({ path: [v3(0, 0.1, 0), v3(0, 0.12, 0)], radii: [[0.045, 0.05], [0.045, 0.05]], seg: 18, paint: () => new THREE.Color(0.7, 0.03, 0.04), bind: z });
  s.loft({ path: [v3(0, -0.18, 0), v3(0, -0.04, 0), v3(0, 0.1, 0)], radii: [[0.014, 0.017], [0.0135, 0.0165], [0.0145, 0.0175]], sub: 6, seg: 10, paint: (t, a) => (Math.sin(t * 60 + a * 2) > 0.3 ? red.clone().multiplyScalar(0.09) : ob), bind: z });
  return s.build(false);
}
