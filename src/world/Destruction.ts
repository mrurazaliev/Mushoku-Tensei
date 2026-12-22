import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { SPARE, geometryFor, isRound, isWood, outlineMaterial, stoneMaterial, type Kind } from './masonry';
import type { Structure } from './Ruins';

type R = typeof RAPIER_NS;
export const enum S { Intact, Loose, Gone, Mending }
/** collision groups: (membership << 16) | filter */
export const G = { stone: (1 << 16) | 0xffff, ground: (2 << 16) | 0xffff, frag: (4 << 16) | 0xffff, mob: (16 << 16) | 0xffff, mobWalk: (16 << 16) | 3, player: (8 << 16) | 0xffff, walk: (8 << 16) | 3, aim: (8 << 16) | 23 };

interface Link { b: Stone; t: 0 | 1 | 2; x0: number; x1: number; z0: number; z1: number } // 0 below, 1 side, 2 above
export interface Stone {
  id: number; kind: Kind; slot: number; size: THREE.Vector3; vol: number; frag: boolean; struct: number; state: S;
  body: RAPIER_NS.RigidBody; col: RAPIER_NS.Collider;
  home: THREE.Vector3; homeQ: THREE.Quaternion; pos: THREE.Vector3; q: THREE.Quaternion;
  lp: THREE.Vector3; grounded: boolean; arch: boolean; crown: boolean; broken: boolean; links: Link[]; cost: number;
  win: number; seed: number; moss: number; color: THREE.Color;
  diss: number; dissRate: number; glow: THREE.Color; born: number; release: number; counted: boolean;
  /** taper, and the slopes of a sword-cut top (xy) and bottom (zw) face */
  taper: number; cut: THREE.Vector4;
  mt: number; mp: THREE.Vector3; mq: THREE.Quaternion; ms: number;
}
export interface BlastOpts { up?: number; shatter?: number; glow?: THREE.Color; spin?: number; noShatter?: boolean }

/** rubble shares one stone shader; tints make it read as timber or crystal */
const CRYSTAL = new THREE.Color(0.4, 1.3, 1.8), tmpC = new THREE.Color();
const rubble = (s: Stone) => (isWood(s.kind) ? s.color.clone().multiply(new THREE.Color(0.52, 0.34, 0.2)) : s.kind === 'crystal' ? s.color.clone().multiply(new THREE.Color(0.35, 0.95, 1.25)) : s.color);
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), tq = new THREE.Quaternion(), tm = new THREE.Matrix4(), ts = new THREE.Vector3();
/** Retiring rubble: dissolve rate (0.9 / rate ≈ 0.6 s to vanish) and how fast a resting piece settles into the ground, m/s. */
const RETIRE = { rate: 1.5, sink: 0.5, resting: 1.4 };
/** Rubble at least this long (m) can hide the hero, so the camera keeps clear of it. */
const VIEW_BLOCKER = 1.2;

class Batch {
  mesh: THREE.InstancedMesh; line: THREE.InstancedMesh;
  fx: THREE.InstancedBufferAttribute; glow: THREE.InstancedBufferAttribute; cut: THREE.InstancedBufferAttribute;
  free: number[] = [];
  constructor(k: Kind, group: THREE.Group, n: number) {
    const g = geometryFor(k);
    this.fx = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    this.glow = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    this.cut = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    for (const a of [this.fx, this.glow, this.cut]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aFx', this.fx); g.setAttribute('aGlow', this.glow); g.setAttribute('aCut', this.cut);
    this.mesh = new THREE.InstancedMesh(g, stoneMaterial(k), n);
    this.line = new THREE.InstancedMesh(g, outlineMaterial(k), n);
    this.line.instanceMatrix = this.mesh.instanceMatrix;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = this.line.frustumCulled = false;
    tm.makeScale(0, 0, 0);
    for (let i = n - 1; i >= 0; i--) { this.mesh.setMatrixAt(i, tm); this.free.push(i); }
    this.mesh.count = this.line.count = 0;
    group.add(this.mesh, this.line);
  }
  /** lowest free slot, so the draw count stays tight */
  take() {
    const s = this.free.pop();
    if (s !== undefined && s >= this.mesh.count) this.mesh.count = this.line.count = s + 1;
    return s;
  }
}

export interface Hooks {
  dust(p: THREE.Vector3, size: number, n: number): void;
  chips(p: THREE.Vector3, n: number, speed: number): void;
  motes(p: THREE.Vector3, size: THREE.Vector3, col: THREE.Color, n: number): void;
  thud(p: THREE.Vector3, power: number): void;
  /** a moving stone struck something that is not masonry */
  struck(collider: number, s: Stone, force: number): void;
  toppled(n: number): void;
}

/**
 * Every stone starts welded in place (fixed body). Spells release, launch, cut, shatter or
 * dissolve stones; a support solver then drops whatever the remaining masonry can't carry.
 */
export class Destruction {
  group = new THREE.Group();
  stones: Stone[] = [];
  frags: Stone[] = [];
  /** Rubble pushed out of the budget: out of the physics world, still drawn while it sinks and dissolves. */
  retiring: Stone[] = [];
  structs: { def: Structure; stones: Stone[]; dirty: number; total: number }[] = [];
  total = 0;
  felled = 0;
  maxFrags = 420;
  mending = false;
  outlines = true;
  private batches = {} as Record<Kind, Batch>;
  private byCol = new Map<number, Stone>();
  private nextId = 0;
  private now = 0;
  private releases: Stone[] = [];
  private dustBudget = 0;
  private drift = new Map<Stone, { v: THREE.Vector3; w: THREE.Vector3 }>();

  constructor(private R: R, private world: RAPIER_NS.World, defs: Structure[], private hooks: Hooks) {
    const need = { ...SPARE } as Record<Kind, number>;
    for (const d of defs) for (const q of d.stones) need[q.k]++;
    (Object.keys(SPARE) as Kind[]).forEach((k) => (this.batches[k] = new Batch(k, this.group, Math.max(1, need[k]))));
    defs.forEach((def, si) => {
      const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), def.yaw), list: Stone[] = [];
      for (const d of def.stones) {
        const lq = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, d.ry ?? 0, d.rz ?? 0));
        const lp = new THREE.Vector3(...d.p), p = lp.clone().applyQuaternion(yaw).add(tmp.set(def.x, def.y ?? 0, def.z));
        const v = 0.93 + ((this.nextId * 0.618) % 1) * 0.12;
        const s = this.make(d.k, new THREE.Vector3(...d.s), p, yaw.clone().multiply(lq), false, si, new THREE.Color(d.tint ?? '#ffffff').multiplyScalar(v), d.float && d.k === 'crystal' ? 1 : d.win ?? 0, d.moss ?? 0.8, d.taper ?? 0)!;
        s.lp = lp; s.arch = !!d.arch; s.crown = s.arch && Math.abs(d.rz!) < 0.95;
        list.push(s);
        this.stones.push(s);
      }
      this.link(list, def);
      this.structs.push({ def, stones: list, dirty: 0, total: list.length });
      this.total += list.length;
    });
  }

  // ------------------------------------------------------------ creation
  private make(kind: Kind, size: THREE.Vector3, p: THREE.Vector3, q: THREE.Quaternion, frag: boolean, struct: number, color: THREE.Color, win: number, moss: number, taper = 0, cut = new THREE.Vector4(0, 0, 0, 0)): Stone | null {
    const b = this.batches[kind], slot = b.take();
    if (slot === undefined && !frag) throw new Error(`No room for another ${kind}`);
    if (slot === undefined) return null;
    const { RigidBodyDesc: BD, ColliderDesc: CD, ActiveEvents } = this.R;
    const body = this.world.createRigidBody((frag ? BD.dynamic() : BD.fixed()).setTranslation(p.x, p.y, p.z).setRotation(q).setAngularDamping(0.35).setLinearDamping(0.02).setCanSleep(true));
    const k = frag ? (kind === 'box' ? 0.485 : 0.42) : 0.488;
    const cd = (cut.lengthSq() ? this.cutHull(kind, size, cut) : null) ?? (isRound(kind) ? CD.cylinder(size.y * k, size.x * k) : kind === 'rock' ? CD.cuboid(size.x * 0.42, size.y * 0.42, size.z * 0.42) : kind === 'spire' || kind === 'roof' ? CD.cone(size.y * k, size.x * 0.5) : CD.cuboid(size.x * k, size.y * k, size.z * k));
    const col = this.world.createCollider(cd.setDensity(1).setFriction(0.75).setRestitution(0.12).setCollisionGroups(frag ? G.frag : G.stone), body);
    const vol = size.x * size.y * size.z * (isRound(kind) ? 0.78 : kind === 'spire' ? 0.33 : 1);
    if (!frag) { col.setActiveEvents(ActiveEvents.CONTACT_FORCE_EVENTS); col.setContactForceEventThreshold(130); }
    const s: Stone = {
      id: this.nextId++, kind, slot, size, vol, frag, struct, state: frag ? S.Loose : S.Intact, body, col, home: p.clone(), homeQ: q.clone(), pos: p.clone(), q: q.clone(),
      lp: p, grounded: false, arch: false, crown: false, broken: false, links: [], cost: 0, win, seed: Math.random(), moss, color, diss: 0, dissRate: 0, glow: new THREE.Color(0, 0, 0), born: this.now, release: 0, counted: false, taper, cut,
      mt: 0, mp: new THREE.Vector3(), mq: new THREE.Quaternion(), ms: 1,
    };
    this.byCol.set(col.handle, s);
    b.mesh.setColorAt(slot, color);
    b.mesh.instanceColor!.needsUpdate = true;
    this.write(s, 1);
    return s;
  }

  /** Wedge-shaped collider matching a slanted sword cut. */
  private cutHull(kind: Kind, z: THREE.Vector3, c: THREE.Vector4) {
    const pts: number[] = [], n = isRound(kind) ? 10 : 4, r = n === 4 ? 0.69 : 0.485;
    for (let i = 0; i < n; i++) for (const y of [0.485, -0.485]) {
      const a = ((i + 0.5) / n) * Math.PI * 2, x = Math.sin(a) * r, w = Math.cos(a) * r;
      pts.push(x * z.x, (y + (y > 0 ? x * c.x + w * c.y : x * c.z + w * c.w)) * z.y, w * z.z);
    }
    return this.R.ColliderDesc.convexHull(new Float32Array(pts));
  }

  /** Contact graph in the structure's local frame. */
  private link(list: Stone[], def: Structure) {
    const box = list.map((s, i) => {
      const a = Math.abs(def.stones[i].rz ?? 0), c = Math.abs(Math.cos(a)), n = Math.abs(Math.sin(a));
      const hx = (s.size.x * c + s.size.y * n) / 2, hy = (s.size.x * n + s.size.y * c) / 2, hz = s.size.z / 2, p = s.lp;
      return { x0: p.x - hx, x1: p.x + hx, y0: p.y - hy, y1: p.y + hy, z0: p.z - hz, z1: p.z + hz, y: p.y, rot: a > 0.05 };
    });
    const e = 0.14;
    list.forEach((s, i) => {
      const A = box[i];
      s.grounded = !!def.loose || !!def.stones[i].float || !!def.stones[i].g || A.y0 < 0.12;
      list.forEach((o, j) => {
        if (i === j) return;
        const B = box[j];
        if (A.x0 - e > B.x1 || B.x0 - e > A.x1 || A.y0 - e > B.y1 || B.y0 - e > A.y1 || A.z0 - e > B.z1 || B.z0 - e > A.z1) return;
        const x0 = Math.max(A.x0, B.x0), x1 = Math.min(A.x1, B.x1), z0 = Math.max(A.z0, B.z0), z1 = Math.min(A.z1, B.z1);
        let t: 0 | 1 | 2 = 1;
        if (A.rot || B.rot) t = 1;
        else if (Math.abs(A.y0 - B.y1) < 0.25) t = 0;
        else if (Math.abs(B.y0 - A.y1) < 0.25) t = 2;
        if (t !== 1 && (x1 - x0 < 0.05 || z1 - z0 < 0.05)) return;
        s.links.push({ b: o, t, x0, x1, z0, z1 });
      });
    });
  }

  // ------------------------------------------------------------ support solver
  private solve(si: number) {
    const L = this.structs[si].stones, MAX = 5;
    // an arch only stands as a whole: crown stones need a neighbour pressing from each side
    for (const s of L) s.broken = false;
    for (let ch = true; ch;) {
      ch = false;
      for (const s of L) if (s.crown && !s.broken && s.state === S.Intact && s.links.filter((l) => l.b.arch && !l.b.broken && l.b.state === S.Intact).length < 2) s.broken = ch = true;
    }
    for (const s of L) s.cost = s.state === S.Intact && s.grounded ? 0 : Infinity;
    for (let it = 0; it < 40; it++) {
      let ch = false;
      for (const s of L) {
        if (s.state !== S.Intact || s.grounded || s.broken) continue;
        let below = Infinity, best = Infinity, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
        for (const l of s.links) {
          if (l.b.state !== S.Intact || l.b.cost > MAX) continue;
          if (l.t === 0) { below = Math.min(below, l.b.cost); x0 = Math.min(x0, l.x0); x1 = Math.max(x1, l.x1); z0 = Math.min(z0, l.z0); z1 = Math.max(z1, l.z1); }
          else if (s.size.x < 2.6) best = Math.min(best, l.b.cost + (l.t === 2 ? 2.6 : s.arch || l.b.arch ? 0.55 : 1.15));
        }
        if (below < Infinity) {
          const bal = s.lp.x > x0 - 0.05 && s.lp.x < x1 + 0.05 && s.lp.z > z0 - 0.05 && s.lp.z < z1 + 0.05;
          best = Math.min(best, below + (bal ? 0 : 5.5));
        }
        if (best < s.cost - 1e-4) { s.cost = best; ch = true; }
      }
      if (!ch) break;
    }
    const low = Math.min(...L.filter((s) => s.state === S.Intact && s.cost > MAX).map((s) => s.pos.y));
    for (const s of L) if (s.state === S.Intact && s.cost > MAX && !s.release) {
      s.release = this.now + 0.04 + (s.pos.y - low) * 0.035 + Math.random() * 0.12;
      this.releases.push(s);
    }
  }

  // ------------------------------------------------------------ verbs
  private count(s: Stone) {
    if (s.frag || s.counted) return;
    s.counted = true;
    this.felled++;
    this.hooks.toppled(1);
  }
  release(s: Stone) {
    if (s.state !== S.Intact) return;
    s.state = S.Loose; s.release = 0; s.born = this.now;
    if (s.kind === 'crystal') s.win = 0;
    s.body.setBodyType(this.R.RigidBodyType.Dynamic, true);
    this.structs[s.struct].dirty = this.now + 0.05;
    this.count(s);
  }
  private remove(s: Stone) {
    if (s.state === S.Intact) this.structs[s.struct].dirty = this.now + 0.05;
    this.count(s);
    s.state = S.Gone; s.release = 0;
    this.write(s, 0);
    if (s.frag) {
      this.byCol.delete(s.col.handle);
      this.world.removeRigidBody(s.body);
      this.batches[s.kind].free.push(s.slot);
      const i = this.frags.indexOf(s);
      if (i >= 0) this.frags.splice(i, 1);
    } else s.body.setEnabled(false);
  }
  /**
   * Makes room for one more piece of rubble: the oldest piece leaves the physics world at once, so the
   * budget holds, but keeps drifting, settles into the ground and dissolves instead of vanishing.
   */
  private retire(f: Stone) {
    const v = f.body.linvel(), w = f.body.angvel();
    this.byCol.delete(f.col.handle);
    this.world.removeRigidBody(f.body);
    const i = this.frags.indexOf(f);
    if (i >= 0) this.frags.splice(i, 1);
    f.state = S.Gone; f.release = 0;
    f.dissRate = Math.max(f.dissRate, RETIRE.rate);
    this.drift.set(f, { v: new THREE.Vector3(v.x, v.y, v.z), w: new THREE.Vector3(w.x, w.y, w.z) });
    this.retiring.push(f);
  }
  /** Frees a draw slot of this kind by finishing the most-dissolved retiring piece; false if none is fading. */
  private reclaim(kind: Kind) {
    let best = -1;
    this.retiring.forEach((f, i) => { if (f.kind === kind && (best < 0 || f.diss > this.retiring[best].diss)) best = i; });
    if (best < 0) return false;
    this.finish(best);
    return true;
  }
  private finish(i: number) {
    const f = this.retiring[i];
    this.write(f, 0);
    this.batches[f.kind].free.push(f.slot);
    this.retiring.splice(i, 1);
    this.drift.delete(f);
  }
  private stepRetiring(dt: number) {
    const gy = this.world.gravity.y;
    for (let i = this.retiring.length - 1; i >= 0; i--) {
      const f = this.retiring[i], m = this.drift.get(f)!;
      f.diss += f.dissRate * dt;
      if (f.diss >= 0.9) { this.finish(i); continue; }
      // a piece still in flight keeps its arc; a resting one sinks into the earth as it dissolves
      if (m.v.lengthSq() > RETIRE.resting * RETIRE.resting) { m.v.y += gy * dt; f.pos.addScaledVector(m.v, dt); } else f.pos.y -= RETIRE.sink * dt;
      const a = m.w.length() * dt;
      if (a > 1e-5) f.q.premultiply(tq.setFromAxisAngle(tmp.copy(m.w).normalize(), a));
      if (f.glow.r + f.glow.g + f.glow.b > 0.02) f.glow.multiplyScalar(Math.exp(-dt * 1.5)); else f.glow.setRGB(0, 0, 0);
      this.write(f, 1);
    }
  }
  /** Camera filter: masonry, earth and rubble big enough to hide the hero block the view; small chunks pass. */
  blocksView(c: RAPIER_NS.Collider) {
    const s = this.byCol.get(c.handle);
    return !s || !s.frag || Math.max(s.size.x, s.size.y, s.size.z) >= VIEW_BLOCKER;
  }
  private spawnFrag(kind: Kind, size: THREE.Vector3, p: THREE.Vector3, q: THREE.Quaternion, from: Stone, cut?: THREE.Vector4) {
    if (this.frags.length >= this.maxFrags) this.retire(this.frags[0]);
    const mk = () => this.make(kind, size, p, q, true, from.struct, kind.startsWith('chunk') ? rubble(from) : from.color, 0, from.moss * 0.6, cut ? from.taper : 0, cut);
    const f = mk() ?? (this.reclaim(kind) ? mk() : null);
    if (f) { f.glow.copy(from.glow); this.frags.push(f); }
    return f;
  }
  addGlow(s: Stone, c: THREE.Color, k = 1) { s.glow.r = Math.max(s.glow.r, c.r * k); s.glow.g = Math.max(s.glow.g, c.g * k); s.glow.b = Math.max(s.glow.b, c.b * k); }

  shatter(s: Stone, from: THREE.Vector3, power: number, glow?: THREE.Color) {
    if (glow) this.addGlow(s, glow, 1.6);
    if (s.kind === 'crystal') this.addGlow(s, tmpC.copy(s.color).multiply(CRYSTAL), 1.4);
    const cell = this.maxFrags > 300 ? 0.82 : 1.05;
    const n = [s.size.x, s.size.y, s.size.z].map((v) => Math.min(3, Math.max(1, Math.round(v / cell))));
    while (n[0] * n[1] * n[2] > (this.maxFrags > 300 ? 9 : 5)) n[n.indexOf(Math.max(...n))]--;
    if (n[0] * n[1] * n[2] === 1) n[s.size.x > s.size.z ? 0 : 2] = 2;
    const lv = s.state === S.Loose ? s.body.linvel() : { x: 0, y: 0, z: 0 };
    const p = s.pos.clone(), q = s.q.clone(), sz = s.size;
    for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) {
      const c = new THREE.Vector3(sz.x / n[0], sz.y / n[1], sz.z / n[2]);
      const o = new THREE.Vector3((i + 0.5) * c.x - sz.x / 2, (j + 0.5) * c.y - sz.y / 2, (k + 0.5) * c.z - sz.z / 2).applyQuaternion(q).add(p);
      const f = this.spawnFrag(Math.random() < 0.5 ? 'chunkA' : 'chunkB', c.multiplyScalar(0.95 + Math.random() * 0.25), o, q, s);
      if (!f) continue;
      const d = tmp.copy(o).sub(from), l = Math.max(0.6, d.length());
      d.divideScalar(l).multiplyScalar(power * (0.55 + Math.random() * 0.75) / (1 + l * 0.12));
      f.body.setLinvel({ x: lv.x * 0.5 + d.x, y: lv.y * 0.5 + d.y + Math.random() * power * 0.35, z: lv.z * 0.5 + d.z }, true);
      f.body.setAngvel({ x: (Math.random() - 0.5) * 14, y: (Math.random() - 0.5) * 14, z: (Math.random() - 0.5) * 14 }, true);
    }
    if (this.dustBudget > 0) { this.dustBudget--; this.hooks.dust(p, Math.cbrt(s.vol) * 1.15, 3); this.hooks.chips(p, 6, power * 0.8); }
    this.remove(s);
  }

  /** Free rubble that belongs to no ruin, for golems breaking apart. */
  debris(p: THREE.Vector3, size: number, v: THREE.Vector3, color: THREE.Color, glow?: THREE.Color) {
    if (this.frags.length >= this.maxFrags) this.retire(this.frags[0]);
    const k: Kind = Math.random() < 0.5 ? 'chunkA' : 'chunkB';
    const mk = () => this.make(k, new THREE.Vector3(size * (0.8 + Math.random() * 0.5), size * (0.7 + Math.random() * 0.4), size), p.clone(), new THREE.Quaternion().random(), true, 0, color, 0, 0.3);
    const f = mk() ?? (this.reclaim(k) ? mk() : null);
    if (!f) return;
    if (glow) this.addGlow(f, glow);
    f.body.setLinvel(v, true); f.body.setAngvel({ x: (Math.random() - 0.5) * 12, y: (Math.random() - 0.5) * 12, z: (Math.random() - 0.5) * 12 }, true);
    this.frags.push(f);
  }

  /** Clean cut along the plane (p, n): both halves keep the sloped face and slide apart. */
  slice(s: Stone, plane: { p: THREE.Vector3; n: THREE.Vector3 }, push: THREE.Vector3, glow: THREE.Color) {
    this.addGlow(s, glow, 0.28);
    const sz = s.size, p = s.pos.clone(), q = s.q.clone(), kind: Kind = s.kind === 'drum' || s.kind === 'log' ? s.kind : s.kind === 'stake' ? 'log' : isRound(s.kind) ? 'shaft' : 'box';
    // plane in the stone's unit space: y = y0 + ax x + az z
    const iq = q.clone().invert(), n = plane.n.clone().applyQuaternion(iq), o = plane.p.clone().sub(p).applyQuaternion(iq);
    if (sz.y < 0.5 || (s.frag && (s.vol < 0.9 || s.cut.lengthSq() > 0)) || ['spire', 'rock', 'roof', 'plank', 'crystal'].includes(s.kind) || Math.abs(n.y) < 0.25) {
      if (s.vol > 0.5 && !s.frag) { this.shatter(s, plane.p, 9, glow); return; }
      this.release(s);
      this.impulse(s, push.x, push.y + 2, push.z, 5);
      return;
    }
    const t = THREE.MathUtils.clamp(n.dot(o) / n.y / sz.y + 0.5, 0.24, 0.76), room = Math.min(t, 1 - t) * 0.92;
    let ax = (-n.x / n.y) * (sz.x / sz.y), az = (-n.z / n.y) * (sz.z / sz.y);
    const over = Math.max(1, ((Math.abs(ax) + Math.abs(az)) * 0.5) / room);
    ax /= over; az /= over;
    for (const up of [0, 1]) {
      const h = up ? 1 - t : t, c = up ? new THREE.Vector4(0, 0, ax / h, az / h) : new THREE.Vector4(ax / h, az / h, 0, 0);
      const f = this.spawnFrag(kind, new THREE.Vector3(sz.x * 0.985, sz.y * h * 0.985, sz.z * 0.985), new THREE.Vector3(0, (up ? 0.5 - h / 2 : h / 2 - 0.5) * sz.y, 0).applyQuaternion(q).add(p), q, s, c);
      if (!f) continue;
      const k = up ? 1 : 0.12;
      f.body.setLinvel({ x: push.x * k, y: up ? push.y + 1.4 : 0, z: push.z * k }, true);
      f.body.setAngvel({ x: (Math.random() - 0.5) * 2.4 * k, y: (Math.random() - 0.5) * 3 * k, z: (Math.random() - 0.5) * 2.4 * k }, true);
    }
    if (this.dustBudget > 0) { this.dustBudget--; this.hooks.chips(p, 4, 7); }
    this.remove(s);
  }

  dissolve(s: Stone, col: THREE.Color, rate = 1.7) {
    if (s.dissRate > 0 || s.state === S.Gone || s.state === S.Mending) return;
    s.dissRate = rate;
    this.addGlow(s, col, 1);
    if (s.state === S.Intact) { this.structs[s.struct].dirty = this.now + 0.3; this.count(s); }
    this.hooks.motes(s.pos, s.size, col, s.frag ? 5 : 16);
  }

  impulse(s: Stone, x: number, y: number, z: number, spin = 3) {
    if (s.state !== S.Loose) return;
    const v = s.body.linvel(), m = 60;
    s.body.setLinvel({ x: THREE.MathUtils.clamp(v.x + x, -m, m), y: THREE.MathUtils.clamp(v.y + y, -m, m), z: THREE.MathUtils.clamp(v.z + z, -m, m) }, true);
    const w = s.body.angvel();
    s.body.setAngvel({ x: w.x + (Math.random() - 0.5) * spin, y: w.y + (Math.random() - 0.5) * spin, z: w.z + (Math.random() - 0.5) * spin }, true);
  }

  /** Visit live stones whose surface is roughly within r of c. */
  near(c: THREE.Vector3, r: number, fn: (s: Stone, d: number) => void) {
    const visit = (s: Stone) => {
      if (s.state === S.Gone || s.state === S.Mending) return;
      const half = Math.min(s.size.x, s.size.y, s.size.z) * 0.5, d = s.pos.distanceTo(c) - half;
      if (d < r) fn(s, Math.max(0, d));
    };
    for (let i = this.stones.length - 1; i >= 0; i--) visit(this.stones[i]);
    for (const f of this.frags.slice()) visit(f);
  }

  blast(c: THREE.Vector3, r: number, power: number, o: BlastOpts = {}) {
    let hits = 0, shattered = 0;
    const lim = this.maxFrags > 300 ? 14 : 6;
    const list: [Stone, number][] = [];
    this.near(c, r, (s, d) => list.push([s, d]));
    list.sort((a, b) => a[1] - b[1]);
    for (const [s, d] of list) {
      const f = 1 - d / r;
      if (!s.frag) hits++;
      if (o.glow) this.addGlow(s, o.glow, f * 1.5);
      if (!o.noShatter && !s.frag && s.vol > 0.3 && f * power * (o.shatter ?? 1) > 5 + Math.min(6, s.vol * 0.5) && shattered < lim) { shattered++; this.shatter(s, c, power, o.glow); continue; }
      if (s.state === S.Intact) { if (f * power < 1.6) continue; this.release(s); }
      const dir = tmp2.copy(s.pos).sub(c);
      dir.y += (o.up ?? 0.35) * r * 0.5;
      dir.normalize().multiplyScalar((power * (0.25 + 0.75 * f)) / (0.55 + 0.45 * Math.cbrt(s.vol)));
      this.impulse(s, dir.x, dir.y, dir.z, o.spin ?? 7);
    }
    return hits;
  }

  /** Re-checks every structure; an untouched ruin must hold itself up. */
  settle() { this.structs.forEach((st) => (st.dirty = 0.001)); }

  integrity(si: number) {
    let n = 0;
    for (const s of this.structs[si].stones) if (s.state === S.Intact && !s.dissRate) n++;
    return n / this.structs[si].total;
  }

  rebuild() {
    for (const f of this.frags) { f.dissRate = 3 + Math.random() * 2; f.glow.setRGB(0.2, 1.1, 1.6); }
    this.releases = [];
    for (const st of this.structs) st.dirty = 0; // stones in flight carry nothing: no support checks until all are home
    let any = false;
    for (const s of this.stones) {
      s.release = 0; s.dissRate = 0; s.counted = false;
      if (s.state === S.Intact && !s.diss) continue;
      any = true;
      s.ms = s.state === S.Gone || s.diss > 0.4 ? 0 : 1;
      s.diss = 0;
      if (!s.ms) { s.pos.copy(s.home).add(tmp.set((Math.random() - 0.5) * 7, 1.5 + Math.random() * 5, (Math.random() - 0.5) * 7)); s.q.random(); }
      s.state = S.Mending;
      s.mp.copy(s.pos); s.mq.copy(s.q);
      s.mt = -(s.home.y * 0.055 + Math.random() * 0.25);
      s.body.setEnabled(false);
      s.glow.setRGB(0.15, 0.9, 1.4);
    }
    this.felled = 0;
    this.mending = any;
    return any;
  }

  // ------------------------------------------------------------ frame
  private write(s: Stone, scale: number) {
    const b = this.batches[s.kind];
    tm.compose(s.pos, s.q, ts.copy(s.size).multiplyScalar(scale));
    b.mesh.setMatrixAt(s.slot, tm);
    b.fx.setXYZW(s.slot, s.diss, s.win, s.seed, s.moss);
    b.glow.setXYZW(s.slot, s.glow.r, s.glow.g, s.glow.b, s.taper);
    b.cut.setXYZW(s.slot, s.cut.x, s.cut.y, s.cut.z, s.cut.w);
    b.mesh.instanceMatrix.needsUpdate = b.fx.needsUpdate = b.glow.needsUpdate = b.cut.needsUpdate = true;
  }

  onImpact(h1: number, h2: number, force: number) {
    const a = this.byCol.get(h1), b = this.byCol.get(h2);
    // falling masonry knocks standing masonry loose
    if (!this.mending) for (const [s, o] of [[a, b], [b, a]] as const)
      if (s && s.state === S.Intact && o?.state === S.Loose && force > 170 + s.vol * 120) {
        const v = o.body.linvel();
        this.release(s);
        const k = 0.3 * Math.min(1, o.vol / s.vol);
        this.impulse(s, v.x * k, v.y * k * 0.3, v.z * k, 2);
      }
    if (!a !== !b) { const st = (a ?? b)!; if (st.state === S.Loose) this.hooks.struck(a ? h2 : h1, st, force); }
    const m = a?.state === S.Loose ? a : b?.state === S.Loose ? b : undefined;
    if (m && this.dustBudget > 0 && force > 260) {
      this.dustBudget--;
      this.hooks.dust(tmp.set(m.pos.x, m.pos.y - m.size.y * 0.4, m.pos.z), Math.min(1.5, 0.45 + force / 1400), 2);
      this.hooks.thud(m.pos, Math.min(1, force / 1800));
    }
  }

  update(dt: number) {
    this.now += dt;
    this.dustBudget = Math.min(10, this.dustBudget + dt * 70);
    this.structs.forEach((st, i) => { if (st.dirty && !this.mending && this.now > st.dirty) { st.dirty = 0; this.solve(i); } });
    if (this.releases.length) {
      this.releases = this.releases.filter((s) => {
        if (s.state !== S.Intact) return false;
        if (this.now < s.release) return true;
        this.release(s);
        this.impulse(s, (Math.random() - 0.5) * 0.7, 0, (Math.random() - 0.5) * 0.7, 0.8);
        return false;
      });
    }
    let mending = false;
    const step = (s: Stone) => {
      if (s.state === S.Gone) return;
      let dirty = false, sc = 1;
      const hot = s.glow.r + s.glow.g + s.glow.b;
      if (hot > 0) {
        if (!s.dissRate && s.state !== S.Mending) s.glow.multiplyScalar(Math.exp(-dt * 1.5));
        if (hot < 0.02) s.glow.setRGB(0, 0, 0);
        dirty = true;
      }
      if (s.dissRate) {
        s.diss += s.dissRate * dt;
        dirty = true;
        if (s.diss >= 0.9) { this.remove(s); return; }
      }
      if (s.state === S.Loose && !s.body.isSleeping()) {
        const p = s.body.translation(), r = s.body.rotation();
        s.pos.set(p.x, p.y, p.z); s.q.set(r.x, r.y, r.z, r.w);
        dirty = true;
        if (p.y < -95) { this.remove(s); return; }
      } else if (s.state === S.Mending) {
        mending = true; dirty = true;
        s.mt += dt / 0.95;
        const t = THREE.MathUtils.clamp(s.mt, 0, 1), e = 1 - Math.pow(1 - t, 3);
        s.pos.lerpVectors(s.mp, s.home, e);
        s.pos.y += Math.sin(t * Math.PI) * 1.5;
        s.q.slerpQuaternions(s.mq, s.homeQ, e);
        if (!s.ms) sc = Math.max(0.001, Math.min(1, t * 1.6));
        if (t >= 1) {
          s.pos.copy(s.home); s.q.copy(s.homeQ);
          s.state = S.Intact;
          if (s.kind === 'crystal' && s.grounded) s.win = 1;
          s.body.setBodyType(this.R.RigidBodyType.Fixed, false);
          s.body.setTranslation(s.home, false); s.body.setRotation(s.homeQ, false);
          s.body.setEnabled(true);
          this.hooks.chips(s.pos, 1, 2);
        }
      }
      if (dirty) this.write(s, sc);
    };
    for (const s of this.stones) step(s);
    for (const f of this.frags.slice()) {
      // settle old rubble back into the earth so the budget stays free
      if (!f.dissRate && this.now - f.born > 16 + (f.id % 9) && f.vol < 1) f.dissRate = 0.9;
      step(f);
    }
    this.stepRetiring(dt);
    if (this.mending && !mending) this.mending = false;
    for (const k in this.batches) this.batches[k as Kind].line.visible = this.outlines;
  }
}
