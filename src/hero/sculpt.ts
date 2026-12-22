import * as THREE from 'three';

export type V3 = THREE.Vector3;
export const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** [bone A, bone B, weight of B] */
export type Bind = [number, number, number];
type Paint = string | ((t: number, a: number, p: V3) => THREE.Color);

const cache = new Map<string, THREE.Color>();
export const hex = (s: string) => { let c = cache.get(s); if (!c) cache.set(s, (c = new THREE.Color(s))); return c; };
const tmpC = new THREE.Color();
export const mixc = (a: string, b: string, t: number) => tmpC.copy(hex(a)).lerp(hex(b), Math.min(1, Math.max(0, t)));
export const sstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

interface LoftOpts {
  path: V3[]; radii: [number, number][]; paint: Paint; bind: Bind | ((p: V3, t: number) => Bind);
  seg?: number; sub?: number; closed?: boolean;
  /** direction the second radius points along */
  up?: V3 | ((p: V3) => V3);
  shape?: (t: number, a: number) => number;
}

/** Accumulates smooth lofted and sheet surfaces into one skinnable, vertex-painted mesh. */
export class Sculptor {
  private pos: number[] = []; private col: number[] = []; private si: number[] = []; private sw: number[] = []; private idx: number[] = []; private trim: number[] = [];

  private vert(p: V3, c: THREE.Color, b: Bind, trim = -1) {
    this.trim.push(trim);
    this.pos.push(p.x, p.y, p.z); this.col.push(c.r, c.g, c.b); this.si.push(b[0], b[1], 0, 0); this.sw.push(1 - b[2], b[2], 0, 0);
    return this.pos.length / 3 - 1;
  }

  /** Sweep an ellipse with varying radii along a smooth curve. */
  loft(o: LoftOpts) {
    const { path, radii, seg = 14, sub = 3, closed = false } = o;
    const curve = new THREE.CatmullRomCurve3(path, closed, 'catmullrom', 0.5), rad = new THREE.CatmullRomCurve3(radii.map(([a, b]) => v3(a, b, 0)), closed, 'catmullrom', 0.5);
    const n = closed ? path.length * sub : (path.length - 1) * sub + 1, rings: number[][] = [];
    const up = o.up ?? v3(0, 0, 1);
    for (let i = 0; i < n; i++) {
      const t = i / (closed ? n : n - 1), c = curve.getPoint(t), r = rad.getPoint(t), T = curve.getTangent(t);
      const N = (typeof up === 'function' ? up(c) : up).clone(); N.addScaledVector(T, -N.dot(T)).normalize();
      const B = v3(0, 0, 0).crossVectors(T, N), ring: number[] = [], bind = typeof o.bind === 'function' ? o.bind(c, t) : o.bind;
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * Math.PI * 2, m = o.shape?.(t, a) ?? 1, p = c.clone().addScaledVector(B, Math.cos(a) * Math.max(0.0004, r.x) * m).addScaledVector(N, Math.sin(a) * Math.max(0.0004, r.y) * m);
        ring.push(this.vert(p, typeof o.paint === 'string' ? hex(o.paint) : o.paint(t, a, p), bind));
      }
      rings.push(ring);
    }
    const link = (A: number[], B: number[]) => { for (let j = 0; j < seg; j++) { const k = (j + 1) % seg; this.idx.push(A[j], B[j], A[k], A[k], B[j], B[k]); } };
    for (let i = 0; i + 1 < n; i++) link(rings[i], rings[i + 1]);
    if (closed) link(rings[n - 1], rings[0]);
    else for (const [ring, end] of [[rings[0], 0], [rings[n - 1], 1]] as const) {
      const c = curve.getPoint(end), k = this.vert(c, typeof o.paint === 'string' ? hex(o.paint) : o.paint(end, 0, c), typeof o.bind === 'function' ? o.bind(c, end) : o.bind);
      for (let j = 0; j < seg; j++) { const q = (j + 1) % seg; if (end) this.idx.push(k, ring[q], ring[j]); else this.idx.push(k, ring[j], ring[q]); }
    }
    return this;
  }

  /** Parametric sheet. u wraps when `wrap`; faces point outward when u runs counter-clockwise from above and v runs downward. */
  sheet(nu: number, nv: number, f: (u: number, v: number) => V3, paint: (u: number, v: number, p: V3) => THREE.Color, bind: Bind | ((p: V3, u: number, v: number) => Bind), wrap = false, trim?: (u: number, v: number) => number) {
    const g: number[][] = [];
    for (let j = 0; j <= nv; j++) {
      const row: number[] = [];
      for (let i = 0; i <= nu - (wrap ? 1 : 0); i++) { const p = f(i / nu, j / nv); row.push(this.vert(p, paint(i / nu, j / nv, p), typeof bind === 'function' ? bind(p, i / nu, j / nv) : bind, trim?.(i / nu, j / nv))); }
      if (wrap) row.push(row[0]);
      g.push(row);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) this.idx.push(g[j][i], g[j + 1][i], g[j][i + 1], g[j][i + 1], g[j + 1][i], g[j + 1][i + 1]);
    return this;
  }

  build(skinned: boolean) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aTrim', new THREE.Float32BufferAttribute(this.trim, 1));
    if (skinned) { g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4)); }
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}
