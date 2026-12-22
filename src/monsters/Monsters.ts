import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Game } from '../game/Game';
import { NOISE, U, glc } from '../render/shared';
import { toon } from '../render/toon';
import { G, S, type Stone } from '../world/Destruction';
import { heightAt, onIsland } from '../world/Terrain';
import type { Handle } from '../vfx/Effects';
import { B, build, type Kind } from './sculpts';

type R = typeof RAPIER_NS;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), K = (r: number, g: number, b: number) => new THREE.Color(r, g, b), UP = V(0, 1, 0), DOWN = V(0, -1, 0);
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));
const wrap = (a: number) => { a %= Math.PI * 2; return a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a; };
const WARN = K(3.2, 0.32, 0.22), DUST = K(0.86, 0.78, 0.68), HEX = K(2.2, 0.45, 3.6);

interface Spec {
  name: string; hp: number; scale: number; r: number; half: number; mass: number;
  walk: number; run: number; aggro: number; reach: number; wind: number; rest: number;
  /** radius of the danger circle and how hard it shoves */
  area: number; shove: number; stride: number; glow: THREE.Color;
}
const SPEC: Record<Kind, Spec> = {
  ogre: { name: 'Horned Ogre', hp: 300, scale: 1, r: 0.85, half: 0.8, mass: 2.6, walk: 1.4, run: 4.6, aggro: 23, reach: 3.7, wind: 0.95, rest: 2.4, area: 2.5, shove: 15, stride: 1.75, glow: K(3, 1.5, 0.4) },
  demon: { name: 'Lesser Demon', hp: 140, scale: 1.2, r: 0.5, half: 0.72, mass: 1.1, walk: 1.9, run: 6, aggro: 30, reach: 17, wind: 0.85, rest: 3, area: 1.1, shove: 9, stride: 3, glow: HEX },
  golem: { name: 'Rune Golem', hp: 520, scale: 1.05, r: 1.25, half: 0.85, mass: 4.6, walk: 1.0, run: 3.1, aggro: 21, reach: 5, wind: 1.25, rest: 3.2, area: 4.4, shove: 19, stride: 1.25, glow: K(0.5, 2, 3) },
  fenrir: { name: 'Dire Fenrir', hp: 110, scale: 1.12, r: 0.6, half: 0.35, mass: 1, walk: 2.3, run: 10.5, aggro: 31, reach: 7.5, wind: 0.55, rest: 2.6, area: 1.5, shove: 11, stride: 1.7, glow: K(0.6, 1.4, 3.6) },
};
const NAMES = Object.keys(SPEC) as Kind[];

/** Where the packs live, by landmark. */
const ROSTER: [Kind, number, number][] = [
  ['ogre', 6, 17], ['golem', -9, -20], ['ogre', 17, -4], ['fenrir', 13, -27], ['fenrir', 17.5, -29], //        Sunken Citadel
  ['ogre', 42, -11], ['demon', 48, -27], ['fenrir', 57, -2], ['golem', 79, -20], ['demon', 87, -7], //          Canyon Bridge
  ['demon', -43, -42.5], ['demon', -54, -47], ['demon', -40.5, -55], ['golem', -47, -58.5], //                       Runic Sanctuary
  ['ogre', -59, 17], ['ogre', -67, 11], ['fenrir', -43, 21], ['fenrir', -40, 14], ['fenrir', -46, 28], //           Forest Outpost
  ['demon', 30, 38], ['fenrir', -24, 42], //                                                                         the downs
];

const enum M { Roam, Alert, Chase, Wind, Strike, Rest, Air, Rise, Dead, Gone }

export class Monster {
  root = new THREE.Group(); bones: THREE.Bone[] = [];
  body: RAPIER_NS.RigidBody; col: RAPIER_NS.Collider;
  pos = V(); vel = V(); push = V(); yaw = 0; vy = 0; grounded = true;
  hp: number; trail: number; shown = 0; hit = 0; state = M.Roam; t = 0; cool = 0; dir = V(0, 0, 1); goal = V(); detour = 0; detourT = 0; stuck = 0;
  phase = Math.random() * 9; speed = 0; still = 0; crushed = 0; warned: Handle | null = null; seed = Math.random();
  fromQ = new THREE.Quaternion(); fromP = V(); mark = V();
  readonly s: Spec; readonly cy: number; readonly home: THREE.Vector3;
  u: { uHit: { value: number }; uDiss: { value: number }; uCol: { value: THREE.Color }; uRage: { value: number }; uVeil: { value: number } };
  constructor(readonly kind: Kind, home: [number, number], RAPIER: R, world: RAPIER_NS.World, scene: THREE.Object3D) {
    const s = (this.s = SPEC[kind]), b = build(kind);
    this.home = V(home[0], heightAt(home[0], home[1]), home[1]);
    this.cy = s.half + s.r; this.hp = this.trail = s.hp; this.yaw = this.seed * 6.28;
    b.rest.forEach((p, i) => { const o = new THREE.Bone(), par = b.parent[i]; o.position.copy(p); if (par >= 0) { o.position.sub(b.rest[par]); this.bones[par].add(o); } else this.root.add(o); o.userData.rest = o.position.clone(); this.bones.push(o); });
    this.root.updateMatrixWorld(true);
    const skel = new THREE.Skeleton(this.bones);
    this.u = { uHit: { value: 0 }, uDiss: { value: 0 }, uCol: { value: s.glow.clone() }, uRage: { value: 0 }, uVeil: { value: 1 } };
    for (const m of [skinMaterial(kind, this.u), lineMaterial(this.u)]) {
      const mesh = new THREE.SkinnedMesh(b.geo, m);
      this.root.add(mesh); mesh.renderOrder = -1; mesh.updateMatrixWorld(true); mesh.bind(skel);
      mesh.boundingSphere = new THREE.Sphere(V(0, 1.6, 0), 4.2);
      if (m instanceof THREE.MeshToonMaterial) mesh.castShadow = mesh.receiveShadow = true;
    }
    this.root.scale.setScalar(s.scale);
    scene.add(this.root);
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(home[0], this.home.y + this.cy, home[1]).setAngularDamping(1.1).setLinearDamping(0.05));
    this.col = world.createCollider(RAPIER.ColliderDesc.capsule(s.half, s.r).setDensity(1.4).setFriction(0.9).setRestitution(0.18).setCollisionGroups(G.mob), this.body);
  }
  get alive() { return this.state < M.Dead; }
  get flying() { return this.state === M.Air || this.state === M.Dead; }
  center(o = V()) { if (this.flying) { const p = this.body.translation(); return o.set(p.x, p.y, p.z); } return o.set(this.pos.x, this.pos.y + this.cy, this.pos.z); }
  /** distance from a point to the body's surface */
  gap(p: THREE.Vector3) { const c = this.center(tmp), h = this.s.half * 0.9 + (this.flying ? 0 : this.s.half * 0.4), y = THREE.MathUtils.clamp(p.y, c.y - h, c.y + h); return Math.max(0, Math.hypot(p.x - c.x, p.y - y, p.z - c.z) - this.s.r); }
}
const tmp = V(), tmp2 = V(), tq = new THREE.Quaternion(), tq2 = new THREE.Quaternion();

// ---------------------------------------------------------------- look
const HIDE: Record<Kind, string> = {
  ogre: `float n=vn3(q*7.),m=vn3(q*2.2); c*=.80+.34*smoothstep(.35,.62,n)+.10*step(.68,vn3(q*17.)); c=mix(c,c*vec3(1.18,.86,.80),smoothstep(.55,.75,m)*.5); c*=mix(.62,1.,smoothstep(.0,.05,abs(vn3(q*vec3(3.4,2.2,3.4)+4.)-.5)));`,
  demon: `float n=vn3(q*13.); c*=.80+.36*smoothstep(.35,.62,n); float ve=abs(vn3(q*vec3(7.,4.,7.)+2.)-.5); mEm+=vec3(.95,.10,1.7)*(1.-smoothstep(.0,.035,ve))*.24*(.6+.4*sin(uTime*2.+q.y*6.));
    float f=1.-abs(dot(normalize(vNormal),normalize(vViewPosition))); mEm+=vec3(.34,.06,.75)*pow(f,3.2)*(.8+.3*sin(uTime*3.+q.y*5.));`,
  golem: `float n=vn3(q*2.4),n2=vn3(q*7.); c*=.72+.40*smoothstep(.32,.62,n)+.10*step(.6,n2); float cr=abs(vn3(q*1.5+n*.5)-.5); c*=mix(.45,1.,smoothstep(.004,.03,cr)); mEm+=vec3(.16,.75,1.05)*(1.-smoothstep(.0,.012,cr))*smoothstep(.5,.62,vn3(q*.9+3.))*(.7+.4*sin(uTime*1.6+q.y*2.)); c=mix(c,vec3(.80,.74,.62),smoothstep(.62,.7,n2)*.22);`,
  fenrir: `float n=vn3(q*vec3(26.,9.,7.)),m=vn3(q*vec3(9.,5.,3.)); c*=.72+.5*smoothstep(.35,.65,n)+.2*smoothstep(.5,.7,m); mEm+=vec3(.10,.22,.60)*smoothstep(.70,.80,vn3(q*vec3(3.,3.,2.)+vec3(0.,0.,uTime*.4)))*.35;`,
};
function skinMaterial(kind: Kind, u: Record<string, THREE.IUniform>) {
  return toon({ vertexColors: true, side: THREE.DoubleSide, transparent: true, forceSinglePass: true }, {
    key: 'mob-' + kind, rim: kind === 'demon' ? 0.4 : 0.62, uniforms: u,
    fPars: 'uniform float uHit,uDiss,uRage,uVeil; uniform vec3 uCol; vec3 mEm;',
    color: `{ vec3 q=vOp; vec3 c=diffuseColor.rgb; mEm=vec3(0.); float hot=max(c.r,max(c.g,c.b));
      if(hot>1.05){ mEm=c*(.85+.15*sin(uTime*3.+q.y*4.))*(1.+uRage*1.4); c=min(c*.25,1.); } else { ${HIDE[kind]} mEm+=uCol*uRage*.10*smoothstep(.5,.75,vn3(q*3.+vec3(0.,-uTime*3.,0.))); }
      if(uDiss>.001){ float dn=vn3(q*4.6)*.62+vn3(q*12.)*.38; float d=uDiss*1.08; if(dn<d) discard; mEm+=uCol*(1.-smoothstep(d,d+.12,dn))*2.6; }
      diffuseColor.rgb=mix(c,vec3(1.),uHit*.7); diffuseColor.a=uVeil; mEm+=vec3(1.5,1.35,1.2)*uHit; }`,
    emissive: 'totalEmissiveRadiance+=mEm;',
  });
}
function lineMaterial(u: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, uniforms: u, transparent: true,
    vertexShader: `#include <common>
#include <skinning_pars_vertex>
varying vec3 vQ;
void main(){ vQ=position;
#include <beginnormal_vertex>
#include <skinbase_vertex>
#include <skinnormal_vertex>
#include <begin_vertex>
#include <skinning_vertex>
vec4 mv=modelViewMatrix*vec4(transformed,1.); vec3 n=normalize(normalMatrix*objectNormal); mv.xyz+=n*clamp(-mv.z*.0013,.006,.05); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `${NOISE} varying vec3 vQ; uniform float uDiss,uHit,uVeil; void main(){ if(uDiss>.001&&vn3(vQ*4.6)*.62+vn3(vQ*12.)*.38<uDiss*1.08) discard; gl_FragColor=vec4(mix(${glc('#1a1418')},vec3(1.6,.5,.3),uHit),uVeil*uVeil); }`,
  });
}

/** Slanted health bars over wounded foes, all in one draw. */
class Bars {
  mesh: THREE.Mesh; private a: THREE.InstancedBufferAttribute; private b: THREE.InstancedBufferAttribute;
  constructor(n: number) {
    const g = new THREE.InstancedBufferGeometry(), c = document.createElement('canvas'), x = c.getContext('2d')!;
    c.width = 512; c.height = 256;
    x.font = '600 38px "Noto Sans","Segoe UI",sans-serif'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    NAMES.forEach((k, i) => { x.lineWidth = 9; x.strokeStyle = 'rgba(24,14,16,.95)'; x.strokeText(SPEC[k].name, 12, 33 + i * 64); x.fillStyle = '#fff6df'; x.fillText(SPEC[k].name, 12, 33 + i * 64); });
    const tex = new THREE.CanvasTexture(c); tex.anisotropy = 4;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    g.setAttribute('aP', this.a); g.setAttribute('aB', this.b); g.instanceCount = n;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, uniforms: { t: { value: tex } },
      vertexShader: `attribute vec4 aP,aB; varying vec2 vU; varying vec4 vB; void main(){ vU=position.xy; vB=aB; if(aP.w<.01){ gl_Position=vec4(2.,2.,2.,1.); return; } vec4 mv=viewMatrix*vec4(aP.xyz,1.); float s=max(.55,-mv.z*.040); vB.z=aP.w; mv.xy+=position.xy*vec2(1.75,.46)*s; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying vec2 vU; varying vec4 vB; uniform sampler2D t;
        void main(){ vec2 p=vU*vec2(1.75,.46); vec4 o=vec4(0.);
          vec2 q=p-vec2(0.,-.26); q.x-=q.y*.55; float w=1.52,h=.105; vec2 e=vec2(w,h)-abs(q); float d=min(e.x,e.y);
          float x=q.x/w*.5+.5; if(d>-.045){ o=vec4(${glc('#170d10')},.92); if(d>-.028&&d<-.004) o=vec4(${glc('#e8cf8e')},1.);
            if(d>.0){ vec3 c=vec3(.05,.03,.04); if(x<vB.y) c=vec3(1.05,.92,.70); if(x<vB.x) c=mix(vec3(.62,.03,.06),vec3(1.05,.20,.13),smoothstep(-h,h,q.y))+step(.35,q.y/h)*vec3(.24,.14,.10); if(abs(fract(x*4.)-.5)>.488&&x>.02&&x<.98) c*=.35; o=vec4(c,1.); } }
          vec2 tu=vec2((p.x+1.5)/2.6,(p.y+.08)/.40); if(tu.x>0.&&tu.x<1.&&tu.y>0.&&tu.y<1.){ vec4 n=texture2D(t,vec2(tu.x*.8,1.-(vB.w+1.-tu.y)*.25)); o=mix(o,vec4(n.rgb/max(n.a,.01)*.95,1.),n.a); }
          if(o.a<.01) discard; gl_FragColor=vec4(o.rgb,o.a*vB.z); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 20;
  }
  set(i: number, p: THREE.Vector3, alpha: number, hp: number, trail: number, kind: number) { this.a.setXYZW(i, p.x, p.y, p.z, alpha); this.b.setXYZW(i, hp, trail, 1, kind); }
  flush() { this.a.needsUpdate = this.b.needsUpdate = true; }
}

// ---------------------------------------------------------------- behaviour
export class Monsters {
  group = new THREE.Group();
  all: Monster[] = [];
  defeated = 0;
  /** tests and the title screen can hold the packs still */
  asleep = false;
  private byCol = new Map<number, Monster>();
  private bars: Bars;
  private cc: RAPIER_NS.KinematicCharacterController;
  private hexes: { p: THREE.Vector3; v: THREE.Vector3; t: number; orb: Handle; halo: Handle }[] = [];

  constructor(private g: Game, private RAPIER: R, world: RAPIER_NS.World) {
    for (const [k, x, z] of ROSTER) { const m = new Monster(k, [x, z], RAPIER, world, this.group); m.pos.copy(m.home); m.goal.copy(m.home); this.all.push(m); this.byCol.set(m.col.handle, m); }
    this.bars = new Bars(this.all.length);
    this.group.add(this.bars.mesh);
    this.cc = world.createCharacterController(0.04);
    this.cc.enableAutostep(0.7, 0.2, true); this.cc.enableSnapToGround(0.6); this.cc.setMaxSlopeClimbAngle(0.95);
  }
  get total() { return this.all.length; }

  // ------------------------------------------------------------ being hit
  /** Hurts everything whose body is within r of c. Damage and shove fall off toward the edge. */
  blast(c: THREE.Vector3, r: number, power: number, dmg: number, up = 0.5, col = K(3, 1.6, 0.6)) {
    let n = 0;
    for (const m of this.all) {
      if (!m.alive) continue;
      const d = m.gap(c);
      if (d >= r) continue;
      const f = 1 - d / r, v = m.center().sub(c); v.y = Math.abs(v.y) * 0.5 + r * 0.4 * up;
      this.hurt(m, dmg * (0.4 + 0.6 * f), v.normalize().multiplyScalar(power * (0.45 + 0.55 * f)), col); n++;
    }
    return n;
  }
  /** `imp` is a velocity for a one-ton foe; heavier kinds barely slide where light ones fly. */
  hurt(m: Monster, dmg: number, imp: THREE.Vector3, col: THREE.Color) {
    if (!m.alive) return;
    m.hp -= dmg; m.shown = 7; m.hit = 1; m.u.uCol.value.copy(col);
    const dead = m.hp <= 0, v = imp.clone().divideScalar(Math.pow(m.s.mass, 0.62));
    if (dead) this.slay(m, v, col);
    else if (m.state === M.Air || v.length() > 6.2) this.launch(m, v);
    else { m.push.addScaledVector(v.setY(0), 0.9); if (m.state === M.Roam) { m.state = M.Alert; m.t = 0; } }
  }
  private launch(m: Monster, v: THREE.Vector3) {
    this.unwarn(m);
    if (m.state !== M.Air) {
      m.body.setBodyType(this.RAPIER.RigidBodyType.Dynamic, true);
      m.body.setTranslation({ x: m.pos.x, y: m.pos.y + m.cy + 0.08, z: m.pos.z }, true); m.body.setRotation(tq.setFromAxisAngle(UP, m.yaw), true); m.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      const s = tmp.crossVectors(UP, v).normalize(), k = Math.min(9, 2 + v.length() * 0.35) / Math.sqrt(m.s.mass);
      m.body.setAngvel({ x: s.x * k + (Math.random() - 0.5) * 3, y: (Math.random() - 0.5) * 5, z: s.z * k + (Math.random() - 0.5) * 3 }, true);
    }
    const w = m.body.linvel(), c = (a: number) => THREE.MathUtils.clamp(a, -30, 30);
    m.body.setLinvel({ x: c(w.x + v.x), y: c(w.y + Math.max(v.y, 4.5)), z: c(w.z + v.z) }, true);
    m.state = M.Air; m.t = 0; m.still = 0;
  }
  private slay(m: Monster, v: THREE.Vector3, col: THREE.Color) {
    const g = this.g, c = m.center();
    this.launch(m, v.setY(Math.max(v.y, 5)));
    m.state = M.Dead; m.t = 0; m.hp = 0; this.defeated++;
    g.combo(6); g.gain(12); g.hitstop(0.07); g.trauma(0.25); g.sfx.play('slay'); g.ripple(c, 0.5);
    g.fx.flare(c, m.cy * 3, col, 0.22); g.fx.ring(V(c.x, m.pos.y + 0.15, c.z), m.cy * 3, m.s.glow, 0.5);
    if (m.kind === 'golem') this.shatter(m, v);
  }
  /** Golems come apart into real rubble, their crystals bursting. */
  private shatter(m: Monster, v: THREE.Vector3) {
    const g = this.g, c = m.center(), tint = K(0.92, 0.88, 0.80);
    for (let i = 0; i < 20; i++) {
      const o = V((Math.random() - 0.5) * 2.6, (Math.random() - 0.35) * 3.4, (Math.random() - 0.5) * 1.8), cr = i > 14;
      g.dest.debris(c.clone().add(o), cr ? 0.45 : 0.6 + Math.random() * 0.5, o.clone().normalize().multiplyScalar(4 + Math.random() * 5).addScaledVector(v, 0.6).add(V(0, 2.5, 0)), cr ? K(0.3, 0.85, 1.15) : tint, cr ? K(0.4, 1.8, 2.6) : m.s.glow);
    }
    g.parts.smoke({ p: c, n: 18, color: DUST, spread: 1.6, speed: 7, up: 3, life: 1.5, size: 1.1 }); g.parts.glow({ p: c, n: 70, color: m.s.glow, spread: 1, speed: 13, type: 1, life: 0.8, size: 0.2, drag: 2 });
    g.sfx.play('boom', 0.6); this.vanish(m);
  }
  private vanish(m: Monster) { m.state = M.Gone; m.root.visible = false; m.body.setEnabled(false); this.unwarn(m); m.shown = Math.min(m.shown, 0.5); }

  /** Loose masonry crushes what it lands on; a hurled monster knocks standing masonry loose. */
  struck(handle: number, s: Stone, force: number) {
    const m = this.byCol.get(handle);
    if (!m || !m.alive) return;
    const now = U.uTime.value;
    if (m.state === M.Air && s.state === S.Intact) {
      if (force > 500 + s.vol * 160) { const v = m.body.linvel(); this.g.dest.release(s); this.g.dest.impulse(s, v.x * 0.35, 1, v.z * 0.35, 3); }
    } else if (s.state === S.Loose && force > 420 && now > m.crushed) {
      const v = s.body.linvel();
      if (Math.hypot(v.x, v.y, v.z) < 3.5) return;
      m.crushed = now + 0.3; this.hurt(m, Math.min(90, 14 + force * 0.018), V(v.x, 0, v.z).multiplyScalar(0.35), DUST);
    }
  }

  /** Pull toward a point (Hollow Purple, Ruin Nova's lift). Returns those within r. */
  drag(c: THREE.Vector3, r: number, f: (m: Monster, d: number) => void) { for (const m of this.all) if (m.alive) { const d = m.gap(c); if (d < r) f(m, d); } }

  respawn() {
    let any = false;
    for (const m of this.all) {
      if (m.state === M.Roam && m.hp >= m.s.hp && Math.hypot(m.pos.x - m.home.x, m.pos.z - m.home.z) < 14) continue;
      any = true; this.unwarn(m);
      m.body.setEnabled(true); m.body.setBodyType(this.RAPIER.RigidBodyType.KinematicPositionBased, true);
      m.body.setLinvel({ x: 0, y: 0, z: 0 }, true); m.body.setAngvel({ x: 0, y: 0, z: 0 }, true); m.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      m.pos.copy(m.home); m.goal.copy(m.home); m.vel.set(0, 0, 0); m.push.set(0, 0, 0); m.vy = 0; m.body.setTranslation({ x: m.pos.x, y: m.pos.y + m.cy, z: m.pos.z }, true);
      m.hp = m.trail = m.s.hp; m.shown = 0; m.hit = 0; m.state = M.Roam; m.t = -1.5; m.cool = 2.5; m.root.visible = true; m.u.uDiss.value = 1; m.u.uRage.value = 0; m.u.uCol.value.copy(m.s.glow);
      m.bones.forEach((b) => { b.rotation.set(0, 0, 0); b.position.copy(b.userData.rest); });
      const near = m.pos.distanceTo(this.g.player.pos) < 70;
      if (near) { this.g.fx.sigil(V(m.pos.x, m.pos.y + 0.1, m.pos.z), m.s.r * 2.6, m.s.glow, 1.3); this.g.parts.converge(m.center(), 3, 26, m.s.glow, 0.9, 0.1); }
    }
    for (const h of this.hexes) { h.orb.end(0.05); h.halo.end(0.05); }
    this.hexes = []; this.defeated = 0;
    return any;
  }

  // ------------------------------------------------------------ minds
  private unwarn(m: Monster) { m.u.uRage.value = Math.min(m.u.uRage.value, 0.2); if (m.warned) { m.warned.end(0.12); m.warned = null; } }
  private walkTo(m: Monster, x: number, z: number, speed: number, dt: number) {
    const dx = x - m.pos.x, dz = z - m.pos.z, l = Math.hypot(dx, dz) || 1;
    let a = Math.atan2(dx, dz);
    if ((m.detourT -= dt) > 0) a += m.detour;
    m.dir.set(Math.sin(a), 0, Math.cos(a));
    m.yaw += wrap(a - m.yaw) * (1 - Math.exp(-(m.kind === 'fenrir' ? 9 : 5) * dt));
    // never step off a ledge, except where masonry carries the way
    const px = m.pos.x + m.dir.x * (m.s.r + 1.1), pz = m.pos.z + m.dir.z * (m.s.r + 1.1), hy = heightAt(px, pz);
    let ok = onIsland(px, pz, 3);
    if (ok && m.pos.y - hy > 1.7) { const hit = this.g.castDown(px, pz, m.pos.y + 1.5); ok = !!hit && m.pos.y - hit.y < 1.7; }
    if (!ok) speed = 0;
    const face = Math.max(0.15, Math.cos(wrap(a - m.yaw)));
    m.vel.x = damp(m.vel.x, m.dir.x * speed * face, 7, dt); m.vel.z = damp(m.vel.z, m.dir.z * speed * face, 7, dt);
    return ok ? l : -1;
  }
  private turn(m: Monster, x: number, z: number, k: number, dt: number) { m.yaw += wrap(Math.atan2(x - m.pos.x, z - m.pos.z) - m.yaw) * (1 - Math.exp(-k * dt)); }
  private halt(m: Monster, dt: number) { m.vel.x = damp(m.vel.x, 0, 9, dt); m.vel.z = damp(m.vel.z, 0, 9, dt); }

  private think(m: Monster, dt: number) {
    const g = this.g, P = g.player.pos, d = Math.hypot(P.x - m.pos.x, P.z - m.pos.z), dy = P.y - m.pos.y, s = m.s, leash = Math.hypot(m.pos.x - m.home.x, m.pos.z - m.home.z), awake = !this.asleep && g.awake;
    m.t += dt; m.cool -= dt;
    const sees = awake && d < s.aggro && Math.abs(dy) < 9 && leash < 42;
    switch (m.state) {
      case M.Roam: {
        if (m.t < 0) { this.halt(m, dt); break; }
        if (sees) { m.state = M.Alert; m.t = 0; if (d < 26) g.sfx.play(m.kind === 'golem' ? 'grind' : m.kind === 'fenrir' ? 'snarl' : 'growl'); break; }
        const l = Math.hypot(m.goal.x - m.pos.x, m.goal.z - m.pos.z);
        if (l < 1.2) { this.halt(m, dt); if (m.t > 2 + m.seed * 4) { const a = Math.random() * 6.28, r = 3 + Math.random() * 6; m.goal.set(m.home.x + Math.cos(a) * r, 0, m.home.z + Math.sin(a) * r); m.t = 0; } }
        else if (this.walkTo(m, m.goal.x, m.goal.z, leash > 16 ? s.run * 0.6 : s.walk, dt) < 0 || m.stuck > 1 || m.t > 14) { m.goal.set(m.pos.x + (m.home.x - m.pos.x) * 0.3, 0, m.pos.z + (m.home.z - m.pos.z) * 0.3); if (m.stuck > 1) { m.detour = Math.random() < 0.5 ? 1.3 : -1.3; m.detourT = 1; } m.stuck = 0; m.t = 0; }
        break;
      }
      case M.Alert: this.halt(m, dt); this.turn(m, P.x, P.z, 7, dt); if (m.t > 0.55) { m.state = M.Chase; m.t = 0; m.cool = Math.max(m.cool, 0.3); } break;
      case M.Chase: {
        if (!awake || d > s.aggro * 1.6 || leash > 46) { m.state = M.Roam; m.goal.copy(m.home); m.t = 0; break; }
        const near = s.reach * (m.kind === 'demon' ? 0.9 : 0.72);
        if (d > near) { if (this.walkTo(m, P.x, P.z, s.run, dt) < 0) m.stuck += dt * 0.7; if (m.stuck > 0.5) { m.stuck = 0; m.detour = Math.random() < 0.5 ? 1.15 : -1.15; m.detourT = 0.8; } }
        else if (m.cool > 0 && m.kind === 'fenrir') { const a = Math.atan2(m.pos.x - P.x, m.pos.z - P.z) + (m.seed > 0.5 ? 0.9 : -0.9); this.walkTo(m, P.x + Math.sin(a) * 6.5, P.z + Math.cos(a) * 6.5, s.run * 0.45, dt); } // circle, then pounce
        else if (m.kind === 'demon' && d < 7) { this.walkTo(m, 2 * m.pos.x - P.x, 2 * m.pos.z - P.z, s.run * 0.7, dt); m.yaw = Math.atan2(P.x - m.pos.x, P.z - m.pos.z); } // keeps its distance
        else { this.halt(m, dt); this.turn(m, P.x, P.z, 6, dt); }
        // only two may commit at once, and nobody swings at a hero still recovering
        if (d < s.reach && m.cool <= 0 && Math.abs(dy) < (m.kind === 'demon' ? 14 : 3.2) && g.player.safe <= 0.4 && this.all.filter((o) => o.state === M.Wind || o.state === M.Strike).length < 2) this.wind(m, d);
        break;
      }
      case M.Wind: {
        this.halt(m, dt); m.u.uRage.value = Math.min(1, m.t / s.wind);
        if (m.t < s.wind * 0.55 && (m.kind === 'demon' || m.kind === 'fenrir')) { this.turn(m, P.x, P.z, 9, dt); m.mark.copy(P); } else this.turn(m, m.mark.x, m.mark.z, 9, dt);
        if (m.kind === 'demon') g.parts.converge(this.hand(m), 0.9, 40 * dt, HEX, 0.25, 0.06);
        if (m.t >= s.wind) { m.state = M.Strike; m.t = 0; this.strike(m); }
        break;
      }
      case M.Strike: {
        if (m.kind === 'fenrir') { const k = m.t < 0.4 ? 17 : 0; m.vel.x = m.dir.x * k; m.vel.z = m.dir.z * k; if (m.t < 0.4 && d < s.area + 0.35 && Math.abs(dy) < 1.7) this.connect(m); } else this.halt(m, dt);
        if (m.t > (m.kind === 'fenrir' ? 0.42 : 0.34)) { m.state = M.Rest; m.t = 0; m.warned = null; }
        break;
      }
      case M.Rest: this.halt(m, dt); m.u.uRage.value = damp(m.u.uRage.value, 0, 5, dt); if (m.t > (m.kind === 'golem' ? 1.1 : 0.7)) { m.state = M.Chase; m.t = 0; m.cool = s.rest * (0.8 + Math.random() * 0.5); } break;
    }
  }
  private hand(m: Monster) { return m.bones[B.ForeR].localToWorld(tmp2.set(0, -0.62, 0.05)).clone(); }
  /** Every attack is announced: a red circle on the ground, a crouch, a raised club. */
  private wind(m: Monster, d: number) {
    const P = this.g.player.pos, s = m.s; m.state = M.Wind; m.t = 0; m.mark.copy(P);
    const a = Math.atan2(P.x - m.pos.x, P.z - m.pos.z);
    if (m.kind === 'ogre' || m.kind === 'golem') { const k = Math.min(d, m.kind === 'golem' ? 2.6 : 2.9); m.mark.set(m.pos.x + Math.sin(a) * k, m.pos.y, m.pos.z + Math.cos(a) * k); this.warn(m, m.mark, s.area); }
    else if (m.kind === 'fenrir') this.warn(m, P, s.area);
    this.g.sfx.play(m.kind === 'demon' ? 'hex' : m.kind === 'fenrir' ? 'snarl' : m.kind === 'golem' ? 'grind' : 'growl');
  }
  private warn(m: Monster, p: THREE.Vector3, r: number) { const h = this.g.fx.spawn('sigil', WARN, 0); h.m.position.set(p.x, Math.max(m.pos.y, heightAt(p.x, p.z)) + 0.12, p.z); h.m.scale.setScalar(r); h.u.k.value = 1; m.warned = h; }
  private strike(m: Monster) {
    const g = this.g, P = g.player.pos, s = m.s;
    m.warned?.end(0.18);
    if (m.kind === 'demon') {
      const p = this.hand(m), v = V(P.x + g.player.vel.x * 0.25, P.y + 1, P.z + g.player.vel.z * 0.25).sub(p).normalize().multiplyScalar(17), orb = g.fx.spawn('orb', HEX, 0), halo = g.fx.spawn('halo', HEX, 0);
      orb.m.scale.setScalar(0.3); halo.m.scale.setScalar(1.3); orb.m.position.copy(p); halo.m.position.copy(p); this.hexes.push({ p, v, t: 0, orb, halo }); g.fx.flare(p, 1.6, HEX, 0.16); g.sfx.play('fire', 0.5);
      return;
    }
    if (m.kind === 'fenrir') { m.dir.set(m.mark.x - m.pos.x, 0, m.mark.z - m.pos.z).normalize(); m.vy = 4.6; g.sfx.play('dash'); return; }
    const c = V(m.mark.x, m.pos.y + 0.15, m.mark.z), big = m.kind === 'golem', near = c.distanceTo(P);
    g.fx.ring(c, s.area * 1.25, big ? m.s.glow : K(2.2, 1.3, 0.6), 0.42); g.parts.smoke({ p: c, n: big ? 16 : 9, color: DUST, spread: s.area * 0.4, speed: s.area * 2.2, up: 2, life: 1, size: big ? 0.8 : 0.55 });
    g.parts.chips({ p: c, n: 12, color: K(0.5, 0.42, 0.32), speed: 6, up: 5, spread: 0.6 }); g.push(c, big ? 0.9 : 0.5); g.sfx.play('smash', big ? 1 : 0.7);
    g.trauma(Math.max(0, (big ? 0.4 : 0.24) * (1 - near / 26)));
    if (Math.hypot(P.x - c.x, P.z - c.z) < s.area + 0.2 && P.y - c.y < 1.5 && P.y - c.y > -2) this.connect(m);
  }
  private connect(m: Monster) { const P = this.g.player.pos; this.g.struck(V(P.x - m.pos.x, 0, P.z - m.pos.z).normalize(), m.s.shove); }

  private updateHexes(dt: number) {
    const g = this.g;
    this.hexes = this.hexes.filter((h) => {
      h.t += dt;
      const step = h.v.length() * dt, me = g.chest().distanceTo(h.p) < 0.95, wall = g.castWorld(h.p, h.v, step + 0.25);
      if (me || wall || h.t > 3.2) {
        if (me) g.struck(h.v.clone().setY(0).normalize(), SPEC.demon.shove);
        h.orb.end(0.03); h.halo.end(0.1); g.fx.flare(h.p, 2.4, HEX, 0.2); g.parts.glow({ p: h.p, n: 24, color: HEX, speed: 7, type: 1, life: 0.4, size: 0.12, drag: 2 }); g.parts.smoke({ p: h.p, n: 4, color: K(0.42, 0.2, 0.5), speed: 2, life: 0.7, size: 0.4 });
        return false;
      }
      h.p.addScaledVector(h.v, dt); h.orb.m.position.copy(h.p); h.halo.m.position.copy(h.p); h.orb.m.rotation.set(h.t * 7, h.t * 5, 0);
      g.parts.glow({ p: h.p, n: 60 * dt, color: HEX, speed: 1, spread: 0.18, life: 0.45, size: 0.16 });
      return true;
    });
  }

  // ------------------------------------------------------------ frame
  update(dt: number) {
    const P = this.g.player.pos;
    this.all.forEach((m, i) => {
      if (m.state === M.Gone) { if (m.shown > 0) { m.shown -= dt; m.trail = damp(m.trail, 0, 8, dt); } this.bar(m, i, dt); return; }
      const far = m.pos.distanceTo(P);
      m.hit = Math.max(0, m.hit - dt * 6.5); m.u.uHit.value = m.hit * m.hit;
      if (m.flying) this.tumble(m, dt);
      else if (m.state === M.Rise) this.rise(m, dt);
      else {
        if (m.u.uDiss.value > 0) m.u.uDiss.value = Math.max(0, m.u.uDiss.value - dt * 0.85);
        this.think(m, dt); this.move(m, dt, far);
        m.root.position.copy(m.pos); m.root.quaternion.setFromAxisAngle(UP, m.yaw);
      }
      if (far < 130) this.animate(m, dt);
      m.root.children[1].castShadow = far < 42; m.root.children[2].visible = far < 60;
      // whatever comes between the camera and the hero turns to glass
      const cam = this.g.camera.position, l = tmp.copy(P).setY(P.y + 1.2).sub(cam), c = m.center(tmp2).sub(cam), k = THREE.MathUtils.clamp(c.dot(l) / l.lengthSq(), 0, 0.8), off = c.addScaledVector(l, -k).length() - m.s.r * 1.5;
      m.u.uVeil.value = damp(m.u.uVeil.value, THREE.MathUtils.clamp((off - 0.2) / 1.1, 0.16, 1), 12, dt);
      this.bar(m, i, dt);
    });
    this.bars.flush();
    this.updateHexes(dt);
    // the hero is nudged out of bodies instead of colliding, so nobody gets wedged
    for (const m of this.all) if (m.alive && !m.flying) { const dx = P.x - m.pos.x, dz = P.z - m.pos.z, l = Math.hypot(dx, dz), r = m.s.r + 0.3; if (l < r && Math.abs(P.y - m.pos.y) < m.cy * 1.7) { const k = Math.min(9, (r - l) * 14); this.g.player.vel.x += (dx / (l || 1)) * k * dt * 20; this.g.player.vel.z += (dz / (l || 1)) * k * dt * 20; } }
  }
  private move(m: Monster, dt: number, far: number) {
    m.push.multiplyScalar(Math.exp(-dt * 6)); m.vy -= 24 * dt;
    const x = (m.vel.x + m.push.x) * dt, z = (m.vel.z + m.push.z) * dt, ox = m.pos.x, oz = m.pos.z;
    if (far < 75) {
      this.cc.computeColliderMovement(m.col, { x, y: m.vy * dt, z }, undefined, G.mobWalk);
      const c = this.cc.computedMovement(); m.pos.x += c.x; m.pos.y += c.y; m.pos.z += c.z; m.grounded = this.cc.computedGrounded(); if (m.grounded) m.vy = Math.max(m.vy, -1.5);
    } else { m.pos.x += x; m.pos.z += z; m.pos.y = Math.max(heightAt(m.pos.x, m.pos.z), m.pos.y + m.vy * dt); if (m.pos.y <= heightAt(m.pos.x, m.pos.z) + 0.01) m.vy = 0; m.grounded = true; }
    const want = Math.hypot(m.vel.x, m.vel.z), got = Math.hypot(m.pos.x - ox, m.pos.z - oz) / dt;
    m.stuck = want > 0.8 && got < want * 0.3 ? m.stuck + dt : Math.max(0, m.stuck - dt); m.speed = damp(m.speed, got, 10, dt);
    if (m.pos.y < -30) { this.slay(m, V(), m.s.glow); this.vanish(m); return; }
    m.body.setNextKinematicTranslation({ x: m.pos.x, y: m.pos.y + m.cy, z: m.pos.z });
  }
  /** Airborne or dying: the capsule is a free rigid body and the limbs hang from it. */
  private tumble(m: Monster, dt: number) {
    const p = m.body.translation(), q = m.body.rotation(), v = m.body.linvel(), sp = Math.hypot(v.x, v.y, v.z);
    m.t += dt; m.root.quaternion.set(q.x, q.y, q.z, q.w); m.root.position.set(0, -m.cy, 0).applyQuaternion(m.root.quaternion).add(tmp.set(p.x, p.y, p.z)); m.pos.set(p.x, p.y - m.cy * 0.5, p.z);
    m.still = sp < 1.6 ? m.still + dt : 0;
    if (p.y < -40) { if (m.alive) this.slay(m, V(), m.s.glow); this.vanish(m); return; }
    if (m.state === M.Dead) {
      if (m.t < 0.55) return;
      const u = m.u.uDiss; if (u.value === 0) m.u.uCol.value.copy(m.s.glow);
      u.value += dt * 1.15;
      if (Math.random() < dt * 60) this.g.parts.glow({ p: tmp.randomDirection().multiplyScalar(m.cy * 0.8).add(m.center(tmp2)), n: 1, color: m.s.glow, up: 4, speed: 1, life: 1.2, size: 0.15, type: Math.random() < 0.3 ? 2 : 0 });
      if (u.value > 0.92) { this.g.parts.glow({ p: m.center(tmp2), n: 24, color: m.s.glow, spread: 0.8, speed: 3, up: 4, life: 1, size: 0.12, type: 2 }); this.vanish(m); }
    } else if (m.still > 0.35 || m.t > 5) {
      const y = this.g.castDown(p.x, p.z, p.y + 0.6)?.y ?? heightAt(p.x, p.z);
      m.state = M.Rise; m.t = 0; m.fromQ.copy(m.root.quaternion); m.fromP.copy(m.root.position); m.pos.set(p.x, y, p.z);
      const f = tmp.set(0, 0, 1).applyQuaternion(m.root.quaternion); if (f.x * f.x + f.z * f.z > 0.05) m.yaw = Math.atan2(f.x, f.z);
      m.body.setBodyType(this.RAPIER.RigidBodyType.KinematicPositionBased, true); m.body.setTranslation({ x: p.x, y: y + m.cy + 0.05, z: p.z }, true); m.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true); m.vel.set(0, 0, 0); m.push.set(0, 0, 0); m.vy = 0;
    }
  }
  private rise(m: Monster, dt: number) {
    m.t += dt; const k = Math.min(1, m.t / 0.7), e = k * k * (3 - 2 * k);
    m.root.quaternion.slerpQuaternions(m.fromQ, tq.setFromAxisAngle(UP, m.yaw), e); m.root.position.lerpVectors(m.fromP, m.pos, e);
    if (k >= 1) { m.state = M.Chase; m.t = 0; m.cool = 0.9; }
  }
  private bar(m: Monster, i: number, dt: number) {
    m.shown -= dt; m.trail = m.trail > m.hp ? damp(m.trail, m.hp, m.hit > 0.2 ? 0.6 : 5, dt) : m.hp;
    const d = m.pos.distanceTo(this.g.camera.position), a = m.state === M.Gone ? Math.max(0, m.shown * 2) : Math.min(1, Math.max(0, m.shown)) * THREE.MathUtils.smoothstep(75, 0, 75 - d + 12 > 0 ? Math.min(75, 87 - d) : 0);
    const c = m.center(tmp); m.root.visible || c.copy(m.pos);
    this.bars.set(i, tmp2.set(c.x, c.y + m.cy * (m.kind === 'golem' ? 1.35 : m.kind === 'demon' ? 1.4 : m.kind === 'ogre' ? 1.5 : 1.2) + 0.45, c.z), a, Math.max(0, m.hp / m.s.hp), Math.max(0, m.trail / m.s.hp), NAMES.indexOf(m.kind));
  }

  // ------------------------------------------------------------ body language
  private animate(m: Monster, dt: number) {
    const b = m.bones, s = m.s, t = U.uTime.value + m.seed * 20;
    if (m.flying) { this.limp(m, dt); return; }
    const run = Math.min(1, m.speed / s.run), go = Math.min(1, m.speed / Math.max(0.8, s.walk)), was = Math.sin(m.phase);
    m.phase += dt * m.speed * s.stride;
    const p = m.phase, S1 = Math.sin(p), C1 = Math.cos(p), br = Math.sin(t * (m.kind === 'fenrir' ? 3.2 : 1.6)), k = 1 - Math.exp(-(m.state === M.Strike ? 34 : m.state === M.Wind ? 8 : 13) * dt);
    const r = (i: B, x: number, y = 0, z = 0) => { const e = b[i].rotation; e.x += (x - e.x) * k; e.y += (y - e.y) * k; e.z += (z - e.z) * k; };
    const lift = (y: number, z = 0) => { const h = b[B.Hips], q = h.userData.rest as THREE.Vector3; h.position.y += (q.y + y - h.position.y) * k; h.position.z += (q.z + z - h.position.z) * k; };
    const w = m.state === M.Wind ? Math.min(1, m.t / (s.wind * 0.7)) : 0, hit = m.state === M.Strike || (m.state === M.Rest && m.t < 0.35) ? 1 : 0, roar = m.state === M.Alert ? Math.sin(Math.min(1, m.t / 0.55) * Math.PI) : 0, fl = m.hit * 0.35;
    if (m.kind === 'fenrir') {
      // trot opens into a bounding gallop
      const g = run > 0.55 ? 1 : 0, A = (0.45 + 0.55 * run) * go, a = (off: number) => Math.sin(p * (g ? 1 : 1.25) + off), H = [g ? 0 : 0, g ? 0.5 : Math.PI, g ? 2.6 : Math.PI, g ? 3.1 : 0];
      r(B.Hips, -0.05 * br * 0.2 + g * S1 * 0.16 + w * 0.12 - hit * 0.25 + fl, 0, 0); r(B.Chest, -g * S1 * 0.22 - w * 0.2 + hit * 0.1, 0, 0); r(B.Head, g * S1 * 0.08 + br * 0.03 + w * 0.32 - roar * 0.45 - hit * 0.2, m.state === M.Roam && go < 0.2 ? Math.sin(t * 0.7) * 0.5 : 0);
      [[B.ArmL, B.ForeL], [B.ArmR, B.ForeR], [B.LegL, B.ShinL], [B.LegR, B.ShinR]].forEach(([u, l], i) => { const q = a(H[i]), hind = i > 1; r(u, -q * 0.75 * A + (hind ? 0.5 * w : -0.65 * w) + hit * (hind ? 0.9 : -1.1)); r(l, (hind ? -1 : 1) * Math.max(0, Math.cos(p * (g ? 1 : 1.25) + H[i])) * 0.95 * A * (hind ? -0.8 : 1) + (hind ? -0.35 * w : 0.75 * w)); });
      r(B.X1, -0.25 + 0.3 * run + w * 0.4, Math.sin(t * 2.4) * 0.35 * (1 - run)); r(B.X2, 0.08 + 0.05 * br + (w + roar + hit) * 0.5);
      lift(Math.abs(S1) * 0.09 * run - 0.11 * w + br * 0.008);
      return;
    }
    const hv = m.kind === 'golem' ? 0.62 : m.kind === 'demon' ? 1.05 : 0.85, leg = (u: B, l: B, q: number, c: number, sg: number) => { r(u, -q * 0.62 * go * hv - 0.12 * w * sg - (m.kind === 'demon' ? 0.12 : 0), 0, sg * (0.03 + 0.1 * w)); r(l, Math.max(0, c) * 0.95 * go * hv + 0.16 * w + (m.kind === 'demon' ? 0.1 : 0)); };
    leg(B.LegL, B.ShinL, S1, C1, 1); leg(B.LegR, B.ShinR, -S1, -C1, -1);
    if (m.kind === 'demon') {
      const hov = 0.18 + 0.06 * Math.sin(t * 2.1), fp = Math.sin(t * (go > 0.5 ? 7 : 3.2));
      lift(hov + w * 0.12); r(B.Hips, 0.22 * run + fl); r(B.Chest, 0.1 + 0.02 * br - 0.28 * w + 0.4 * hit, -0.55 * w + 0.6 * hit); r(B.Head, -0.16 * run - roar * 0.5, 0.4 * w - 0.4 * hit + (m.state === M.Roam && go < 0.2 ? Math.sin(t * 0.6) * 0.45 : 0));
      r(B.ArmL, 0.12 + S1 * 0.4 * go - 0.35 * roar, 0, 0.32 + 0.5 * roar + 0.25 * w); r(B.ForeL, -0.55 - 0.25 * go); r(B.ArmR, 0.12 - S1 * 0.4 * go - 2.1 * w - 1.55 * hit, 0, -0.32 - 0.5 * roar); r(B.ForeR, -0.55 - 0.9 * w + 0.45 * hit);
      r(B.X1, 0, -0.2 + 0.34 * fp + 0.35 * (w + roar), 0.16 * fp + 0.15 * w); r(B.X2, 0, 0.2 - 0.34 * fp - 0.35 * (w + roar), -0.16 * fp - 0.15 * w);
      if (Math.random() < dt * 9 && m.pos.distanceTo(this.g.camera.position) < 45) this.g.parts.smoke({ p: tmp.set(m.pos.x + (Math.random() - 0.5) * 0.9, m.pos.y + 0.3 + Math.random() * 1.7, m.pos.z + (Math.random() - 0.5) * 0.9), n: 1, color: AURA, up: 1.5, speed: 0.25, life: 0.8, size: 0.2, grow: 1.5 });
      return;
    }
    const gol = m.kind === 'golem', sw = gol ? 0.34 : 0.42;
    lift(-Math.abs(C1) * 0.05 * go - 0.12 * w - 0.2 * hit + br * 0.012);
    r(B.Hips, 0.05 + 0.1 * run + fl * 0.6, S1 * 0.1 * go, S1 * 0.045 * go);
    r(B.Chest, 0.05 + br * 0.02 + 0.08 * run - 0.32 * w + 0.62 * hit - roar * 0.3, -S1 * 0.12 * go + (gol ? 0 : -0.3 * w + 0.25 * hit)); r(B.Head, -0.1 + 0.12 * w - 0.3 * hit - roar * 0.35, m.state === M.Roam && go < 0.2 ? Math.sin(t * 0.55) * 0.45 : 0);
    r(B.ArmR, -S1 * -sw * go - 0.12 - 2.55 * w - 0.75 * hit, 0, -0.1 - 0.3 * roar - (gol ? 0.15 * w : 0)); r(B.ForeR, (gol ? -0.22 : -0.42) - 0.35 * w + 0.15 * hit);
    r(B.ArmL, -S1 * sw * go - 0.05 - (gol ? 2.55 * w + 0.75 * hit : -0.35 * w), 0, 0.12 + 0.45 * roar + (gol ? 0.15 * w : 0.2 * w)); r(B.ForeL, (gol ? -0.22 : -0.5) - (gol ? 0.35 * w : 0) - 0.4 * roar);
    // heavy tread
    if (go > 0.5 && Math.sign(was) !== Math.sign(Math.sin(m.phase))) { const d = m.pos.distanceTo(this.g.player.pos); if (d < 34) { this.g.parts.smoke({ p: m.pos, n: gol ? 4 : 2, color: DUST, spread: 0.5, speed: 1.8, life: 0.7, size: gol ? 0.45 : 0.3 }); this.g.trauma((gol ? 0.1 : 0.045) * (1 - d / 34)); if (gol && d < 24) this.g.sfx.play('thud', 0.5 * (1 - d / 24)); } }
  }
  private limp(m: Monster, dt: number) {
    const inv = tq.copy(m.root.quaternion).invert(), v = m.body.linvel(), k = 1 - Math.exp(-7 * dt), hang = tmp.set(-v.x * 0.045, -1 - v.y * 0.02, -v.z * 0.045).normalize().applyQuaternion(inv);
    const arms = m.kind === 'fenrir' ? [B.ArmL, B.ArmR, B.LegL, B.LegR] : [B.ArmL, B.ArmR, B.LegL, B.LegR];
    arms.forEach((i, n) => { const spread = tmp2.copy(hang).add(V((n % 2 ? -1 : 1) * 0.35, -0.35, 0)).normalize(); tq2.setFromUnitVectors(DOWN, spread); const a = 2 * Math.acos(Math.min(1, Math.abs(tq2.w))); if (a > 1.5) tq2.slerp(IDENT, 1 - 1.5 / a); m.bones[i].quaternion.slerp(tq2, k); });
    const w = Math.sin(m.t * 9 + m.seed * 9) * Math.min(1, Math.hypot(v.x, v.y, v.z) / 9);
    for (const [i, x] of [[B.ForeL, -0.7], [B.ForeR, -0.5], [B.ShinL, 0.8], [B.ShinR, 0.6]] as const) { const e = m.bones[i].rotation; e.x += (x + w * 0.5 - e.x) * k; }
    const h = m.bones[B.Head].rotation, c = m.bones[B.Chest].rotation; h.x += (-0.45 + w * 0.3 - h.x) * k; c.x += (-0.25 + w * 0.12 - c.x) * k;
  }
}
const IDENT = new THREE.Quaternion(), AURA = K(0.30, 0.12, 0.42);
