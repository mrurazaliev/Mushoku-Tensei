import * as THREE from 'three';
import { U, glc } from '../render/shared';
import { toon } from '../render/toon';
import { C, faceDecal, HEAD_Y, sculptBody, sculptKatana, sculptStaff } from './body';
import { Cloth } from './Cloth';

const mat = toon({ vertexColors: true, side: THREE.DoubleSide }, {
  key: 'hero', rim: 0.5, vPars: 'attribute float aTrim; varying float vTrim;', vPos: 'vTrim=aTrim;', fPars: 'varying float vTrim;',
  color: `{ float w=max(fwidth(vTrim),.001); diffuseColor.rgb=mix(diffuseColor.rgb,${glc(C.trim)},step(-.99,vTrim)*smoothstep(-w,w,vTrim)); }`,
});
const DOWN = new THREE.Vector3(0, -1, 0);
const line = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  vertexShader: `#include <common>
#include <skinning_pars_vertex>
void main(){
#include <beginnormal_vertex>
#include <skinbase_vertex>
#include <skinnormal_vertex>
#include <begin_vertex>
#include <skinning_vertex>
vec4 mv=modelViewMatrix*vec4(transformed,1.); vec3 n=normalize(normalMatrix*objectNormal); mv.xyz+=n*clamp(-mv.z*.0011,.0018,.03); gl_Position=projectionMatrix*mv; }`,
  fragmentShader: `void main(){ gl_FragColor=vec4(${glc('#1c1617')},1.); }`,
});

function faceTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d')!;
  for (const s of [-1, 1]) {
    x.save(); x.translate(256 + s * 98, 258); x.scale(s, 1);
    // sclera, iris with gradient and lower glow, pupil, two highlights
    x.beginPath(); x.moveTo(-40, -6); x.quadraticCurveTo(-30, -52, 6, -52); x.quadraticCurveTo(42, -48, 44, -4); x.quadraticCurveTo(36, 46, 0, 48); x.quadraticCurveTo(-34, 44, -40, -6); x.closePath();
    x.fillStyle = '#fffdfb'; x.fill(); x.save(); x.clip();
    x.fillStyle = 'rgba(150,120,160,.35)'; x.fillRect(-60, -60, 120, 26);
    const g = x.createLinearGradient(0, -46, 0, 46); g.addColorStop(0, '#1d3a63'); g.addColorStop(0.5, '#3f82c4'); g.addColorStop(1, '#bfe4ff');
    x.fillStyle = g; x.beginPath(); x.ellipse(-2, 0, 29, 42, 0, 0, 7); x.fill(); x.lineWidth = 4; x.strokeStyle = '#152c4c'; x.stroke();
    x.fillStyle = '#0c1c33'; x.beginPath(); x.ellipse(-2, 0, 12, 19, 0, 0, 7); x.fill();
    x.fillStyle = 'rgba(214,238,255,.75)'; x.beginPath(); x.ellipse(-2, 27, 16, 9, 0, 0, 7); x.fill(); x.restore();
    x.fillStyle = '#fff'; x.beginPath(); x.ellipse(-13 * s - 2, -19, 10, 13, 0, 0, 7); x.fill(); x.beginPath(); x.ellipse(11 * s, 16, 5, 6, 0, 0, 7); x.fill();
    // lash line, crease, lower lash, brow
    x.fillStyle = '#33202c'; x.beginPath(); x.moveTo(-46, -8); x.quadraticCurveTo(-28, -64, 10, -62); x.quadraticCurveTo(44, -58, 60, -20); x.quadraticCurveTo(48, -28, 44, -12); x.quadraticCurveTo(34, -46, 6, -47); x.quadraticCurveTo(-26, -46, -46, -8); x.fill();
    x.strokeStyle = '#33202c'; x.lineCap = 'round'; x.lineWidth = 3.5; x.beginPath(); x.moveTo(-18, 49); x.quadraticCurveTo(12, 54, 34, 34); x.stroke();
    x.lineWidth = 3; x.strokeStyle = 'rgba(150,84,78,.8)'; x.beginPath(); x.moveTo(-30, -66); x.quadraticCurveTo(6, -82, 42, -62); x.stroke();
    x.fillStyle = '#a87a3a'; x.beginPath(); x.moveTo(-40, -96); x.quadraticCurveTo(6, -122, 54, -92); x.quadraticCurveTo(6, -108, -40, -88); x.fill();
    const b = x.createRadialGradient(20, 76, 4, 20, 76, 40); b.addColorStop(0, 'rgba(255,120,110,.4)'); b.addColorStop(1, 'rgba(255,120,110,0)'); x.fillStyle = b; x.fillRect(-30, 36, 100, 80);
    x.restore();
  }
  x.strokeStyle = '#a4544c'; x.lineCap = 'round'; x.lineWidth = 5; x.beginPath(); x.moveTo(232, 372); x.quadraticCurveTo(256, 384, 282, 370); x.stroke();
  x.fillStyle = 'rgba(214,130,110,.75)'; x.beginPath(); x.ellipse(256, 322, 5, 3.5, 0, 0, 7); x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export interface Pose { speed: number; grounded: boolean; vy: number; dash: number; cast: number; castKind: number; aimPitch: number; focus: number }

export class Hero {
  root = new THREE.Group();
  extras = new THREE.Group(); // world-space cloth
  tip = new THREE.Vector3(); // staff crystal
  crystalColor = new THREE.Color(3.0, 1.75, 0.45);
  private hips = new THREE.Bone(); private chest = new THREE.Bone(); private head = new THREE.Bone();
  private armL = new THREE.Bone(); private armR = new THREE.Bone(); private foreL = new THREE.Bone(); private foreR = new THREE.Bone();
  private handL = new THREE.Bone(); private handR = new THREE.Bone(); private fing = new THREE.Bone();
  private legL = new THREE.Bone(); private legR = new THREE.Bone(); private shinL = new THREE.Bone(); private shinR = new THREE.Bone(); private footL = new THREE.Bone(); private footR = new THREE.Bone();
  private staff = new THREE.Group(); private katana: THREE.Mesh; private crystal: THREE.Mesh; private crystalMat: THREE.ShaderMaterial;
  private tailL: Cloth; private tailR: Cloth; private scarfA: Cloth; private scarfB: Cloth;
  private qt = new THREE.Quaternion(); private qa = new THREE.Quaternion(); private qb = new THREE.Quaternion(); private e = new THREE.Euler(); private m4 = new THREE.Matrix4();
  private phase = 0; private v = new THREE.Vector3(); private back = new THREE.Vector3(); private ctr = new THREE.Vector3();
  private smooth = { run: 0, air: 0, cast: 0, dash: 0 };

  constructor() {
    const { root, hips, chest, head, armL, armR, foreL, foreR, handL, handR, fing, legL, legR, shinL, shinR, footL, footR, staff } = this;
    // rest pose must match the coordinates body.ts sculpts in
    root.add(hips); hips.position.y = 0.86; hips.add(chest, legL, legR); chest.position.y = 0.1;
    chest.add(head, armL, armR); head.position.y = HEAD_Y - 0.96; armL.position.set(0.2, 0.36, 0); armR.position.set(-0.2, 0.36, 0);
    armL.add(foreL); armR.add(foreR); foreL.position.y = foreR.position.y = -0.27; foreL.add(handL); foreR.add(handR); handL.position.y = handR.position.y = -0.27; handR.add(fing); fing.position.y = -0.065;
    legL.position.x = 0.092; legR.position.x = -0.092; legL.add(shinL); legR.add(shinR); shinL.position.y = shinR.position.y = -0.4; shinL.add(footL); shinR.add(footR); footL.position.y = footR.position.y = -0.36;
    root.updateMatrixWorld(true);
    const bones = [hips, chest, head, armL, armR, foreL, foreR, handL, handR, fing, legL, legR, shinL, shinR, footL, footR], skel = new THREE.Skeleton(bones), geo = sculptBody();
    for (const m of [mat, line]) {
      const mesh = new THREE.SkinnedMesh(geo, m);
      mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = m === mat;
      root.add(mesh); mesh.updateMatrixWorld(true); mesh.bind(skel);
    }
    const face = new THREE.Mesh(faceDecal(), new THREE.MeshBasicMaterial({ map: faceTexture(), transparent: true, color: '#f1e6ea', polygonOffset: true, polygonOffsetFactor: -2 }));
    head.add(face);

    // the fist wraps a rod running along the hand's z axis; the staff points up it
    const grip = new THREE.Group(), sg = sculptStaff();
    grip.position.set(0, -0.05, 0); grip.rotation.x = Math.PI / 2; handL.add(grip);
    const wood = new THREE.Mesh(sg, mat);
    wood.castShadow = true;
    staff.add(wood, new THREE.Mesh(sg, line));
    this.katana = new THREE.Mesh(sculptKatana(), new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.katana.visible = false;
    grip.add(staff, this.katana);
    this.crystalMat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, c: { value: this.crystalColor } },
      vertexShader: 'varying vec3 vN,vV; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalMatrix*normal; vV=-mv.xyz; gl_Position=projectionMatrix*mv; }',
      fragmentShader: 'varying vec3 vN,vV; uniform vec3 c; void main(){ float f=abs(dot(normalize(vN),normalize(vV))); gl_FragColor=vec4(c*(.5+.9*f)+vec3(1.)*pow(f,7.)*1.4,1.); }',
    });
    this.crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.062, 1).scale(1, 1.18, 0.8), this.crystalMat);
    this.crystal.position.set(0, 0.735, 0);
    staff.add(this.crystal);

    // coat tails: two free panels, silver-piped, with a star knot in the outer corner
    const tails = (flip: number) => toon({ side: THREE.DoubleSide }, {
      key: 'tail' + flip, rim: 0.4, vPars: 'varying vec2 vC2;', vPos: 'vC2=uv;', fPars: 'varying vec2 vC2; float ln(vec2 p,vec2 a,vec2 b){vec2 q=p-a,r=b-a;return length(q-r*clamp(dot(q,r)/dot(r,r),0.,1.));}',
      color: /* glsl */ `{ vec2 u=vC2; ${flip ? 'u.x=1.-u.x;' : ''} vec3 c=mix(${glc(C.coatDk)},${glc(C.coat)},.45+.55*vn2(vec2(u.x*8.,u.y*1.5))); float e=min(min(u.x*1.0,(1.-u.x)*1.0),u.y*1.7);
        float w=max(fwidth(e),.002); float pipe=1.-smoothstep(.058-w,.058+w,e);
        vec2 q=(u-vec2(.30,.17))*vec2(1.,1.75); float d=min(min(ln(q,vec2(-.14,-.13),vec2(.13,.15)),ln(q,vec2(-.14,.12),vec2(.13,-.12))),min(ln(q,vec2(0.,-.2),vec2(0.,.22)),abs(max(abs(q.x),abs(q.y))-.09)));
        pipe=max(pipe,1.-smoothstep(.013,.013+max(fwidth(d),.004),d)); c=mix(c,${glc(C.trim)},pipe); if(${flip ? '' : '!'}gl_FrontFacing) c=${glc(C.lining)}*(.85+.3*u.y); diffuseColor.rgb=c; }`,
    });
    this.tailL = new Cloth(9, 10, 0.077, (r) => 0.044 + r * 0.0042, tails(0), 1.5, 0.16);
    this.tailR = new Cloth(9, 10, 0.077, (r) => 0.044 + r * 0.0042, tails(1), 1.5, 0.16);
    const scarfMat = toon({ side: THREE.DoubleSide }, { key: 'scarf', rim: 0.35, vPars: 'varying vec2 vC2;', vPos: 'vC2=uv;', fPars: 'varying vec2 vC2;', color: `{ float fr=.05+.09*vn2(vec2(vC2.x*17.,3.)); if(vC2.y<fr) discard; diffuseColor.rgb=mix(${glc(C.scarfDk)},${glc(C.scarf)},smoothstep(.1,.6,vn2(vec2(vC2.x*5.+vC2.y*2.,vC2.y*2.)))); }` });
    this.scarfA = new Cloth(5, 13, 0.082, () => 0.042, scarfMat, 5.2);
    this.scarfB = new Cloth(4, 9, 0.078, () => 0.036, scarfMat, 4.4);
    this.extras.add(this.tailL.mesh, this.tailR.mesh, this.scarfA.mesh, this.scarfB.mesh);
  }

  setVisible(v: boolean) { this.root.visible = this.extras.visible = v; }

  update(dt: number, t: number, p: Pose) {
    const L = THREE.MathUtils.lerp, D = (a: number, b: number, k: number) => L(a, b, 1 - Math.exp(-k * dt)), s = this.smooth;
    const run = Math.min(1, p.speed / 8);
    s.run = D(s.run, p.grounded ? run : 0, 12); s.air = D(s.air, p.grounded ? 0 : 1, 12); s.cast = D(s.cast, p.cast > 0 ? 1 : 0, p.cast > 0 ? 26 : 9); s.dash = D(s.dash, p.dash > 0 ? 1 : 0, 18);
    this.phase += dt * (5 + p.speed * 1.15) * (p.speed > 0.4 ? 1 : 0);
    const ph = this.phase, S = Math.sin(ph), Co = Math.cos(ph), r = s.run, br = Math.sin(t * 1.9);
    // casting stands side-on: feet planted wide, torso turned away, head over the leading shoulder
    const c = s.cast, st = c * (1 - r), iai = p.castKind === 4 && p.cast > 0;
    this.hips.position.y = 0.88 + Math.abs(Co) * 0.055 * r - 0.03 * r + br * 0.006 - s.dash * 0.14 - st * 0.075;
    this.hips.rotation.set(0.12 * r + s.dash * 0.55 + s.air * 0.05, S * 0.14 * r - st * 0.72, 0);
    this.chest.rotation.set(0.10 * r + c * 0.03, -S * 0.22 * r * (1 - c) - c * (0.92 + 0.2 * r) + 0.16 * (1 - c), br * 0.008 + st * 0.05);
    this.head.rotation.set(-0.14 * r - s.dash * 0.4 - p.aimPitch * 0.35 - c * 0.04, c * 0.92 + S * 0.08 * r - 0.16 * (1 - c), 0);
    const leg = (g: THREE.Object3D, sh: THREE.Object3D, sg: number) => {
      const a = S * sg;
      g.rotation.set(L(-a * 0.95 * r - 0.1 * r, sg > 0 ? -0.75 : 0.25, s.air) + s.dash * (sg > 0 ? -0.7 : 0.7) + st * (sg > 0 ? -0.2 : 0.04), 0, sg * (0.03 + st * (sg > 0 ? 0.3 : 0.34)));
      sh.rotation.x = L(Math.max(0, Co * sg * 1.15 + 0.25) * r, sg > 0 ? 1.15 : 0.55, s.air) + st * (sg > 0 ? 0.3 : 0.12);
    };
    leg(this.legL, this.shinL, 1); leg(this.legR, this.shinR, -1);
    // The staff lives in the left hand. Swing pose first, then blend to directions given in the hero's own frame (x = left, z = ahead).
    const recoil = Math.max(0, p.cast - 0.72) * 0.6, raise = p.castKind === 1 || p.castKind === 5 ? 0.5 : 0, up = 0.3 + p.aimPitch * 0.9 + raise - recoil;
    this.armL.rotation.set(-0.42 + S * 0.35 * r + s.dash * 0.6, 0, 0.36 + s.air * 0.25); this.foreL.rotation.set(-0.62 - 0.1 * r, 0, 0); this.handL.rotation.set(1.04 + 0.4 * r - S * 0.1 * r - s.dash * 0.8 - Math.PI / 2, 0.2, 0);
    this.armR.rotation.set(-S * 0.85 * r + 0.05 + s.dash * 0.9 - s.air * 0.3, 0, -0.16 - s.air * 0.55 - s.dash * 0.3); this.foreR.rotation.set(-0.25 - 0.65 * r, 0, 0); this.handR.rotation.set(-0.15, 0, 0); this.fing.rotation.z = L(0.35, -0.25, c);
    if (c > 0.002) {
      const torso = this.qt.setFromEuler(this.hips.rotation).multiply(this.qb.setFromEuler(this.chest.rotation)), top = torso.clone();
      const aim = (bone: THREE.Bone, parent: THREE.Quaternion, x: number, y: number, z: number) => {
        this.v.set(x, y, z).normalize().applyQuaternion(this.qa.copy(parent).invert());
        this.qa.setFromUnitVectors(DOWN, this.v); bone.quaternion.slerp(this.qa, c); return parent.multiply(bone.quaternion);
      };
      const arm = aim(this.armL, torso, -0.2, up, 1); aim(this.foreL, arm, -0.3, up + 0.06, 1);
      // fist closed on the shaft: the hand's z axis runs up the staff, which leans toward the target
      const Z = new THREE.Vector3(-0.26 + raise * 0.2, 1, 0.34 - recoil).normalize(), Yh = new THREE.Vector3(0.3, -up, -1).addScaledVector(Z, -new THREE.Vector3(0.3, -up, -1).dot(Z)).normalize();
      this.qb.setFromRotationMatrix(this.m4.makeBasis(new THREE.Vector3().crossVectors(Yh, Z), Yh, Z)).premultiply(this.qa.copy(arm).invert());
      this.handL.quaternion.slerp(this.qb, c);
      // free arm swept back and low, fingers spread
      const low = aim(this.armR, top, 0.62, -0.74, -0.3); aim(this.foreR, low, 0.3, -0.92, 0.02); this.handR.rotation.x = L(-0.15, -0.3, c);
    }
    this.katana.visible = iai; this.staff.visible = !iai;
    if (iai) {
      // draw from the hip, rip across, hold the follow-through
      const q = 1 - p.cast, d = THREE.MathUtils.smoothstep(q, 0.16, 0.26), d2 = THREE.MathUtils.smoothstep(q, 0.3, 0.38), sw = d - d2 * 1.0 + THREE.MathUtils.smoothstep(q, 0.44, 0.5);
      this.hips.position.y -= 0.1; this.hips.rotation.set(0.32, 0, 0); this.chest.rotation.set(0.22, L(-0.85, 0.6, sw), L(0, 0.12, sw)); this.head.rotation.set(-0.4, L(0.7, -0.45, sw), 0);
      this.armL.rotation.set(L(-0.75, -1.45, d), 0, L(-1.05, 1.25, sw)); this.foreL.rotation.set(L(-0.9, -0.12, d), 0, 0); this.handL.rotation.set(L(2.3, Math.PI / 2 + 1.1, d) - Math.PI / 2, 0, 0);
      this.armR.rotation.set(0.35, 0, -0.5); this.foreR.rotation.set(-1.1, 0, 0);
      this.legR.rotation.set(-0.95, 0, -0.05); this.shinR.rotation.x = 1.0; this.legL.rotation.set(0.7, 0, 0.05); this.shinL.rotation.x = 0.35;
    }
    const foot = (f: THREE.Bone, l: THREE.Bone, k: THREE.Bone) => { f.rotation.x = THREE.MathUtils.clamp(-(l.rotation.x + k.rotation.x + this.hips.rotation.x) * (1 - s.air * 0.8) + s.air * 0.45, -0.6, 0.7); };
    foot(this.footL, this.legL, this.shinL); foot(this.footR, this.legR, this.shinR);
    this.crystal.rotation.y = t * 1.6;
    this.crystal.scale.setScalar(1 + s.cast * 0.35);
    this.root.updateMatrixWorld(true);
    this.crystal.getWorldPosition(this.tip);

    this.back.set(0, 0, -1).applyQuaternion(this.root.quaternion);
    this.ctr.copy(this.root.position);
    const m = this.chest.matrixWorld, h = this.hips.matrixWorld;
    this.back.set(0, 0, -1).transformDirection(h); this.ctr.y = this.root.position.y;
    const waist = (a: number, o: THREE.Vector3) => o.set(Math.sin(a) * 0.196, -0.035, Math.cos(a) * 0.168).applyMatrix4(h);
    this.tailL.update(dt, t, (i, o) => waist(0.66 + (i / 8) * 2.44, o), this.ctr, this.back, 0.15);
    this.tailR.update(dt, t + 1.7, (i, o) => waist(-0.66 - ((8 - i) / 8) * 2.44 + 0, o), this.ctr, this.back, 0.15);
    this.scarfA.update(dt, t + 2, (i, o) => { o.set(0.095 - i * 0.012, 1.475 - 0.96 - i * 0.022, -0.115 - i * 0.008).applyMatrix4(m); }, this.ctr, this.back, 0.1);
    this.scarfB.update(dt, t + 5, (i, o) => { o.set(0.06 - i * 0.012, 1.45 - 0.96 - i * 0.02, -0.13 - i * 0.006).applyMatrix4(m); }, this.ctr, this.back, 0.1);
  }
}
