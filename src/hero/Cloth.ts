import * as THREE from 'three';

/** Small verlet sheet pinned along its top row. Used for the coat tails and scarf. */
export class Cloth {
  mesh: THREE.Mesh;
  private p: Float32Array; private o: Float32Array; private w: Float32Array;
  private pos: THREE.BufferAttribute;
  private ready = false;
  private pdt = 1 / 60;
  private v = new THREE.Vector3();

  constructor(private cols: number, private rows: number, private restY: number, private restX: (row: number) => number, mat: THREE.Material, private wind = 1, private front = 0.02) {
    const n = cols * rows;
    this.p = new Float32Array(n * 3); this.o = new Float32Array(n * 3); this.w = new Float32Array(cols * 3);
    const g = new THREE.PlaneGeometry(1, 1, cols - 1, rows - 1);
    this.pos = g.attributes.position as THREE.BufferAttribute;
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
  }

  /** anchor(i) returns the world position of top-row point i; centre is the body axis used for collision. */
  update(dt: number, t: number, anchor: (i: number, out: THREE.Vector3) => void, centre: THREE.Vector3, back: THREE.Vector3, bodyR: number) {
    const { cols, rows, p, o, v } = this;
    if (dt < 0.002) dt = 0.002; // hitstop: keep a sane step so stored velocity can't explode
    dt = Math.min(dt, 1 / 30);
    const tc = Math.min(1.5, dt / this.pdt);
    this.pdt = dt;
    let jump = false;
    let mx = 0, my = 0, mz = 0;
    for (let i = 0; i < cols; i++) {
      anchor(i, v);
      if (this.ready) { mx += v.x - p[i * 3]; my += v.y - p[i * 3 + 1]; mz += v.z - p[i * 3 + 2]; }
      if (this.ready && Math.abs(v.x - p[i * 3]) + Math.abs(v.y - p[i * 3 + 1]) + Math.abs(v.z - p[i * 3 + 2]) > 3) jump = true;
      this.w[i * 3] = v.x; this.w[i * 3 + 1] = v.y; this.w[i * 3 + 2] = v.z;
    }
    if (!this.ready || jump) {
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const k = (r * cols + c) * 3;
        p[k] = o[k] = this.w[c * 3] + back.x * r * 0.02; p[k + 1] = o[k + 1] = this.w[c * 3 + 1] - r * this.restY; p[k + 2] = o[k + 2] = this.w[c * 3 + 2] + back.z * r * 0.02;
      }
      this.ready = true;
    }
    else { // carry most of the wearer's motion so sprints and lunges don't launch the sheet
      const c = 0.72 / cols;
      for (let k = cols * 3; k < p.length; k += 3) { p[k] += mx * c; o[k] += mx * c; p[k + 1] += my * c; o[k + 1] += my * c; p[k + 2] += mz * c; o[k + 2] += mz * c; }
    }
    const damp = Math.pow(0.05, dt), g = -11 * dt * dt;
    const gust = (Math.sin(t * 1.3) * 0.5 + Math.sin(t * 2.7 + 1) * 0.3 + 0.7) * this.wind * dt * dt;
    for (let i = cols; i < cols * rows; i++) {
      const k = i * 3, r = (i / cols) | 0, f = Math.sin(t * 5 + (i % cols) * 0.7 + r * 0.8) * 2.2 * this.wind * dt * dt;
      for (let a = 0; a < 3; a++) { const cur = p[k + a]; p[k + a] += THREE.MathUtils.clamp((cur - o[k + a]) * damp * tc, -0.22, 0.22); o[k + a] = cur; }
      p[k] += -gust * 3.2 + f * back.x; p[k + 1] += g; p[k + 2] += gust * 1.5 + f * back.z;
    }
    for (let it = 0; it < 5; it++) {
      for (let c = 0; c < cols * 3; c++) p[c] = this.w[c];
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (r) this.stick(i - cols, i, this.restY, r === 1);
        if (c) this.stick(i - 1, i, this.restX(r), false);
      }
      for (let i = cols; i < cols * rows; i++) {
        const k = i * 3, dx = p[k] - centre.x, dz = p[k + 2] - centre.z, d = Math.hypot(dx, dz);
        if (d < bodyR) { const s = d < 1e-3 ? 0 : bodyR / d; p[k] = centre.x + (s ? dx * s : back.x * bodyR); p[k + 2] = centre.z + (s ? dz * s : back.z * bodyR); }
        // panels never wrap through to the front
        const fr = (p[k] - centre.x) * back.x + (p[k + 2] - centre.z) * back.z;
        if (fr < -this.front) { p[k] -= back.x * (fr + this.front); p[k + 2] -= back.z * (fr + this.front); }
        if (p[k + 1] < centre.y + 0.05) p[k + 1] = centre.y + 0.05;
      }
    }
    (this.pos.array as Float32Array).set(p);
    this.pos.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }

  private stick(a: number, b: number, rest: number, pinned: boolean) {
    const p = this.p, i = a * 3, j = b * 3, dx = p[j] - p[i], dy = p[j + 1] - p[i + 1], dz = p[j + 2] - p[i + 2];
    const d = Math.hypot(dx, dy, dz) || 1e-5, f = ((d - rest) / d) * (pinned ? 1 : 0.5);
    if (!pinned) { p[i] += dx * f; p[i + 1] += dy * f; p[i + 2] += dz * f; }
    p[j] -= dx * f; p[j + 1] -= dy * f; p[j + 2] -= dz * f;
  }
}
