import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Pipeline } from '../render/Pipeline';
import { Sky } from '../render/Sky';
import { SUN, U } from '../render/shared';
import { SPAWN, ZONES, Scorch, Terrain, heightAt, onIsland } from '../world/Terrain';
import { FarIslands, Grass, buildForest, mountains } from '../world/Foliage';
import { buildRuins } from '../world/Ruins';
import { Destruction, G, S, type BlastOpts, type Stone } from '../world/Destruction';
import { Particles, ambientMotes } from '../vfx/Particles';
import { Effects } from '../vfx/Effects';
import { Monsters, type Monster } from '../monsters/Monsters';
import { Hero } from '../hero/Hero';
import { SPELLS } from '../spells/spells';
import { Input } from './Input';
import { Player } from './Player';
import { Sfx } from './audio';
import { getHud, setHud, type Quality } from '../ui/store';

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));
/** half-width in metres of the shadowed area, which travels with the hero */
const SHADOW = 58;
const DUST = new THREE.Color(0.86, 0.78, 0.68), CHIP = new THREE.Color(0.66, 0.58, 0.5);
/**
 * Camera clearance. radius: the lens ball swept along the boom. roomy: a camera at least this far from the
 * hero's head needs no help. shoulders: where the camera may sit (1 the usual right shoulder, 0 behind, -1 left)
 * when rubble blocks it. raises: how high the boom may crane over rubble piled behind the hero.
 * hide: closer than this the hero is hidden, so the lens never sits inside them. thin, stuck: the fallback
 * ball's radius, and the travel below which the full ball counts as stuck where it starts. bodyGap: how
 * close to the hero's chest a stone may be before it counts as hiding them. cone: how far off the view axis
 * (radians) the hero may be and still count as in frame.
 */
const CAM = { radius: 0.4, roomy: 1.8, shoulders: [1, 0, -1], raises: [1.2, 2.4, 3.6], hide: 0.75, thin: 0.06, stuck: 0.02, bodyGap: 0.45, cone: 0.6 };
const NO_TURN = { x: 0, y: 0, z: 0, w: 1 }, tmpV = new THREE.Vector3();

export class Game {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(58, 1, 0.12, 4000);
  parts = new Particles(); fx!: Effects; dest!: Destruction; mobs!: Monsters; hero!: Hero; player!: Player; scorch = new Scorch(); sfx = new Sfx(); input: Input;
  aim = { point: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1) };
  /** last frame's CPU cost split, for profiling */
  stats = { physics: 0, logic: 0, render: 0 };
  private r: THREE.WebGLRenderer; private pipe: Pipeline; private world!: RAPIER.World; private events!: RAPIER.EventQueue;
  private sky!: Sky; private far!: FarIslands; private grass!: Grass; private sun!: THREE.DirectionalLight; private motes!: THREE.Mesh;
  private yaw = 0; private pitch = -0.04; private dist = 5.4; private side = 0.85; private lift = 0; private fov = 58; private camPos = new THREE.Vector3(); private look = new THREE.Vector3(SPAWN.x, heightAt(SPAWN.x, SPAWN.z) + 1.5, SPAWN.z);
  private actors: ((dt: number) => boolean)[] = [];
  private stop = 0; private shake = 0; private dimT = 0; private dimV = 0; private speedT = 0; private speedV = 0; private invT = 0; private rip = 0; private heatP = new THREE.Vector3(); private heatR = 1; private heatT = 0;
  private castT = 0; private castMax = 1; private castKind = 0; private focus = false; private lockS = -1; private lockStone: Stone | null = null; private lockM: Monster | null = null;
  private mp = 100; private cd = SPELLS.map(() => 0); private sel = 0; private combo_ = 0; private comboT = 0; private best = 0; private deny = 0;
  private pushI = 0; private hudT = 0; private last = 0; private playing = false; private titleT = 0; private step_ = 0;
  private fpsAcc = 0; private fpsN = 0; private scale = 1; private quality: Quality = 'high'; private slowT = 0; private fastT = 0;
  private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  /** camera clearance: the boom is swept with this ball, so the lens never sits inside masonry */
  private lens!: RAPIER.Ball; private thin!: RAPIER.Ball; private crane = 0; private shoulder = 1; private tilt = 0; private boom = 5; private squeezed = false;

  constructor(private canvas: HTMLCanvasElement) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.r.outputColorSpace = THREE.LinearSRGBColorSpace; // the composite pass encodes sRGB itself
    this.r.toneMapping = THREE.NoToneMapping;
    this.r.shadowMap.enabled = true;
    this.r.shadowMap.type = THREE.PCFShadowMap;
    this.r.info.autoReset = false;
    this.pipe = new Pipeline(this.r);
    this.input = new Input(canvas);
  }

  async init() {
    await RAPIER.init();
    const w = (this.world = new RAPIER.World({ x: 0, y: -21, z: 0 }));
    this.events = new RAPIER.EventQueue(true);
    this.lens = new RAPIER.Ball(CAM.radius); this.thin = new RAPIER.Ball(CAM.thin);
    const { scene } = this;

    this.sun = new THREE.DirectionalLight('#ffe9c8', 3.45);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -SHADOW; sc.right = SHADOW; sc.top = SHADOW; sc.bottom = -SHADOW; sc.near = 10; sc.far = 260;
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.06;
        scene.add(this.sun, this.sun.target, new THREE.HemisphereLight('#b4c6dc', '#a8946c', 2.15));

    this.sky = new Sky(this.r);
    const terrain = new Terrain();
    w.createCollider(RAPIER.ColliderDesc.trimesh(terrain.vertices, terrain.indices).setFriction(0.9).setCollisionGroups(G.ground));
    this.grass = new Grass();
    this.far = new FarIslands(scene);
    this.motes = ambientMotes();
    scene.add(this.sky.group, mountains(), terrain.mesh, this.grass.mesh, this.motes);
    for (const t of buildForest(scene)) w.createCollider(RAPIER.ColliderDesc.cylinder(2.6, t.r).setTranslation(t.x, heightAt(t.x, t.z) + 2.4, t.z).setCollisionGroups(G.ground));

    this.fx = new Effects();
    scene.add(this.parts.group, this.fx.group);
    this.dest = new Destruction(RAPIER, w, buildRuins(), {
      dust: (p, size, n) => this.parts.smoke({ p, n, color: DUST, spread: size * 0.5, speed: 2.4, up: 1.2, life: 1.3, size: size * 0.75 }),
      chips: (p, n, sp) => this.parts.chips({ p, n, color: CHIP, speed: sp, up: sp * 0.4, spread: 0.4 }),
      motes: (p, s, c, n) => { for (let i = 0; i < n; i++) this.parts.glow({ p: new THREE.Vector3().randomDirection().multiply(s).multiplyScalar(0.5).add(p), color: c, up: 3.2, speed: 0.9, life: 1.3, size: 0.12, type: i % 4 ? 0 : 2, delay: 0.35 }); },
      thud: (_p, v) => this.sfx.play('thud', v),
      toppled: (n) => this.combo(n),
      struck: (c, st, f) => this.mobs?.struck(c, st, f),
    });
    scene.add(this.dest.group);
    this.hero = new Hero();
    scene.add(this.hero.root, this.hero.extras);
    this.player = new Player(RAPIER, w);
    this.player.onLand = (v) => { this.parts.smoke({ p: this.player.pos, n: 5, color: DUST, speed: 3, life: 0.7, size: 0.35 }); this.trauma(Math.min(0.2, v * 0.008)); };
    this.player.onDash = () => { this.sfx.play('dash'); this.speed(0.6, 0.25); this.streaks(new THREE.Vector3(this.player.vel.x, 0, this.player.vel.z), 5, new THREE.Color(0.5, 1.5, 2.8), 4.5, 0.3, 0); };
    this.player.onFall = () => { this.arrive(); };

    this.mobs = new Monsters(this, RAPIER, w);
    scene.add(this.mobs.group);

    const touch = matchMedia('(pointer: coarse)').matches;
    setHud({ total: this.dest.total, foes: this.mobs.total, touch });
    this.setQuality(touch ? 'performance' : 'high');
    addEventListener('resize', () => this.resize());
    // warm every shader, including pooled effects, so the first cast never hitches
    this.fx.group.children.forEach((c) => (c.visible = true));
    this.tick(1 / 60);
    this.r.compile(scene, this.camera);
    this.render();
    this.fx.group.children.forEach((c) => { if (c instanceof THREE.Mesh) c.visible = false; });
    setHud({ phase: 'title' });
  }

  start() {
    this.playing = true; this.input.active = true; this.yaw = 0; this.pitch = -0.03;
    this.sfx.unlock(); this.input.capture();
    setHud({ phase: 'play' });
    this.arrive();
  }
  private arrive() {
    const p = this.player.pos.clone(); p.y = heightAt(p.x, p.z) + 0.08;
    const c = new THREE.Color(2.6, 1.7, 0.45);
    this.fx.sigil(p, 2.6, c, 1.5); this.fx.flare(p, 5, c, 0.5);
    this.parts.glow({ p, n: 60, color: c, spread: 1.6, v: new THREE.Vector3(0, 5, 0), type: 1, life: 1, size: 0.1, drag: 1 });
  }

  // -------------------------------------------------------------- quality
  setQuality(q: Quality) {
    this.quality = q; this.scale = 1;
    const hi = q === 'high';
    this.pipe.samples = hi ? 4 : 0; this.pipe.raysOn = this.pipe.aoOn = hi;
    this.grass.setDensity(hi ? 1 : 0.34);
    this.parts.density = hi ? 1 : 0.55;
    this.dest.maxFrags = hi ? 420 : 170;
    this.motes.visible = hi;
    const s = hi ? 3072 : 1536;
    this.sun.shadow.mapSize.set(s, s); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null;
    this.resize();
    setHud({ quality: q });
  }
  private resize() {
    const cap = this.quality === 'high' ? 1.6 : 1;
    this.r.setPixelRatio(Math.min(devicePixelRatio, cap) * this.scale);
    this.r.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    this.pipe.resize();
  }
  /** Drops internal resolution under sustained load and climbs back when there's headroom. */
  private adapt(dt: number) {
    if (document.hidden || dt > 0.25) return;
    this.slowT = dt > 1 / 50 ? this.slowT + dt : Math.max(0, this.slowT - dt * 2);
    this.fastT = dt < 1 / 57 ? this.fastT + dt : 0;
    if (this.slowT > 1.2 && this.scale > 0.55) { this.scale = Math.max(0.55, this.scale - 0.12); this.slowT = 0; this.fastT = -20; this.resize(); }
    else if (this.fastT > 8 && this.scale < 1) { this.scale = Math.min(1, this.scale + 0.08); this.fastT = 0; this.resize(); }
  }

  // -------------------------------------------------------------- API used by spells
  /** One explosion for masonry and monsters alike. `dmg` is what a foe at the centre loses. */
  blast(c: THREE.Vector3, r: number, power: number, dmg: number, o: BlastOpts = {}) { this.mobs.blast(c, r, power, dmg, o.up ?? 0.4, o.glow); return this.dest.blast(c, r, power, o); }
  get awake() { return this.playing; }
  gain(mp: number) { this.mp = Math.min(100, this.mp + mp); }
  /** A monster's blow: one shove, a little lost mana, then a grace period. Casting is never interrupted. */
  struck(d: THREE.Vector3, v: number) {
    if (!this.player.shove(d, v)) return;
    this.mp = Math.max(0, this.mp - 8); this.trauma(0.45); this.flash(0.22, new THREE.Color(0.8, 0.08, 0.06)); this.sfx.play('hurt');
    this.parts.glow({ p: this.chest(), n: 18, color: new THREE.Color(3, 0.5, 0.3), speed: 6, type: 1, life: 0.35, size: 0.12 });
  }
  run(f: (dt: number) => boolean) { this.actors.push(f); }
  pose(t: number, kind: number) { this.castT = this.castMax = t; this.castKind = kind; }
  hitstop(t: number) { this.stop = Math.max(this.stop, t); }
  trauma(v: number) { this.shake = Math.min(1, this.shake + v * (this.reduced ? 0.25 : 1)); }
  flash(v: number, c: THREE.Color) { const f = this.pipe.fx; v *= this.reduced ? 0.2 : 1; if (v > f.flash) { f.flash = v; f.flashColor.copy(c); } }
  invert(t: number) { if (!this.reduced) this.invT = t; }
  dimTo(v: number, t: number) { this.dimV = v; this.dimT = t; }
  speed(v: number, t: number) { if (!this.reduced) { this.speedV = v; this.speedT = t; } }
  ripple(p: THREE.Vector3, k: number) {
    const v = p.clone().project(this.camera);
    if (v.z < 1 && Math.abs(v.x) < 1.6) { this.pipe.fx.ripple.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, 0.02, k); this.rip = k; }
  }
  /** air shimmer around a world point for t seconds */
  heat(p: THREE.Vector3, r: number, t: number) { this.heatP.copy(p); this.heatR = r; this.heatT = t; }
  push(p: THREE.Vector3, k: number) { const v = U.uPush.value[this.pushI++ % 4]; v.set(p.x, p.y, p.z, Math.min(1.2, k)); }
  /** Clean speed lines trailing the hero, flat ribbons that face the camera. */
  streaks(dir: THREE.Vector3, n: number, col: THREE.Color, len: number, dur: number, ob = 1) {
    if (dir.lengthSq() < 0.01) dir = this.flatAim();
    const d = dir.clone().normalize(), side = new THREE.Vector3(-d.z, 0, d.x);
    for (let i = 0; i < n; i++) {
      const u = (i / Math.max(1, n - 1) - 0.5) * 1.7, p = this.chest().addScaledVector(side, u).add(new THREE.Vector3(0, ((i * 0.618) % 1) * 1.5 - 1, 0)).addScaledVector(d, len * (0.1 + 0.25 * ((i * 0.37) % 1)));
      const toCam = this.camera.position.clone().sub(p);
      this.fx.cut(p, d, new THREE.Vector3().crossVectors(toCam, d).normalize(), len * (0.7 + ((i * 0.53) % 1) * 0.6), 0.035 + 0.03 * ((i * 0.71) % 1), col, dur, ob);
    }
  }
  root(t: number) { this.player.rooted = t; }
  chest() { return new THREE.Vector3(this.player.pos.x, this.player.pos.y + 1.3, this.player.pos.z); }
  flatAim() { return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  groundY(p: THREE.Vector3) { return onIsland(p.x, p.z) ? heightAt(p.x, p.z) : -100; }
  combo(n: number) { if (n) { this.combo_ += n; this.best = Math.max(this.best, this.combo_); } if (this.combo_) this.comboT = 2.6; }
  private rc(o: THREE.Vector3, d: THREE.Vector3, len: number, groups: number) {
    this.ray.origin = o; const l = d.length() || 1; this.ray.dir = { x: d.x / l, y: d.y / l, z: d.z / l };
    const h = this.world.castRay(this.ray, len, true, undefined, groups, this.player?.col);
    return h ? new THREE.Vector3(o.x + this.ray.dir.x * h.timeOfImpact, o.y + this.ray.dir.y * h.timeOfImpact, o.z + this.ray.dir.z * h.timeOfImpact) : null;
  }
  cast(o: THREE.Vector3, d: THREE.Vector3, len: number) { return this.rc(o, d, len, G.aim); }
  /** masonry and earth only */
  castWorld(o: THREE.Vector3, d: THREE.Vector3, len: number) { return this.rc(o, d, len, G.walk); }
  castGround(o: THREE.Vector3, d: THREE.Vector3, len: number) { return this.rc(o, d, len, (8 << 16) | 2); }
  castDown(x: number, z: number, y: number) { return this.rc(new THREE.Vector3(x, y, z), new THREE.Vector3(0, -1, 0), y + 40, (8 << 16) | 3) ?? (onIsland(x, z, 0) && heightAt(x, z) < y ? new THREE.Vector3(x, heightAt(x, z), z) : null); }

  select(i: number) { if (i === this.sel) return; this.sel = i; this.sfx.play('pick'); this.hudT = 0; }
  tryCast() {
    const s = SPELLS[this.sel];
    if (this.cd[this.sel] > 0 || this.mp < s.mp) { this.deny++; this.sfx.play('deny'); return false; }
    this.mp -= s.mp; this.cd[this.sel] = s.cd;
    s.cast(this);
    return true;
  }
  rebuild() {
    const foes = this.mobs.respawn(), ruins = this.dest.rebuild();
    if (!foes && !ruins) return;
    this.lockM = null; this.lockS = -1;
    this.sfx.play('mend'); this.scorch.heal(); this.combo_ = 0; this.comboT = 0; this.lockStone = null;
    const c = new THREE.Color(0.3, 1.4, 2.2);
    const p = this.player.pos;
    this.fx.sigil(new THREE.Vector3(p.x, p.y + 0.08, p.z), 5, c, 1.6); this.fx.ring(new THREE.Vector3(p.x, p.y + 0.2, p.z), 40, c, 1.4);
    for (const z of ZONES) this.parts.glow({ p: new THREE.Vector3(z.x, heightAt(z.x, z.z) + 2, z.z), n: 90, color: c, spread: z.r * 0.6, v: new THREE.Vector3(0, 4, 0), speed: 1, life: 2, size: 0.18, drag: 0.4, delay: 0.8 });
    this.run(() => {
      if (this.dest.mending) return true;
      // stones that re-formed around the player push them back to the path
      const p = this.chest();
      if (this.dest.stones.some((s) => Math.abs(s.pos.y - p.y) < s.size.y / 2 + 0.8 && Math.hypot(s.pos.x - p.x, s.pos.z - p.z) < Math.min(s.size.x, s.size.z) / 2 + 0.25)) { this.player.respawn(); this.arrive(); }
      return false;
    });
  }

  // -------------------------------------------------------------- focus / lock-on
  private toggleFocus() {
    if (this.focus) { this.focus = false; this.lockS = -1; this.lockStone = this.lockM = null; return; }
    this.focus = true;
    const d = this.camera.getWorldDirection(new THREE.Vector3()), v = new THREE.Vector3();
    let best = 0.8;
    this.lockS = -1; this.lockM = null;
    // foes first, then ruins
    for (const m of this.mobs.all) {
      if (!m.alive) continue;
      m.center(v).sub(this.camera.position); const l = v.length(), s = v.dot(d) / l - l * 0.0022;
      if (l < 75 && s > best) { best = s; this.lockM = m; }
    }
    if (this.lockM) return;
    best = 0.72;
    this.dest.structs.forEach((st, i) => {
      if (st.def.loose || this.dest.integrity(i) < 0.12) return;
      const h = 5;
      v.set(st.def.x, (st.def.y ?? 0) + h, st.def.z).sub(this.camera.position); const l = v.length(), s = v.dot(d) / l - l * 0.0012;
      if (s > best) { best = s; this.lockS = i; }
    });
  }
  private lockPoint(): THREE.Vector3 | null {
    if (this.lockM) { if (this.lockM.alive) return this.lockM.center(); this.lockM = null; this.focus = false; }
    if (this.lockS < 0) return null;
    if (!this.lockStone || this.lockStone.state !== S.Intact || this.lockStone.dissRate) {
      const st = this.dest.structs[this.lockS], up = st.stones.filter((s) => s.state === S.Intact && !s.dissRate);
      if (up.length < st.total * 0.08) { this.lockS = -1; this.lockStone = null; return null; }
      const c = up.reduce((a, s) => a.add(s.pos), new THREE.Vector3()).divideScalar(up.length);
      this.lockStone = up.reduce((a, b) => (a.pos.distanceToSquared(c) < b.pos.distanceToSquared(c) ? a : b));
    }
    return this.lockStone.pos;
  }

  // -------------------------------------------------------------- frame
  frame = (now: number) => {
    requestAnimationFrame(this.frame);
    const dt = Math.min((now - this.last) / 1000, 0.5);
    this.last = now;
    if (dt <= 0) return;
    this.adapt(dt);
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc > 0.5) { setHud({ fps: Math.round(this.fpsN / this.fpsAcc) }); this.fpsAcc = this.fpsN = 0; }
    this.tick(Math.min(dt, 0.066));
    this.render();
  };

  tick(real: number) {
    const t0 = performance.now(), inp = this.input;
    let ts = 1;
    if (this.stop > 0) { this.stop -= real; ts = 0.04; }
    const dt = real * ts;
    U.uTime.value += dt;
    const t = U.uTime.value;

    // --- look
    const sens = (this.focus ? 0.0014 : 0.0021);
    this.yaw -= inp.dx * sens; this.pitch -= inp.dy * sens;
    if (inp.lockFailed && !inp.locked && this.playing) {
      const e = (v: number) => Math.sign(v) * Math.max(0, Math.abs(v) - 0.72) / 0.28;
      this.yaw -= e(inp.edge.x) * 2.4 * real; this.pitch -= e(inp.edge.y) * 1.1 * real;
    }
    if (inp.focusTap) this.toggleFocus();
    const lp = this.focus ? this.lockPoint() : null;
    if (lp) {
      const d = lp.clone().sub(this.camPos), wy = Math.atan2(-d.x, -d.z), wp = Math.atan2(d.y, Math.hypot(d.x, d.z));
      let e = (wy - this.yaw) % (Math.PI * 2); if (e > Math.PI) e -= Math.PI * 2; if (e < -Math.PI) e += Math.PI * 2;
      const k = 1 - Math.exp(-7 * real);
      this.yaw += e * k; this.pitch += (wp - this.pitch) * k;
    }
    this.pitch = THREE.MathUtils.clamp(this.pitch, -1.15, 1.05);

    // --- intents
    if (this.playing) {
      if (inp.select >= 0) { if (inp.select === this.sel) inp.cast = true; else this.select(inp.select); }
      if (inp.wheel) this.select((this.sel + Math.sign(inp.wheel) + 6) % 6);
      if (inp.rebuild) this.rebuild();
    }
    const K = inp.keys, mx = (K.has('KeyD') || K.has('ArrowRight') ? 1 : 0) - (K.has('KeyA') || K.has('ArrowLeft') ? 1 : 0) + inp.stick.x, mz = (K.has('KeyS') || K.has('ArrowDown') ? 1 : 0) - (K.has('KeyW') || K.has('ArrowUp') ? 1 : 0) + inp.stick.y;
    const move = new THREE.Vector3(mx * Math.cos(this.yaw) + mz * Math.sin(this.yaw), 0, -mx * Math.sin(this.yaw) + mz * Math.cos(this.yaw));
    if (move.lengthSq() > 1) move.normalize();

    this.castT -= dt;
    const face = this.castT > 0 ? Math.atan2(-Math.sin(this.yaw), -Math.cos(this.yaw)) : null;

    // --- simulate
    const pt = performance.now();
    if (dt > 1e-4) {
      const n = Math.max(1, Math.ceil(dt / (1 / 42)));
      for (let i = 0; i < n; i++) {
        const h = dt / n;
        this.player.update(h, move, inp.jump && !i, inp.dash && !i, K.has('ShiftLeft') || K.has('ShiftRight') || inp.sprint, face);
        this.world.timestep = h;
        this.world.step(this.events);
        this.events.drainContactForceEvents((e) => this.dest.onImpact(e.collider1(), e.collider2(), e.totalForceMagnitude() * Math.min(1, h * 60)));
      }
    }
    const pe = performance.now();
    if (inp.cast && this.playing) this.tryCast();
    for (let i = this.actors.length - 1; i >= 0; i--) if (!this.actors[i](dt)) this.actors.splice(i, 1);
    if (dt > 1e-4) this.mobs.update(dt);
    this.dest.update(dt);
    this.scorch.update(dt);

    // --- hero
    const pl = this.player, sp = Math.hypot(pl.vel.x, pl.vel.z);
    this.hero.root.position.copy(pl.pos); this.hero.root.rotation.y = pl.yaw;
    this.hero.update(dt, t, { speed: sp, grounded: pl.grounded, vy: pl.vel.y, dash: pl.dash, cast: this.castT > 0 ? this.castT / this.castMax : 0, castKind: this.castKind, aimPitch: this.pitch, focus: this.focus ? 1 : 0 });
    if (pl.grounded && sp > 5) { this.step_ += sp * dt; if (this.step_ > 2.3) { this.step_ = 0; this.parts.smoke({ p: pl.pos, n: 1, color: DUST, speed: 0.6, life: 0.6, size: 0.2 }); } }
    U.uPlayer.value.copy(pl.pos);

    this.updateCamera(real, sp);
    this.updateAim();
    this.fx.update(dt); this.parts.flush();
    for (const p of U.uPush.value) p.w *= Math.exp(-dt * 3.2);

    // --- resources
    this.mp = Math.min(100, this.mp + dt * 13); this.cd = this.cd.map((c) => Math.max(0, c - dt));
    if (this.comboT > 0 && (this.comboT -= dt) <= 0) this.combo_ = 0;
    const f = this.pipe.fx;
    f.flash = Math.max(0, f.flash - real * 3.6);
    f.invert = this.invT > 0 ? 1 : 0; this.invT -= real;
    f.dim = damp(f.dim, this.dimT > 0 ? this.dimV : 0, 6, real); this.dimT -= dt;
    f.speed = damp(f.speed, this.speedT > 0 ? this.speedV : 0, 14, real); this.speedT -= real;
    f.chroma = this.shake * this.shake * 0.22 + f.speed * 0.16;
    f.ripple.z += real * 1.5; this.rip *= Math.exp(-real * 5); f.ripple.w = this.rip;
    this.heatT -= dt;
    const hv = this.heatP.clone().applyMatrix4(this.camera.matrixWorldInverse), hz = Math.max(1, -hv.z);
    f.heat.w = damp(f.heat.w, this.heatT > 0 && hv.z < -1 ? 1 : 0, 5, real);
    if (hv.z < -1) { hv.applyMatrix4(this.camera.projectionMatrix); f.heat.x = hv.x * 0.5 + 0.5; f.heat.y = hv.y * 0.5 + 0.5; f.heat.z = Math.min(1.2, (this.heatR / hz) * 0.9); }
    this.shake = Math.max(0, this.shake - real * 1.5);

    this.followSun();
    this.sky.update(this.camera.position, t); this.far.update(t);
    if ((this.hudT -= real) <= 0) { this.hudT = 0.05; this.pushHud(lp); }
    inp.endFrame();
    this.stats.physics = pe - pt; this.stats.logic = performance.now() - t0 - this.stats.physics;
  }

  /** Keeps the shadow map and the grass carpet ahead of the camera; whole-texel steps stop the shadows from shimmering. */
  private followSun() {
    const c = this.camera.position, p = c, f = this.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize(), z = SUN, x = new THREE.Vector3(z.z, 0, -z.x).normalize(), y = new THREE.Vector3().crossVectors(z, x);
    const o = new THREE.Vector3(p.x + f.x * SHADOW * 0.62, 2, p.z + f.z * SHADOW * 0.62), tx = (2 * SHADOW) / this.sun.shadow.mapSize.x, snap = (v: number) => Math.round(v / tx) * tx;
    const a = snap(o.dot(x)), b = snap(o.dot(y)), d = o.dot(z);
    this.sun.target.position.set(0, 0, 0).addScaledVector(x, a).addScaledVector(y, b).addScaledVector(z, d);
    this.sun.position.copy(this.sun.target.position).addScaledVector(z, 130);
    this.sun.target.updateMatrixWorld();
    U.uGrass.value.set(c.x + f.x * 27, c.z + f.z * 27);
  }

  private updateCamera(dt: number, sp: number) {
    const c = this.camera, p = this.player.pos;
    const casting = this.castT > 0, want = this.playing ? (this.focus ? 3.4 : casting ? 2.6 : 3.3 + 1.3 * this.player.sprint) : 5;
    this.dist = damp(this.dist, want, 6, dt);
    if (!this.playing) { this.titleT += dt; this.yaw = 0.06 + Math.sin(this.titleT * 0.13) * 0.14; this.pitch = 0.035; }
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.look.x = damp(this.look.x, p.x, 20, dt); this.look.z = damp(this.look.z, p.z, 20, dt); this.look.y = damp(this.look.y, p.y + 1.55, this.player.grounded ? 11 : 16, dt);
    if (this.look.distanceTo(p) > 9) this.look.set(p.x, p.y + 1.55, p.z);
    // over-the-shoulder framing: the hero stays in the left third, further out while casting, so the reticle is always clear
    const room = THREE.MathUtils.clamp(c.aspect / 1.5, 0.42, 1);
    this.side = damp(this.side, !this.playing ? 1.7 : (casting ? (this.focus ? 1.1 : 1.02) : 0.92) * room, casting ? 11 : 5, dt); this.lift = damp(this.lift, casting ? 0.1 : 0, 7, dt);
    // the lens ball is swept from the hero's head out to the shoulder, then back along the boom, so neither
    // masonry nor large rubble can sit between camera and hero; if rubble behind leaves too little room,
    // the shoulder swaps to the centre or the other side first, and only then does the boom crane up and tilt
    // down, to keep the hero in frame
    const head = this.look.clone().setY(this.look.y + this.lift), chest = this.chest();
    const back = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), -Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    const frame = (raise: number, shoulder: number) => {
      const piv = head.clone().addScaledVector(right, this.side * shoulder).setY(head.y + raise), out = piv.clone().sub(head), reach = out.length();
      this.squeezed = false;
      if (reach > 1e-3) piv.copy(head).addScaledVector(out, this.sweep(head, out, reach) / reach);
      const d = this.sweep(piv, back, this.dist), cam = piv.clone().addScaledVector(back, d), gap = cam.distanceTo(head);
      // how well this spot shows the hero: body in sight, only the head, or neither (behind a stone, or too far
      // to the side of the lens to be in frame); a spot only the thin ball could reach hugs a stone's skin
      const toHead = head.clone().sub(cam), framed = gap >= CAM.hide && toHead.angleTo(tmpV.copy(back).negate()) - Math.atan2(raise, Math.max(1, gap)) < CAM.cone;
      const body = chest.clone().sub(cam), bodySeen = framed && this.clearTo(cam, body, body.length() - CAM.bodyGap), headSeen = framed && this.clearTo(cam, toHead, gap - CAM.bodyGap);
      const penalty = (bodySeen ? 0 : headSeen ? 0.5 : 1) + (this.squeezed ? 0.5 : 0);
      return { piv, d, gap, score: gap - penalty * CAM.roomy };
    };
    let raiseTo = 0, shoulderTo = 1;
    const usual = frame(0, 1);
    if (usual.score < CAM.roomy) {
      let best = usual.score;
      for (const r of [0, ...CAM.raises]) {
        for (const s of CAM.shoulders) { const g = frame(r, s).score; if (g > best + 0.2) { best = g; raiseTo = r; shoulderTo = s; } if (g >= CAM.roomy) break; }
        if (best >= CAM.roomy) break;
      }
    }
    this.crane = damp(this.crane, raiseTo, raiseTo > this.crane ? 9 : 2.5, dt);
    this.shoulder = damp(this.shoulder, shoulderTo, 6, dt);
    const raised = this.crane < 0.02 ? 0 : this.crane, f = frame(raised, this.shoulder);
    // pull in at once when something lands on the boom, ease back out once it clears
    this.boom = f.d < this.boom ? f.d : damp(this.boom, f.d, 4, dt);
    this.camPos.copy(f.piv).addScaledVector(back, this.boom);
    const gy = this.groundY(this.camPos) + 0.35;
    if (this.camPos.y < gy) this.camPos.y = gy;
    const d = this.camPos.distanceTo(head);
    // a craned camera looks down by exactly as much as it rose, so the hero keeps their usual place in frame
    const flat = Math.max(0.5, Math.hypot(this.camPos.x - head.x, this.camPos.z - head.z)), above = this.camPos.y - head.y;
    this.tilt = raised ? Math.atan2(above, flat) - Math.atan2(above - raised, flat) : 0;
    c.position.copy(this.camPos);
    c.quaternion.setFromEuler(new THREE.Euler(this.pitch - this.tilt, this.yaw, 0, 'YXZ'));
    const s = this.shake * this.shake, t = performance.now() * 0.001;
    c.rotateX(Math.sin(t * 61) * s * 0.035); c.rotateY(Math.sin(t * 53 + 1) * s * 0.035); c.rotateZ(Math.sin(t * 47 + 2) * s * 0.03);
    this.fov = damp(this.fov, (this.focus ? 44 : 60) + Math.min(9, Math.max(0, sp - 9)) * 0.75 + this.pipe.fx.speed * 6, 9, dt);
    if (Math.abs(c.fov - this.fov) > 0.01) { c.fov = this.fov; c.updateProjectionMatrix(); }
    c.updateMatrixWorld();
    this.hero.setVisible(d > CAM.hide);
  }

  /** True when nothing that blocks the view lies within len of o along d. */
  private clearTo(o: THREE.Vector3, d: THREE.Vector3, len: number) {
    if (len <= 0) return true;
    this.ray.origin = o; const l = d.length() || 1; this.ray.dir = { x: d.x / l, y: d.y / l, z: d.z / l };
    return !this.world.castRay(this.ray, len, true, undefined, (8 << 16) | 7, this.player?.col, undefined, (c) => this.dest.blocksView(c));
  }

  /**
   * How far the lens ball can travel from o along d (up to len) before touching masonry, earth or large rubble.
   * Rubble resting against the hero can already touch the full ball at the head; then a thin ball finds the way out.
   */
  private sweep(o: THREE.Vector3, d: THREE.Vector3, len: number) {
    const l = d.length() || 1, v = { x: d.x / l, y: d.y / l, z: d.z / l };
    const cast = (b: RAPIER.Ball) => this.world.castShape(o, NO_TURN, v, b, 0, len, false, undefined, (8 << 16) | 7, this.player?.col, undefined, (c) => this.dest.blocksView(c))?.time_of_impact ?? len;
    const k = cast(this.lens);
    if (k > CAM.stuck) return k;
    this.squeezed = true;
    return Math.max(k, cast(this.thin));
  }

  private updateAim() {
    // the reticle follows the view, which tilts down while the camera cranes over rubble
    const pe = this.pitch - this.tilt;
    const d = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(pe), Math.sin(pe), -Math.cos(this.yaw) * Math.cos(pe));
    this.aim.dir.copy(d);
    // begin past the hero so stones beside the camera are never targeted
    const o = this.camPos.clone().addScaledVector(d, this.chest().sub(this.camPos).dot(d) + 0.6);
    this.aim.point.copy(this.rc(o, d, 170, G.aim) ?? o.addScaledVector(d, 70));
  }

  private pushHud(lp: THREE.Vector3 | null) {
    let lock = null;
    if (lp && (this.lockS >= 0 || this.lockM)) {
      const v = lp.clone().project(this.camera);
      lock = { x: v.x * 0.5 + 0.5, y: 0.5 - v.y * 0.5, name: this.lockM ? this.lockM.s.name : this.dest.structs[this.lockS].def.name, left: this.lockM ? Math.max(0, this.lockM.hp / this.lockM.s.hp) : this.dest.integrity(this.lockS) };
    }
    setHud({
      mp: this.mp, sel: this.sel, cd: this.cd.map((c, i) => c / SPELLS[i].cd), felled: this.dest.felled, slain: this.mobs.defeated, combo: this.combo_, comboLeft: Math.max(0, this.comboT / 2.6), best: this.best,
      lock, focus: this.focus, deny: this.deny, mending: this.dest.mending,
    });
  }
  toggleMute() { this.sfx.setMuted(!this.sfx.muted); setHud({ muted: this.sfx.muted }); }
  toggleQuality() { this.setQuality(getHud().quality === 'high' ? 'performance' : 'high'); }
  toggleHelp() { setHud({ help: !getHud().help }); }

  render() {
    const t = performance.now();
    this.r.info.reset();
    this.pipe.render(this.scene, this.camera, U.uTime.value);
    this.stats.render = performance.now() - t;
  }
  get drawInfo() { return this.r.info.render; }
}
