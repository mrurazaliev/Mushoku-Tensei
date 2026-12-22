import * as THREE from 'three';
import { Sculptor, hex, mixc, sstep, v3, type Bind, type V3 } from '../hero/sculpt';
import { noise2 } from '../world/Terrain';

/** Shared bone order. Beasts reuse the arm bones as forelegs, 11 as tail and 12 as jaw. */
export const enum B { Hips, Chest, Head, ArmL, ForeL, ArmR, ForeR, LegL, ShinL, LegR, ShinR, X1, X2 }
export const PARENT = [-1, B.Hips, B.Chest, B.Chest, B.ArmL, B.Chest, B.ArmR, B.Hips, B.LegL, B.Hips, B.LegR, B.Chest, B.Chest];
export type Kind = 'ogre' | 'demon' | 'golem' | 'fenrir';
export interface Build { geo: THREE.BufferGeometry; rest: V3[]; parent: number[] }

type R2 = [number, number];
type P = string | ((t: number, a: number, p: V3) => THREE.Color);
const TAU = Math.PI * 2;
/** colours above 1 are read by the shader as light */
const lit = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
const P3 = (a: [number, number, number][]) => a.map(([x, y, z]) => v3(x, y, z));
const wob = (p: V3, f: number, s: number) => (noise2(p.x * f + s + p.y * f * 0.7, p.z * f + p.y * f + s * 2) - 0.5) * 2;

class Clay extends Sculptor {
  /** seen from metres away and twenty at a time, so the mesh stays leaner than the hero's */
  loft(o: Parameters<Sculptor['loft']>[0]) { const { seg = 14, sub = 3 } = o; return super.loft({ ...o, seg: seg > 8 ? Math.round(seg * 0.78) : seg, sub: Math.max(1, Math.round(sub * 0.62)) }); }
  tube(path: [number, number, number][], radii: (number | R2)[], paint: P, bind: Bind | number | ((p: V3, t: number) => Bind), o: { seg?: number; sub?: number; up?: V3; shape?: (t: number, a: number) => number } = {}) {
    return this.loft({ path: P3(path), radii: radii.map((r) => (typeof r === 'number' ? [r, r] : r) as R2), paint, bind: typeof bind === 'number' ? [bind, 0, 0] : bind, seg: 16, sub: 4, ...o });
  }
  /** ellipsoid, optionally tilted by `up` */
  ball(c: V3, r: [number, number, number], paint: P, bind: Bind | number, shape?: (t: number, a: number) => number, axis = v3(0, 1, 0)) {
    const K = [-0.985, -0.8, -0.4, 0, 0.4, 0.8, 0.985], up = Math.abs(axis.y) > 0.9 ? v3(0, 0, 1) : v3(0, 1, 0);
    return this.loft({ path: K.map((k) => c.clone().addScaledVector(axis, k * r[1])), radii: K.map((k) => { const q = Math.sqrt(1 - k * k); return [r[0] * q, r[2] * q] as R2; }), paint, bind: typeof bind === 'number' ? [bind, 0, 0] : bind, seg: 14, sub: 3, up, shape });
  }
  horn(pts: [number, number, number][], r: number, dark: string, light: string, bone: number, rings = 26) {
    const n = pts.length - 1;
    return this.tube(pts, pts.map((_, i) => Math.max(0.004, r * Math.pow(1 - i / n, 0.75))), (t) => mixc(dark, light, sstep(0.15, 0.95, t)), bone, { seg: rings ? 12 : 8, sub: rings ? 7 : 3, shape: (t) => 1 + 0.10 * Math.max(0, Math.sin(t * rings * 3)) * (1 - t) });
  }
  band(c: V3, rx: number, rz: number, h: number, th: number, paint: P, bone: number, tilt = 0) {
    const pts = Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * TAU; return v3(c.x + Math.sin(a) * rx, c.y + Math.sin(a) * tilt, c.z + Math.cos(a) * rz); });
    return this.loft({ path: pts, radii: pts.map(() => [h, th] as R2), closed: true, sub: 2, seg: 8, up: (p) => v3(p.x - c.x, 0, p.z - c.z).normalize(), paint, bind: [bone, 0, 0] });
  }
}

/** paints `h` over a colour already mixed */
const over = (c: THREE.Color, h: string, t: number) => c.lerp(hex(h), Math.min(1, Math.max(0, t)));
const mirror = (f: (s: 1 | -1) => void) => { f(1); f(-1); };

function ogre(): Build {
  const s = new Clay(), SK = '#7186a3', SD = '#45546f', BL = '#b3a596', LE = '#5b3a26', LD = '#38241a', IR = '#4e5058', IL = '#9a9ca3', BO = '#d8c7a0', BD = '#6b5136';
  const skin = (t: number, a: number, p: V3) => mixc(SK, SD, 0.35 + 0.5 * wob(p, 2.6, 3) + 0.35 * sstep(0.1, -0.8, Math.sin(a)) - t * 0.1);
  // barrel torso: gut, chest, hunched shoulders
  s.tube([[0, 1.08, -0.02], [0, 1.32, 0.1], [0, 1.62, 0.16], [0, 1.98, 0.1], [0, 2.36, 0.02], [0, 2.66, 0.04], [0, 2.84, 0.16]], [[0.46, 0.4], [0.66, 0.6], [0.74, 0.68], [0.76, 0.6], [0.86, 0.56], [0.62, 0.44], [0.3, 0.28]],
    (t, a, p) => { const f = Math.sin(a); return over(mixc(SK, SD, 0.35 + 0.4 * wob(p, 2.4, 1)), BL, sstep(0.45, 0.9, f) * sstep(0.02, 0.2, t) * sstep(0.95, 0.6, t) * 0.8); },
    (p) => (p.y < 1.75 ? [B.Hips, B.Chest, sstep(1.25, 1.75, p.y)] : [B.Chest, B.Head, 0.4 * sstep(2.6, 2.85, p.y)]), { seg: 30, sub: 5, shape: (t, a) => 1 + 0.07 * sstep(0.45, 0.62, t) * sstep(0.9, 0.7, t) * Math.max(0, Math.sin(a)) * Math.abs(Math.cos(a)) * 3 - 0.05 * Math.exp(-((Math.cos(a) / 0.12) ** 2)) * sstep(0.45, 0.6, t) });
  s.ball(v3(0, 2.62, -0.28), [0.52, 0.36, 0.34], skin, B.Chest); // hump
  // head: low brow, heavy jaw
  s.ball(v3(0, 2.98, 0.42), [0.27, 0.31, 0.3], skin, B.Head, (t, a) => 1 + 0.08 * sstep(0.55, 0.68, t) * Math.max(0, Math.sin(a)));
  s.ball(v3(0, 2.80, 0.52), [0.27, 0.17, 0.27], (t, _a, p) => mixc(SK, SD, 0.3 + 0.3 * t + 0.3 * wob(p, 5, 3)), B.Head);
  s.tube([[-0.27, 3.15, 0.5], [-0.13, 3.085, 0.69], [0, 3.015, 0.745], [0.13, 3.085, 0.69], [0.27, 3.15, 0.5]], [0.06, 0.085, 0.075, 0.085, 0.06], SD, B.Head, { seg: 10 });
  s.tube([[-0.21, 2.755, 0.66], [-0.1, 2.80, 0.775], [0, 2.81, 0.80], [0.1, 2.80, 0.775], [0.21, 2.755, 0.66]], [0.012, 0.026, 0.028, 0.026, 0.012], '#2a1c22', B.Head, { seg: 8 });
  s.ball(v3(0, 2.92, 0.74), [0.085, 0.07, 0.08], skin, B.Head);
  mirror((q) => {
    s.tube([[q * 0.05, 2.965, 0.735], [q * 0.115, 2.995, 0.715], [q * 0.18, 3.035, 0.65]], [0.008, 0.026, 0.006], () => lit(3.6, 1.7, 0.2), B.Head, { seg: 8 });
    s.horn([[q * 0.15, 2.73, 0.73], [q * 0.205, 2.85, 0.83], [q * 0.2, 3.03, 0.86]], 0.058, BD, '#f1e6c8', B.Head, 0);
    s.horn([[q * 0.2, 3.14, 0.38], [q * 0.44, 3.24, 0.34], [q * 0.64, 3.42, 0.42], [q * 0.66, 3.68, 0.58], [q * 0.55, 3.86, 0.72]], 0.12, BD, BO, B.Head);
    s.tube([[q * 0.25, 2.98, 0.38], [q * 0.42, 3.02, 0.32], [q * 0.56, 3.06, 0.24]], [0.05, [0.075, 0.03], 0.006], SK, B.Head, { seg: 10 });
    // arms like tree trunks
    const arm = q > 0 ? B.ArmL : B.ArmR, fore = q > 0 ? B.ForeL : B.ForeR;
    s.tube([[q * 0.62, 2.6, 0], [q * 0.86, 2.48, 0], [q * 0.98, 2.2, 0], [q * 1.03, 1.9, 0.02], [q * 1.05, 1.72, 0.03], [q * 1.07, 1.5, 0.05], [q * 1.08, 1.24, 0.07], [q * 1.08, 1.04, 0.08]], [0.3, 0.34, 0.285, 0.26, 0.225, 0.27, 0.235, 0.16], skin,
      (p) => (p.y > 2.1 ? [arm, B.Chest, 0.5 * sstep(2.4, 2.62, p.y)] : [arm, fore, sstep(1.9, 1.62, p.y)]), { seg: 20, sub: 5, shape: (t, a) => 1 + 0.05 * Math.sin(a * 2 + t * 6) });
    s.ball(v3(q * 1.08, 0.92, 0.1), [0.18, 0.2, 0.2], skin, fore);
    for (let i = 0; i < 4; i++) s.tube([[q * (1.08 + 0.13), 0.98, 0.24 - i * 0.1], [q * 1.24, 0.84, 0.25 - i * 0.1], [q * 1.12, 0.74, 0.24 - i * 0.1], [q * 1.0, 0.8, 0.23 - i * 0.1]], [0.055, 0.062, 0.058, 0.045], skin, fore, { seg: 9, sub: 3 });
    // iron-bound bracer
    s.tube([[q * 1.07, 1.62, 0.04], [q * 1.075, 1.42, 0.055], [q * 1.08, 1.17, 0.075]], [0.25, 0.292, 0.225], (_t, a, p) => mixc(LE, LD, 0.4 + 0.5 * wob(p, 6, 4) + 0.2 * Math.sin(a * 8)), fore, { seg: 20 });
    for (const y of [1.56, 1.22]) s.band(v3(q * 1.075, y, 0.06), y > 1.4 ? 0.29 : 0.25, y > 1.4 ? 0.29 : 0.25, 0.045, 0.025, IR, fore);
    // legs
    const leg = q > 0 ? B.LegL : B.LegR, shin = q > 0 ? B.ShinL : B.ShinR;
    s.tube([[q * 0.26, 1.36, 0], [q * 0.35, 1.18, 0.02], [q * 0.4, 0.92, 0.05], [q * 0.42, 0.68, 0.08], [q * 0.42, 0.46, 0.0], [q * 0.42, 0.24, -0.03], [q * 0.42, 0.1, -0.02]], [0.3, 0.36, 0.31, 0.225, 0.235, 0.165, 0.17], skin,
      (p) => (p.y > 0.95 ? [leg, B.Hips, 0.5 * sstep(1.05, 1.3, p.y)] : [leg, shin, sstep(0.85, 0.6, p.y)]), { seg: 20 });
    s.tube([[q * 0.42, 0.13, -0.2], [q * 0.42, 0.15, -0.02], [q * 0.44, 0.12, 0.2], [q * 0.45, 0.08, 0.36]], [[0.09, 0.08], [0.18, 0.15], [0.21, 0.115], [0.16, 0.06]], skin, shin, { up: v3(0, 1, 0) });
    for (let i = 0; i < 3; i++) s.horn([[q * 0.45 + (i - 1) * 0.11, 0.09, 0.36], [q * 0.45 + (i - 1) * 0.12, 0.08, 0.46], [q * 0.45 + (i - 1) * 0.12, 0.02, 0.53]], 0.05, BD, BO, shin, 0);
    s.tube([[q * 0.42, 0.62, 0.07], [q * 0.42, 0.44, 0.02], [q * 0.42, 0.26, 0]], [0.24, 0.262, 0.2], (_t, a, p) => mixc(LE, LD, 0.4 + 0.5 * wob(p, 6, 9) + 0.2 * Math.sin(a * 7)), shin, { seg: 18 });
    s.ball(v3(q * 0.43, 0.74, 0.2), [0.16, 0.17, 0.12], (_t, _a, p) => mixc(IR, IL, 0.4 + wob(p, 5, 2) * 0.4), leg);
  });
  // spiked iron pauldron on the club arm, fur on the other
  for (const [y, r, k] of [[2.62, 0.45, 0], [2.42, 0.42, 1], [2.24, 0.37, 2]]) s.ball(v3(-0.9 - k * 0.05, y, 0), [r, 0.17, r * 0.98], (t, _a, p) => mixc(IR, IL, 0.15 + 0.7 * sstep(0.5, 0.9, t) + wob(p, 5, 2) * 0.2), [B.ArmR, B.Chest, 0.35]);
  for (const [x, z] of [[-0.92, 0.18], [-1.12, -0.02], [-0.92, -0.22]]) s.horn([[x, 2.72, z], [x * 1.06, 2.9, z * 1.4], [x * 1.12, 3.08, z * 1.8]], 0.075, IR, '#d5d6da', B.ArmR, 0);
  for (let i = 0; i < 13; i++) { const a = 0.4 + (i / 12) * 5.4; s.horn([[0.66 + Math.sin(a) * 0.24, 2.72, Math.cos(a) * 0.32], [0.78 + Math.sin(a) * 0.42, 2.62, Math.cos(a) * 0.48], [0.84 + Math.sin(a) * 0.5, 2.36, Math.cos(a) * 0.54]], 0.13, '#3a2a20', '#8b6a4a', [B.ArmL, B.Chest][i % 2], 0); }
  // chest strap, belt, skull and hide kilt
  s.loft({ path: Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * TAU; return v3(Math.sin(a) * 0.875, 2.05 + Math.sin(a) * 0.42, 0.08 + Math.cos(a) * 0.70); }), radii: Array(14).fill([0.075, 0.03]) as R2[], closed: true, sub: 3, seg: 8, up: (p) => v3(p.x, 0, p.z).normalize(), paint: LE, bind: [B.Chest, 0, 0] });
  s.band(v3(0, 1.22, 0.08), 0.71, 0.67, 0.115, 0.05, LD, B.Hips); s.ball(v3(0, 1.23, 0.77), [0.17, 0.19, 0.1], BO, B.Hips);
  mirror((q) => s.ball(v3(q * 0.064, 1.255, 0.85), [0.042, 0.05, 0.03], '#1d1512', B.Hips));
  s.sheet(48, 7, (u, v) => { const a = u * TAU, k = 0.05 * v * Math.sin(a * 11) + 0.03 * v * Math.sin(a * 5 + 1); return v3(Math.sin(a) * (0.69 + 0.08 * v + k), 1.18 - v * (0.52 + 0.14 * Math.sin(a * 7) * v), 0.07 + Math.cos(a) * (0.64 + 0.08 * v + k)); }, (u, v) => mixc('#8b6a4a', '#3a2a20', v * 0.7 + 0.3 * Math.sin(u * 70)), (p, _u, v) => [B.Hips, p.x > 0 ? B.LegL : B.LegR, 0.55 * v * sstep(0, 0.2, Math.abs(p.x))], true);
  // the club: a torn root, bound and spiked, held forward of the fist
  s.tube([[-1.08, 0.88, -0.42], [-1.08, 0.88, 0.1], [-1.09, 0.93, 0.7], [-1.1, 1.0, 1.25], [-1.1, 1.05, 1.62], [-1.1, 1.08, 1.78]], [0.075, 0.075, 0.12, 0.24, 0.27, 0.1], (_t, a, p) => mixc('#6d4a2d', '#38251a', 0.45 + 0.5 * wob(p, 7, 5) + 0.2 * Math.sin(a * 6)), B.ForeR, { up: v3(0, 1, 0), seg: 18, sub: 5, shape: (t, a) => 1 + 0.09 * Math.sin(a * 4 + t * 7) });
  for (const [z, r, y] of [[0.95, 0.205, 0.955], [1.42, 0.285, 1.02]]) { const pts = Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * TAU; return v3(-1.1 + Math.sin(a) * r, y + Math.cos(a) * r, z); }); s.loft({ path: pts, radii: pts.map(() => [0.05, 0.025] as R2), closed: true, sub: 2, seg: 8, up: (p) => v3(p.x + 1.1, p.y - y, 0).normalize(), paint: IR, bind: [B.ForeR, 0, 0] }); }
  for (let i = 0; i < 9; i++) { const a = i * 2.4, z = 1.1 + (i / 9) * 0.55, c = Math.cos(a), n = Math.sin(a); s.horn([[-1.1 + c * 0.2, 1.01 + n * 0.2, z], [-1.1 + c * 0.34, 1.01 + n * 0.34, z], [-1.1 + c * 0.44, 1.01 + n * 0.44, z + 0.02]], 0.055, IR, '#e0e0e4', B.ForeR, 0); }
  return { geo: s.build(true), parent: PARENT, rest: P3([[0, 1.3, 0], [0, 1.75, 0.02], [0, 2.74, 0.2], [0.72, 2.56, 0], [1.04, 1.76, 0.02], [-0.72, 2.56, 0], [-1.04, 1.76, 0.02], [0.34, 1.22, 0], [0.42, 0.7, 0.06], [-0.34, 1.22, 0], [-0.42, 0.7, 0.06], [0, 2.4, -0.3], [0, 2.4, -0.3]]) };
}

function demon(): Build {
  const s = new Clay(), SK = '#b8232f', SD = '#5e0f22', PL = '#2a1526', PE = '#6a3a63', HO = '#1f141c', HL = '#8d6a6e', GL = '#7c1a3a';
  const skin = (t: number, a: number, p: V3) => mixc(SK, SD, 0.25 + 0.5 * wob(p, 4, 3) + 0.4 * sstep(0.1, -0.8, Math.sin(a)) + t * 0.05);
  s.tube([[0, 0.98, 0], [0, 1.12, 0.01], [0, 1.28, 0.03], [0, 1.48, 0.03], [0, 1.66, 0], [0, 1.76, 0.01], [0, 1.86, 0.05]], [[0.16, 0.12], [0.165, 0.125], [0.145, 0.115], [0.23, 0.16], [0.25, 0.145], [0.12, 0.09], [0.07, 0.075]], skin, (p) => (p.y < 1.35 ? [B.Hips, B.Chest, sstep(1.05, 1.35, p.y)] : [B.Chest, B.Head, 0.5 * sstep(1.72, 1.86, p.y)]),
    { seg: 26, sub: 5, shape: (t, a) => 1 + 0.05 * Math.max(0, Math.sin(a)) * Math.sin(t * 34) * sstep(0.5, 0.2, t) + 0.10 * sstep(0.42, 0.55, t) * sstep(0.8, 0.62, t) * Math.max(0, Math.sin(a)) * Math.abs(Math.cos(a)) * 2 });
  // black carapace over the breast, a violet core burning through
  mirror((q) => s.ball(v3(q * 0.115, 1.58, 0.115), [0.125, 0.12, 0.06], (t) => mixc(PL, PE, sstep(0.55, 0.95, t)), B.Chest));
  s.ball(v3(0, 1.49, 0.185), [0.035, 0.06, 0.022], () => lit(2.6, 0.5, 4.2), B.Chest);
  // head
  s.ball(v3(0, 1.99, 0.07), [0.115, 0.15, 0.13], skin, B.Head); s.tube([[0, 1.95, 0.12], [0, 1.88, 0.165], [0, 1.835, 0.165]], [[0.09, 0.07], [0.065, 0.05], [0.025, 0.02]], skin, B.Head, { seg: 12 });
  s.tube([[-0.1, 2.045, 0.15], [0, 2.005, 0.205], [0.1, 2.045, 0.15]], [0.014, 0.022, 0.014], PL, B.Head, { seg: 8 });
  s.tube([[-0.045, 1.905, 0.198], [0, 1.895, 0.212], [0.045, 1.905, 0.198]], [0.004, 0.009, 0.004], () => lit(2.2, 0.4, 0.5), B.Head, { seg: 6 });
  mirror((q) => {
    s.tube([[q * 0.022, 1.988, 0.198], [q * 0.05, 2.0, 0.188], [q * 0.085, 2.022, 0.16]], [0.006, 0.014, 0.004], () => lit(4.2, 0.7, 3.6), B.Head, { seg: 8 });
    s.horn([[q * 0.075, 2.09, 0.1], [q * 0.17, 2.18, 0.06], [q * 0.25, 2.32, -0.06], [q * 0.22, 2.48, -0.16], [q * 0.12, 2.6, -0.14]], 0.048, HO, HL, B.Head, 30);
    s.horn([[q * 0.1, 2.0, 0.06], [q * 0.19, 2.02, -0.03], [q * 0.27, 2.09, -0.14]], 0.032, SD, SK, B.Head, 0);
    const arm = q > 0 ? B.ArmL : B.ArmR, fore = q > 0 ? B.ForeL : B.ForeR;
    s.tube([[q * 0.2, 1.68, 0], [q * 0.3, 1.64, -0.005], [q * 0.335, 1.5, -0.01], [q * 0.35, 1.36, -0.01], [q * 0.36, 1.28, 0], [q * 0.37, 1.16, 0.015], [q * 0.375, 1.02, 0.02], [q * 0.375, 0.95, 0.02]], [0.08, 0.092, 0.072, 0.056, 0.053, 0.066, 0.046, 0.036], (t, a, p) => over(skin(t, a, p), PL, sstep(0.55, 0.9, t)), (p) => (p.y > 1.48 ? [arm, B.Chest, 0.4 * sstep(1.55, 1.7, p.y)] : [arm, fore, sstep(1.36, 1.22, p.y)]), { sub: 4 });
    s.ball(v3(q * 0.29, 1.69, 0), [0.115, 0.085, 0.115], (t) => mixc(PL, PE, sstep(0.55, 0.95, t)), [arm, B.Chest, 0.4]);
    s.horn([[q * 0.33, 1.73, -0.01], [q * 0.42, 1.8, -0.04], [q * 0.46, 1.9, -0.1]], 0.04, PL, PE, arm, 0); s.horn([[q * 0.385, 1.2, -0.03], [q * 0.42, 1.26, -0.12], [q * 0.43, 1.36, -0.18]], 0.03, PL, PE, fore, 0);
    // talons, lit at the tips
    s.ball(v3(q * 0.376, 0.9, 0.022), [0.036, 0.055, 0.05], PL, fore);
    for (let i = 0; i < 4; i++) { const z = 0.066 - i * 0.03, l = i === 3 ? 0.09 : 0.15; s.tube([[q * 0.38, 0.87, z], [q * 0.4, 0.8, z + 0.01], [q * 0.385, 0.87 - l, z + 0.03]], [0.016, 0.014, 0.002], (t) => (t > 0.72 ? lit(1.9, 0.35, 2.6) : hex(PL)), fore, { seg: 7, sub: 3 }); }
    // digitigrade legs
    const leg = q > 0 ? B.LegL : B.LegR, shin = q > 0 ? B.ShinL : B.ShinR;
    s.tube([[q * 0.09, 1.02, 0], [q * 0.12, 0.88, 0.03], [q * 0.135, 0.7, 0.1], [q * 0.135, 0.6, 0.12], [q * 0.135, 0.46, 0.0], [q * 0.135, 0.33, -0.12], [q * 0.135, 0.18, -0.06], [q * 0.135, 0.07, 0.02]], [0.1, 0.12, 0.086, 0.07, 0.064, 0.042, 0.036, 0.04], (t, a, p) => over(skin(t, a, p), PL, sstep(0.5, 0.85, t)), (p) => (p.y > 0.8 ? [leg, B.Hips, 0.4 * sstep(0.9, 1.02, p.y)] : [leg, shin, sstep(0.7, 0.54, p.y)]), { sub: 4 });
    s.ball(v3(q * 0.136, 0.63, 0.17), [0.06, 0.085, 0.045], (t) => mixc(PL, PE, sstep(0.5, 0.95, t)), leg);
    for (const k of [-1, 0, 1]) s.horn([[q * 0.135 + k * 0.03, 0.06, 0.04], [q * 0.135 + k * 0.05, 0.06, 0.13], [q * 0.135 + k * 0.055, 0.0, 0.2]], 0.03, PL, PE, shin, 0);
    // wings: a membrane stretched over three fingers, scalloped between them
    const w = q > 0 ? B.X1 : B.X2, root = v3(q * 0.08, 1.62, -0.12), wrist = v3(q * 0.62, 2.2, -0.42), tips = [v3(q * 1.72, 1.98, -0.62), v3(q * 1.5, 1.22, -0.6), v3(q * 0.98, 0.78, -0.48), v3(q * 0.14, 1.12, -0.2)];
    s.tube([[root.x, root.y, root.z], [q * 0.3, 1.98, -0.32], [wrist.x, wrist.y, wrist.z]], [0.052, 0.04, 0.034], PL, w, { seg: 10 }); s.horn([[wrist.x, wrist.y, wrist.z], [q * 0.66, 2.32, -0.42], [q * 0.74, 2.42, -0.38]], 0.03, PL, HL, w, 0);
    tips.slice(0, 3).forEach((tp) => { const m = wrist.clone().lerp(tp, 0.5).add(v3(q * 0.05, 0.08, -0.05)); s.tube([[wrist.x, wrist.y, wrist.z], [m.x, m.y, m.z], [tp.x, tp.y, tp.z]], [0.026, 0.017, 0.004], PL, w, { seg: 7, sub: 5 }); });
    for (let k = 0; k < 3; k++) { const a = tips[k], b = tips[k + 1], hub = wrist; s.sheet(10, 9, (u, v) => { const e = a.clone().lerp(b, u), sag = Math.sin(u * Math.PI); e.lerp(hub, 0.24 * sag); const base = k === 2 ? hub.clone().lerp(root, u) : hub; const p = base.clone().lerp(e, v); p.z -= 0.07 * sag * Math.sin(v * Math.PI); p.y += 0.06 * Math.sin(v * Math.PI) * (1 - Math.abs(u - 0.5)); return p; }, (u, v) => (v > 0.985 ? hex('#3b0d2a') : mixc('#8d1838', '#3b0d2a', 0.25 + 0.55 * v + 0.2 * Math.sin(u * 20 + v * 6))), [w, 0, 0]); }
  });
  // barbed tail
  s.tube([[0, 1.02, -0.08], [0, 0.9, -0.26], [0.05, 0.66, -0.46], [0.02, 0.5, -0.72], [-0.06, 0.58, -0.98], [-0.05, 0.78, -1.12]], [0.055, 0.045, 0.034, 0.026, 0.02, 0.014], (t) => mixc(SK, PL, t), B.Hips, { seg: 10, sub: 6 });
  s.ball(v3(-0.05, 0.86, -1.15), [0.07, 0.11, 0.02], PL, B.Hips);
  s.sheet(28, 5, (u, v) => { const a = u * TAU; return v3(Math.sin(a) * (0.17 + 0.05 * v), 1.04 - v * (0.2 + 0.2 * Math.abs(Math.cos(a)) ** 3), Math.cos(a) * (0.135 + 0.06 * v)); }, (_u, v) => mixc(PL, GL, v), (p, _u, v) => [B.Hips, p.x > 0 ? B.LegL : B.LegR, 0.4 * v * sstep(0, 0.1, Math.abs(p.x))], true);
  s.band(v3(0, 1.05, 0), 0.178, 0.142, 0.03, 0.016, '#c79a4a', B.Hips);
  return { geo: s.build(true), parent: PARENT, rest: P3([[0, 1.02, 0], [0, 1.24, 0.01], [0, 1.82, 0.03], [0.24, 1.67, 0], [0.355, 1.3, 0], [-0.24, 1.67, 0], [-0.355, 1.3, 0], [0.11, 0.98, 0], [0.135, 0.62, 0.11], [-0.11, 0.98, 0], [-0.135, 0.62, 0.11], [0.08, 1.62, -0.12], [-0.08, 1.62, -0.12]]) };
}

function golem(): Build {
  const s = new Clay(), ST = '#b5aa97', SD = '#6f6a68', MO = '#6c7f3a', C = () => lit(0.5, 2.3, 3.2);
  const stone = (k = 0) => (t: number, _a: number, p: V3) => { const m = sstep(0.15, 0.5, wob(p, 1.7, 9) + (t > 0.7 ? 0.25 : -0.05)); return over(mixc(ST, SD, 0.35 + k + 0.5 * wob(p, 2.3, 4)), MO, m * 0.75); };
  // boulders that were carved, not cast: soft-cornered, planed and chipped
  const hewn = (n: number, k: number, ph = 0) => (t: number, a: number) => 1 / Math.pow(Math.abs(Math.cos(a)) ** n + Math.abs(Math.sin(a)) ** n, 1 / n) * (1 + k * Math.sin(a * 3 + t * 9 + ph) + k * 0.7 * Math.sin(a * 7 - t * 13 + ph));
  const slab = (c: V3, r: [number, number, number], bone: number | Bind, ph: number, dark = 0, axis?: V3) => s.ball(c, r, stone(dark), bone, hewn(4, 0.025, ph), axis);
  // pelvis, waist of loose stones, vast chest
  slab(v3(0, 1.62, 0), [0.62, 0.34, 0.46], B.Hips, 1, 0.1); s.ball(v3(0, 2.02, 0.02), [0.4, 0.3, 0.34], stone(0.35), [B.Hips, B.Chest, 0.5]);
  s.tube([[0, 2.12, 0.02], [0, 2.32, 0.05], [0, 2.75, 0.08], [0, 3.2, 0.04], [0, 3.5, -0.02], [0, 3.62, -0.04]], [[0.42, 0.36], [0.7, 0.54], [0.98, 0.7], [1.06, 0.7], [0.86, 0.56], [0.4, 0.3]], stone(), B.Chest, { seg: 36, sub: 6, shape: hewn(3.4, 0.016) });
  // the heart: a rune-stone behind cracked plates
  s.ball(v3(0, 2.86, 0.72), [0.24, 0.24, 0.12], C, B.Chest); s.loft({ path: Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * TAU; return v3(Math.sin(a) * 0.33, 2.86 + Math.cos(a) * 0.33, 0.74); }), radii: Array(12).fill([0.07, 0.09]) as R2[], closed: true, sub: 3, seg: 10, up: v3(0, 0, 1), paint: stone(0.15), bind: [B.Chest, 0, 0] });
  mirror((q) => {
    slab(v3(q * 0.62, 3.05, 0.56), [0.3, 0.34, 0.2], B.Chest, 2 + q, -0.1);
    // rune channels down the belly
    s.tube([[q * 0.3, 2.62, 0.72], [q * 0.42, 2.42, 0.62], [q * 0.3, 2.24, 0.53]], [0.022, 0.026, 0.012], C, B.Chest, { seg: 6 });
    const arm = q > 0 ? B.ArmL : B.ArmR, fore = q > 0 ? B.ForeL : B.ForeR;
    slab(v3(q * 1.22, 3.3, 0), [0.52, 0.44, 0.5], [arm, B.Chest, 0.3], 3 * q, -0.08); slab(v3(q * 1.3, 3.62, 0), [0.36, 0.2, 0.36], [arm, B.Chest, 0.3], q, 0);
    s.tube([[q * 1.28, 3.1, 0], [q * 1.36, 2.8, 0], [q * 1.4, 2.46, 0.02], [q * 1.42, 2.3, 0.02]], [0.27, 0.3, 0.27, 0.2], stone(0.15), arm, { seg: 24, shape: hewn(3, 0.03, q) });
    s.ball(v3(q * 1.42, 2.2, 0.02), [0.2, 0.18, 0.2], stone(0.4), [arm, fore, 0.5]);
    s.tube([[q * 1.43, 2.18, 0.02], [q * 1.46, 1.96, 0.04], [q * 1.48, 1.56, 0.08], [q * 1.48, 1.24, 0.1], [q * 1.48, 1.12, 0.1]], [0.22, 0.36, 0.42, 0.38, 0.26], stone(), fore, { seg: 28, shape: hewn(3.6, 0.025, 2 * q) });
    for (const y of [1.78, 1.42]) s.band(v3(q * 1.475, y, 0.07), 0.445, 0.445, 0.022, 0.022, C, fore);
    // fists: a palm and four knuckled blocks
    slab(v3(q * 1.48, 0.98, 0.12), [0.29, 0.22, 0.31], fore, 5, 0.1); for (let i = 0; i < 4; i++) slab(v3(q * 1.52, 0.78, 0.34 - i * 0.15), [0.2, 0.15, 0.085], fore, i, 0.15); slab(v3(q * 1.24, 0.92, 0.32), [0.09, 0.17, 0.1], fore, 7, 0.15);
    const leg = q > 0 ? B.LegL : B.LegR, shin = q > 0 ? B.ShinL : B.ShinR;
    s.tube([[q * 0.42, 1.58, 0], [q * 0.5, 1.34, 0.03], [q * 0.54, 1.02, 0.05], [q * 0.55, 0.9, 0.05]], [0.27, 0.36, 0.31, 0.2], stone(0.1), leg, { seg: 26, shape: hewn(3.2, 0.025, q) });
    slab(v3(q * 0.55, 0.88, 0.17), [0.23, 0.2, 0.2], leg, 4, -0.1);
    s.tube([[q * 0.55, 0.82, 0.02], [q * 0.56, 0.62, 0], [q * 0.57, 0.3, 0], [q * 0.57, 0.12, 0]], [0.24, 0.35, 0.39, 0.34], stone(), shin, { seg: 28, shape: hewn(3.6, 0.025, 4 * q) }); s.band(v3(q * 0.565, 0.5, 0), 0.40, 0.40, 0.02, 0.02, C, shin);
    slab(v3(q * 0.57, 0.12, 0.2), [0.35, 0.14, 0.42], shin, 6, 0.1);
    // crystals grown through shoulder and back
    for (const [x, y, z, l, r, tx, tz] of [[1.2, 3.62, -0.1, 0.95, 0.15, 0.25, -0.25], [1.48, 3.5, -0.18, 0.7, 0.12, 0.55, -0.3], [0.98, 3.56, -0.3, 0.7, 0.11, 0.05, -0.5], [0.42, 3.42, -0.46, 1.0, 0.16, 0.2, -0.6]]) { const d = v3(q * tx, 1, tz).normalize(), at = (k: number): [number, number, number] => [q * x + d.x * l * k, y + d.y * l * k, z + d.z * l * k]; s.tube([at(-0.1), at(0.3), at(0.66), at(1)], [r * 0.8, r, r * 0.86, 0.004], (t) => (t > 0.55 ? lit(0.7, 2.2, 2.9) : lit(0.35, 1.35, 1.9)), y > 3.45 && x > 0.9 ? [arm, B.Chest, 0.3] : B.Chest, { seg: 6, sub: 1 }); }
  });
  // small sunken head behind a visor slit
  s.tube([[0, 3.5, 0.2], [0, 3.62, 0.26], [0, 3.86, 0.28], [0, 4.06, 0.24], [0, 4.14, 0.2]], [[0.26, 0.24], [0.33, 0.3], [0.34, 0.31], [0.27, 0.25], [0.12, 0.12]], stone(-0.05), B.Head, { seg: 28, sub: 5, shape: hewn(3.6, 0.02) });
  slab(v3(0, 4.0, 0.50), [0.34, 0.1, 0.2], B.Head, 3, -0.05); slab(v3(0, 3.64, 0.55), [0.24, 0.13, 0.14], B.Head, 8, 0.05);
  s.ball(v3(0, 3.82, 0.585), [0.27, 0.075, 0.07], '#231f22', B.Head); mirror((q) => s.ball(v3(q * 0.12, 3.825, 0.645), [0.075, 0.036, 0.03], () => lit(0.8, 3.6, 5), B.Head));
  s.tube([[0, 4.08, 0.3], [0, 4.3, 0.24], [0, 4.62, 0.12]], [0.09, 0.1, 0.004], () => lit(0.5, 1.8, 2.5), B.Head, { seg: 6, sub: 1 });
  return { geo: s.build(true), parent: PARENT, rest: P3([[0, 1.62, 0], [0, 2.1, 0], [0, 3.52, 0.1], [1.16, 3.24, 0], [1.42, 2.2, 0.02], [-1.16, 3.24, 0], [-1.42, 2.2, 0.02], [0.45, 1.5, 0], [0.55, 0.86, 0.03], [-0.45, 1.5, 0], [-0.55, 0.86, 0.03], [0, 3, -0.4], [0, 3, -0.4]]) };
}

function fenrir(): Build {
  const s = new Clay(), FU = '#3a3a55', FD = '#17172a', FL = '#a9b4dc', G = () => lit(0.5, 1.9, 4.2);
  const fur = (k = 0) => (t: number, a: number, p: V3) => mixc(FU, FD, 0.3 + k + 0.45 * wob(p, 5, 2) + 0.25 * Math.sin(a * 9 + t * 20) - 0.25 * Math.sin(a));
  // deep chest, tucked waist
  s.tube([[0, 1.18, -0.98], [0, 1.2, -0.8], [0, 1.17, -0.42], [0, 1.16, 0], [0, 1.2, 0.42], [0, 1.3, 0.72], [0, 1.46, 0.92]], [[0.12, 0.14], [0.225, 0.25], [0.2, 0.235], [0.25, 0.31], [0.31, 0.4], [0.27, 0.34], [0.19, 0.22]], fur(), (p) => (p.z < 0.1 ? [B.Hips, B.Chest, sstep(-0.5, 0.1, p.z)] : [B.Chest, B.Head, 0.4 * sstep(0.7, 0.95, p.z)]), { up: v3(0, 1, 0), seg: 26, sub: 5, shape: (t, a) => 1 + 0.03 * Math.sin(a * 11 + t * 14) });
  // head
  s.tube([[0, 1.5, 0.84], [0, 1.62, 1.0], [0, 1.64, 1.16], [0, 1.57, 1.32], [0, 1.52, 1.5], [0, 1.5, 1.6]], [[0.15, 0.17], [0.19, 0.18], [0.17, 0.155], [0.10, 0.095], [0.08, 0.07], [0.045, 0.045]], fur(-0.05), B.Head, { up: v3(0, 1, 0), seg: 20, sub: 5 });
  s.ball(v3(0, 1.535, 1.615), [0.045, 0.035, 0.03], '#0a0a12', B.Head);
  s.tube([[0, 1.45, 1.06], [0, 1.41, 1.26], [0, 1.4, 1.42], [0, 1.41, 1.52]], [[0.10, 0.05], [0.075, 0.035], [0.055, 0.028], [0.02, 0.015]], fur(0.2), B.X2, { up: v3(0, 1, 0), seg: 12 });
  mirror((q) => {
    s.tube([[q * 0.098, 1.655, 1.31], [q * 0.137, 1.688, 1.235], [q * 0.172, 1.735, 1.14]], [0.008, 0.03, 0.006], G, B.Head, { seg: 8 });
    s.tube([[q * 0.1, 1.74, 1.04], [q * 0.15, 1.9, 0.98], [q * 0.17, 2.06, 0.9]], [[0.075, 0.04], [0.055, 0.03], [0.004, 0.004]], (t) => mixc(FU, FD, t), B.Head, { seg: 10 });
    s.horn([[q * 0.07, 1.77, 1.1], [q * 0.13, 1.94, 1.02], [q * 0.17, 2.12, 0.82], [q * 0.13, 2.22, 0.62]], 0.04, FD, FL, B.Head, 20);
    for (const [z, l] of [[1.55, 0.09], [1.48, 0.05], [1.41, 0.045]]) s.horn([[q * 0.055, 1.49, z], [q * 0.057, 1.49 - l * 0.6, z + 0.005], [q * 0.05, 1.49 - l, z]], 0.014, '#e8e2d2', '#ffffff', B.Head, 0);
    for (const [z, l] of [[1.49, 0.06], [1.4, 0.04]]) s.horn([[q * 0.045, 1.41, z], [q * 0.047, 1.41 + l, z]], 0.012, '#e8e2d2', '#ffffff', B.X2, 0);
    // forelegs and hind legs
    const fl = q > 0 ? B.ArmL : B.ArmR, fs = q > 0 ? B.ForeL : B.ForeR, hl = q > 0 ? B.LegL : B.LegR, hs = q > 0 ? B.ShinL : B.ShinR, tint = (t: number, a: number, p: V3) => (t > 0.9 ? hex(FD) : fur(0.1)(t, a, p));
    s.tube([[q * 0.18, 1.28, 0.52], [q * 0.24, 1.06, 0.5], [q * 0.235, 0.78, 0.42], [q * 0.23, 0.6, 0.44], [q * 0.23, 0.34, 0.47], [q * 0.23, 0.1, 0.48]], [0.16, 0.15, 0.095, 0.075, 0.056, 0.06], tint, (p) => (p.y > 0.95 ? [fl, B.Chest, 0.4 * sstep(1.05, 1.25, p.y)] : [fl, fs, sstep(0.76, 0.56, p.y)]), { sub: 4 });
    s.tube([[q * 0.13, 1.2, -0.74], [q * 0.2, 1.02, -0.72], [q * 0.215, 0.76, -0.62], [q * 0.21, 0.58, -0.74], [q * 0.21, 0.42, -0.9], [q * 0.21, 0.24, -0.86], [q * 0.21, 0.09, -0.8]], [0.16, 0.185, 0.115, 0.08, 0.052, 0.05, 0.058], tint, (p) => (p.y > 0.95 ? [hl, B.Hips, 0.4 * sstep(1, 1.2, p.y)] : [hl, hs, sstep(0.74, 0.56, p.y)]), { sub: 4 });
    for (const [z, b] of [[0.54, fs], [-0.74, hs]]) { s.ball(v3(q * 0.225, 0.06, z), [0.085, 0.06, 0.12], FD, b); for (const k of [-1, 0, 1]) s.horn([[q * 0.225 + k * 0.045, 0.06, z + 0.09], [q * 0.225 + k * 0.05, 0.05, z + 0.17], [q * 0.225 + k * 0.05, 0.0, z + 0.22]], 0.02, FD, FL, b, 0); }
    // rune-light seams along the flank
    s.tube([[q * 0.292, 1.42, 0.5], [q * 0.29, 1.34, 0.22], [q * 0.245, 1.3, -0.06], [q * 0.235, 1.26, -0.36], [q * 0.22, 1.3, -0.62]], [0.004, 0.017, 0.012, 0.016, 0.004], G, (p) => [B.Hips, B.Chest, sstep(-0.5, 0.1, p.z)], { seg: 6 });
    // cheek ruff
    for (let i = 0; i < 4; i++) s.horn([[q * 0.13, 1.6 - i * 0.07, 1.0 - i * 0.03], [q * 0.24, 1.58 - i * 0.1, 0.88 - i * 0.03], [q * 0.3, 1.5 - i * 0.13, 0.7 - i * 0.02]], 0.07, FD, FL, B.Head, 0);
  });
  // mane: rows of blades from crown to withers, thinning along the spine
  for (let i = 0; i < 20; i++) { const k = i / 19, z = 1.0 - k * 1.75, y = 1.72 - 0.3 * sstep(0, 0.35, k), l = (0.5 - 0.28 * k) * (0.85 + 0.3 * ((i * 0.618) % 1)); for (const q of k < 0.55 ? [-1, 0, 1] : [0]) s.horn([[q * 0.11, y - Math.abs(q) * 0.05 - 0.05, z], [q * 0.19, y + l * 0.42 - Math.abs(q) * 0.08, z - l * 0.45], [q * 0.22, y + l * 0.55 - Math.abs(q) * 0.12, z - l * 1.05]], 0.085 - 0.03 * k, FD, FL, z > 0.75 ? B.Head : z > -0.2 ? B.Chest : B.Hips, 0); }
  // tail
  s.tube([[0, 1.24, -0.94], [0, 1.3, -1.2], [0, 1.2, -1.5], [0, 1.08, -1.8], [0, 1.12, -2.06]], [0.07, 0.13, 0.16, 0.11, 0.008], (t, a, p) => over(fur()(t, a, p), FL, sstep(0.6, 1, t)), B.X1, { up: v3(0, 1, 0), seg: 14, sub: 5, shape: (t, a) => 1 + 0.14 * Math.sin(a * 5 + t * 16) });
  const parent = PARENT.slice(); parent[B.X1] = B.Hips; parent[B.X2] = B.Head;
  return { geo: s.build(true), parent, rest: P3([[0, 1.2, -0.6], [0, 1.22, 0.2], [0, 1.45, 0.82], [0.2, 1.2, 0.52], [0.232, 0.66, 0.43], [-0.2, 1.2, 0.52], [-0.232, 0.66, 0.43], [0.17, 1.12, -0.74], [0.21, 0.66, -0.68], [-0.17, 1.12, -0.74], [-0.21, 0.66, -0.68], [0, 1.26, -0.96], [0, 1.47, 1.04]]) };
}

const cache = new Map<Kind, Build>();
export function build(k: Kind): Build {
  let b = cache.get(k);
  if (!b) cache.set(k, (b = { ogre, demon, golem, fenrir }[k]()));
  return b;
}
