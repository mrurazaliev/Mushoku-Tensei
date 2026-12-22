import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SUN, U, glc } from '../render/shared';
import { toon } from '../render/toon';
import { GROUND, SPAWN, ZONES, canyonX, groundMaterial, heightAt, islandGeometry, noise2, onIsland, roadAt, slopeAt } from './Terrain';

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** Cards are lit with authored normals on both faces, so back faces never go dark. */
function keepNormals(m: THREE.Material) {
  const orig = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    orig.call(m, s, r);
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;');
  };
}

// ---------------------------------------------------------------- grass
const SPREAD = 47, FL_R = 40;
/** wraps a tile offset to the copy nearest the carpet centre */
const WRAP = (off: string, r: number) => `vec2 bp=${off}+${(2 * r).toFixed(1)}*floor((uGrass-${off})/${(2 * r).toFixed(1)}+.5); vec4 mp=texture2D(uMap,bp/240.+.5); float edge=smoothstep(${r.toFixed(1)},${(r * 0.72).toFixed(1)},length(bp-uGrass));`;
export class Grass {
  mesh: THREE.Mesh;
  private geo: THREE.InstancedBufferGeometry;
  readonly max = 50000;

  constructor() {
    const g = (this.geo = new THREE.InstancedBufferGeometry());
    // a tuft of three curved blades; z carries the blade index
    const P: number[] = [], I: number[] = [];
    for (let i = 0; i < 3; i++) { P.push(-1, 0, i, 1, 0, i, -0.72, 0.5, i, 0.72, 0.5, i, 0, 1, i); I.push(...[0, 1, 2, 1, 3, 2, 2, 3, 4].map((v) => v + i * 5)); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(15).fill([0, 1, 0]).flat(), 3));
    g.setIndex(I);
    // offsets live in one tile that repeats around the camera; the baked map decides what grows where
    const rnd = rng(77), off = new Float32Array(this.max * 4), aux = new Float32Array(this.max * 2);
    for (let n = 0; n < this.max; n++) { off.set([rnd() * 2 * SPREAD, 0, rnd() * 2 * SPREAD, rnd() * Math.PI * 2], n * 4); aux.set([0.2 + rnd() * 0.24, rnd()], n * 2); }
    g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4));
    g.setAttribute('aAux', new THREE.InstancedBufferAttribute(aux, 2));
    const m = toon({ side: THREE.DoubleSide }, {
      key: 'grass', rim: 0,
      vPars: 'attribute vec4 aOff; attribute vec2 aAux; varying vec3 vB;',
      vPos: /* glsl */ `{
        ${WRAP('aOff.xz', SPREAD)} float k=position.y; float hgt=(aAux.x+vn2(bp*.15)*.28)*(.75+.5*h11(position.z+aAux.y*31.))*edge;
        hgt*=smoothstep(aAux.y*.72,aAux.y*.72+.25,mp.b); vec3 b=vec3(bp.x,mp.r-.04,bp.y); float ba=aOff.w+position.z*2.1; b.xz+=vec2(cos(ba*1.7),sin(ba*1.7))*(.05+.13*position.z*.5);
        vec4 sc=texture2D(uScorch,b.xz/240.+.5); hgt*=1.-smoothstep(.1,.5,sc.r)*.92;
        float dist=length(cameraPosition-b); float w=.019*(1.+dist*.06);
        vec2 d=vec2(cos(ba),sin(ba));
        transformed=b+vec3(d.x*position.x*w,k*hgt,d.y*position.x*w); if(hgt<.03) transformed=vec3(0.,-999.,0.);
        float gust=vn2(b.xz*.11-vec2(uTime*1.5,uTime*.8)); float fl2=sin(uTime*3.1+b.x*1.7+b.z)*.05;
        vec2 bend=vec2(.8,.45)*(gust*gust*.75+fl2)+vec2(-d.y,d.x)*.22;
        vec2 pd=b.xz-uPlayer.xz; float pl=length(pd); bend+=pd/max(pl,.1)*smoothstep(1.1,.15,pl)*1.1*step(abs(uPlayer.y-b.y),1.);
        for(int i=0;i<4;i++){ vec2 q=b.xz-uPush[i].xz; float l=length(q); bend+=q/max(l,.1)*uPush[i].w*smoothstep(16.,2.,l)*2.2; }
        bend=clamp(bend,-1.7,1.7); float kk=k*k*hgt; transformed.xz+=bend*kk; transformed.y-=dot(bend,bend)*kk*.24;
        vB=vec3(k,aAux.y,gust);
      }`,
      fPars: GROUND + 'varying vec3 vB;',
      color: /* glsl */ `{
        vec2 p=vWp.xz; vec3 c=turf(p); c=mix(c*.62,c*1.24+vec3(.05,.045,0.),vB.x); c+=smoothstep(.62,.9,vB.z)*vB.x*vec3(.10,.10,.03);
        float cs=cloudShade(p); c*=mix(.70,1.,cs); c=mix(c*vec3(.96,.98,1.05),c,cs);
        c=mix(c,${glc('#3a2f26')},smoothstep(.1,.5,scorchAt(p).r)*.85); diffuseColor.rgb=c; }`,
    });
    keepNormals(m);
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.add(this.flowers());
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }

  /** Wildflowers: open blooms and lavender spikes, drifting thickest along the path. */
  private flowers() {
    const grp = new THREE.Group();
    const scatter = (n: number, seed: number) => {
      const rnd = rng(seed), o = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) o.set([rnd() * 2 * FL_R, rnd(), rnd() * 2 * FL_R, rnd() * 7], i * 4);
      return new THREE.InstancedBufferAttribute(o, 4);
    };
    const add = (pos: number[], idx: number[], off: THREE.InstancedBufferAttribute, cut: number, key: string, size: string, color: string) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(pos.length / 3).fill([0, 1, 0]).flat(), 3));
      g.setIndex(idx); g.setAttribute('aOff', off);
      const m = toon({ side: THREE.DoubleSide }, {
        key, rim: 0, vPars: 'attribute vec4 aOff; varying vec3 vF;',
        // drifts gather along the road and in patches across the downs
        vPos: `{ ${WRAP('aOff.xz', FL_R)} float hh=fract(aOff.w*7.13); vec4 sc=texture2D(uScorch,bp/240.+.5); float near=smoothstep(11.,3.5,mp.g)*.16;
          float live=(1.-smoothstep(.05,.3,sc.r))*edge*step(.35,mp.b)*step(${cut.toFixed(2)}-near+aOff.y*.16,vn2(bp*.16+${(cut * 40).toFixed(1)})); float kind=floor(vn2(bp*.09+7.)*7.)+fract(aOff.w)*.98; float g=vn2(bp*.11-vec2(uTime*1.5,uTime*.8));
          float yaw=aOff.w*40.; vec3 q=position; q.xz=mat2(cos(yaw),sin(yaw),-sin(yaw),cos(yaw))*q.xz; vF=vec3(length(position.xz),kind,position.y); ${size}
          vec2 pd=bp-uPlayer.xz; float pl=length(pd); transformed+=vec3(bp.x,mp.r,bp.y)+vec3(.8,0.,.45)*g*g*transformed.y*.5+vec3(pd.x,0.,pd.y)/max(pl,.1)*smoothstep(1.,.2,pl)*transformed.y; if(live<.05) transformed=vec3(0.,-999.,0.); }`,
        fPars: 'varying vec3 vF;', color,
      });
      keepNormals(m);
      const f = new THREE.Mesh(g, m);
      g.instanceCount = off.count; f.frustumCulled = false; f.receiveShadow = true;
      this.blooms.push(g); grp.add(f);
    };
    // bloom: five notched petals, cupped, on a thin stem
    const pos: number[] = [0, 0.06, 0], idx: number[] = [], P = 25;
    for (let i = 0; i < P; i++) { const a = (i / P) * 6.2832, r = 0.36 + 0.64 * Math.pow(Math.abs(Math.cos(a * 2.5)), 0.6); pos.push(Math.cos(a) * r, 0.3 * r * r, Math.sin(a) * r); idx.push(0, ((i + 1) % P) + 1, i + 1); }
    const st = pos.length / 3; pos.push(-0.05, 0, 0, 0.05, 0, 0, 0.05, -9, 0, -0.05, -9, 0); idx.push(st, st + 1, st + 2, st, st + 2, st + 3);
    add(pos, idx, scatter(3600, 80), 0.56, 'bloom',
      `float s=(.026+.022*hh)*live; float hgt=(.38+.34*fract(aOff.w*3.7))*live; float t=(.75+g*.4)*step(-.5,position.y); q.yz=mat2(cos(t),sin(t),-sin(t),cos(t))*q.yz; transformed=vec3(q.x*s,position.y<-.5?0.:hgt+q.y*s,q.z*s);`,
      `{ float k=mod(floor(vF.y)+step(.7,fract(vF.y*5.3))*2.,7.); vec3 c=k<3.?${glc('#fbf7ec')}:(k<4.?${glc('#b9a3d8')}:(k<5.?${glc('#f2cf5a')}:(k<6.?${glc('#fbf7ec')}:${glc('#e8a89c')})));
        c*=.86+.2*smoothstep(.3,.9,vF.x); c=mix(${glc('#ffb71a')},c,smoothstep(.24,.29,vF.x)); diffuseColor.rgb=vF.z<-.2?${glc('#5d9a3c')}:c; }`);
    // lavender: a spike of stacked whorls
    const lp: number[] = [], li: number[] = [];
    for (let k = 0; k < 6; k++) { const y = 0.45 + k * 0.1, r = 0.085 * (1 - k * 0.11), b = lp.length / 3; for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.2832 + k * 0.6; lp.push(Math.cos(a) * r, y, Math.sin(a) * r); } lp.push(0, y + 0.13, 0); for (let i = 0; i < 4; i++) li.push(b + i, b + 4, b + ((i + 1) % 4)); }
    { const b = lp.length / 3; lp.push(-0.014, 0, 0, 0.014, 0, 0, 0, 0.5, 0); li.push(b, b + 1, b + 2); }
    add(lp, li, scatter(900, 23), 0.66, 'lavender', `float s=(.55+.3*hh)*live; transformed=q*s;`,
      `{ float k=smoothstep(.45,1.1,vF.z); diffuseColor.rgb=vF.z<.44?${glc('#6aa348')}:mix(${glc('#77689f')},${glc('#b7a3d2')},k); }`);
    return grp;
  }
  private blooms: THREE.InstancedBufferGeometry[] = [];
  setDensity(k: number) {
    this.geo.instanceCount = Math.floor(this.max * k);
    for (const b of this.blooms) b.instanceCount = Math.floor(b.getAttribute('aOff').count * (0.35 + 0.65 * k));
  }
}

// ---------------------------------------------------------------- trees
function leafTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d')!;
  const rnd = rng(5);
  for (let i = 0; i < 46; i++) {
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 88;
    x.save();
    x.translate(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
    x.rotate(a + rnd() * 1.4 - 0.7);
    const g = 175 + rnd() * 80;
    x.fillStyle = `rgb(${g},${g},${g})`;
    x.beginPath();
    x.moveTo(-26, 0); x.quadraticCurveTo(0, -17, 30, 0); x.quadraticCurveTo(0, 17, -26, 0);
    x.fill();
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

const NULL_MAT = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
let leafTex: THREE.Texture;

type Blob = [x: number, y: number, z: number, r: number, squash?: number];
type Palette = { key: string; c: [string, string, string] };
const OAK: Palette = { key: 'oak', c: ['#2f4d27', '#5f8038', '#a9b355'] }, GOLD: Palette = { key: 'gold', c: ['#4d5a24', '#8d9238', '#d2c263'] }, SAKURA: Palette = { key: 'sakura', c: ['#a85f86', '#e795b5', '#ffe3ea'] };

/** Leaf clouds: camera-facing cards lit with the normals of the flattened blob they belong to. */
function canopyGeometry(blobs: Blob[], perBlob: number, seed: number) {
  const rnd = rng(seed), pos: number[] = [], nor: number[] = [], uv: number[] = [], ctr: number[] = [], idx: number[] = [];
  const top = Math.max(...blobs.map((b) => b[1] + b[3])), bot = Math.min(...blobs.map((b) => b[1] - b[3]));
  let v = 0;
  for (const [bx, by, bz, br, sq = 0.82] of blobs)
    for (let i = 0; i < perBlob; i++) {
      const n = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1).normalize();
      const r = br * (0.72 + rnd() * 0.32), sz = br * (0.36 + rnd() * 0.22), rot = rnd() * 6.283;
      const c = [bx + n.x * r, by + n.y * r * sq, bz + n.z * r], ly = n.y * 0.5 + 0.5;
      const nn = n.clone().multiply(new THREE.Vector3(1, 1 / sq, 1)).add(new THREE.Vector3(0, 0.25, 0)).normalize();
      // z = light level: half from the whole crown, half from this layer, so tiers read as separate clouds
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        pos.push((a * Math.cos(rot) - b * Math.sin(rot)) * sz, (a * Math.sin(rot) + b * Math.cos(rot)) * sz, ((c[1] - bot) / (top - bot)) * 0.5 + ly * 0.5);
        nor.push(nn.x, nn.y, nn.z); uv.push(a * 0.5 + 0.5, b * 0.5 + 0.5); ctr.push(c[0], c[1], c[2]);
      }
      idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
      v += 4;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aC', new THREE.Float32BufferAttribute(ctr, 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (top + bot) / 2, 0), 999);
  return g;
}
function leafMaterial(p: Palette) {
  leafTex ??= leafTexture();
  const m = toon({ map: leafTex, alphaTest: 0.45, side: THREE.DoubleSide }, {
    key: 'leaf' + p.key, rim: 0.22,
    vPars: 'attribute vec3 aC; varying float vH; varying float vTn;',
    vPos: /* glsl */ `{ mat3 vm=mat3(viewMatrix); vec3 rt=vec3(vm[0][0],vm[1][0],vm[2][0]),upv=vec3(vm[0][1],vm[1][1],vm[2][1]);
      mat4 M=modelMatrix;
#ifdef USE_INSTANCING
      M=modelMatrix*instanceMatrix;
#endif
      vec3 wc=(M*vec4(aC,1.)).xyz; float sw=sin(uTime*1.3+wc.x*.4+wc.y*.5)*.10+sin(uTime*2.9+aC.x*3.+aC.z*2.)*.04; float ss_=dot(M[0].xyz,M[0].xyz);
      transformed=aC+transpose(mat3(M))*(rt*position.x+upv*position.y)/sqrt(ss_)+vec3(sw,sw*.3,sw*.5); vH=position.z; vTn=h21(floor(M[3].xz)); }`,
    fPars: 'varying float vH; varying float vTn;',
    color: /* glsl */ `{ float l=diffuseColor.r; float n=vn3(vWp*.55); vec3 c=mix(${glc(p.c[0])},${glc(p.c[1])},smoothstep(.16,.56,vH+(n-.5)*.4)); c=mix(c,${glc(p.c[2])},smoothstep(.58,.92,vH+(l-.8)*.9)); diffuseColor.rgb=c*(.8+.25*l)*mix(vec3(.86,.92,.9),vec3(1.1,1.04,.96),vTn); }`,
  });
  keepNormals(m);
  return m;
}

/** Tapered, bending limbs with buttress roots. */
function trunk(h: number, r: number, seed: number, spread: number, forks: number) {
  const rnd = rng(seed);
  const tube = (pts: THREE.Vector3[], r0: number, r1: number, root = false) => {
    const S = root ? 14 : 7, c = new THREE.CatmullRomCurve3(pts), g = new THREE.TubeGeometry(c, 12, 1, S), p = g.attributes.position, q = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const t = Math.floor(i / (S + 1)) / 12, o = c.getPointAt(Math.min(1, t)), a = ((i % (S + 1)) / S) * Math.PI * 2;
      const fl = root ? Math.max(0, 0.24 - t) * 5.5 * (0.45 + 0.55 * Math.max(0, Math.cos(a * 5 + seed))) : 0;
      q.fromBufferAttribute(p, i).sub(o).multiplyScalar((r0 + (r1 - r0) * Math.pow(t, 0.8)) * (1 + (root ? 0.10 * Math.cos(a * 5 + seed + t * 3) : 0)) + fl * r0).add(o);
      p.setXYZ(i, q.x, q.y, q.z);
    }
    g.computeVertexNormals();
    return g;
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const lean = (rnd() - 0.5) * h * 0.16, top = V(lean * 0.5, h * 0.74, lean * 0.4), parts = [tube([V(0, -0.7, 0), V(-lean * 0.35, h * 0.24, 0.1), V(lean * 0.5, h * 0.5, -0.1), top], r, r * 0.5, true)];
  for (let i = 0; i < forks; i++) {
    const a = (i / forks) * 6.283 + rnd() * 0.7, y = h * (0.42 + ((i * 0.618) % 1) * 0.28), l = spread * (0.72 + rnd() * 0.3), k = (y / h - 0.42) * 0.5;
    parts.push(tube([V(lean * k, y, 0), V(Math.cos(a) * l * 0.42, y + h * 0.13, Math.sin(a) * l * 0.42), V(Math.cos(a) * l, y + h * (0.2 + rnd() * 0.1), Math.sin(a) * l)], r * 0.44, r * 0.13));
  }
  return mergeGeometries(parts)!;
}

const BARK = () => toon({}, {
  key: 'bark', rim: 0.35,
  color: `{ float n=vn3(vOp*vec3(6.,.8,6.)); float gr=smoothstep(.04,.13,abs(vn3(vOp*vec3(4.,.5,4.)+7.)-.5)); diffuseColor.rgb=mix(${glc('#46362b')},${glc('#8c7156')},smoothstep(.35,.65,n))*mix(.6,1.,gr); diffuseColor.rgb=mix(diffuseColor.rgb,${glc('#6f8240')},smoothstep(.55,.66,vn3(vOp*1.6))*smoothstep(3.2,0.,vOp.y)*.85); }`,
});

interface Species { trunk: THREE.BufferGeometry; leaf: THREE.BufferGeometry; shade: THREE.BufferGeometry; mat: THREE.Material; r: number }
/** Canopies are stacked clouds: a low wide skirt, a middle tier, then a domed crown. */
function species(kind: 'oak' | 'gold' | 'sakura', seed: number, cards: number): Species {
  const rnd = rng(seed), pal = { oak: OAK, gold: GOLD, sakura: SAKURA }[kind], sak = kind === 'sakura', h = 8, blobs: Blob[] = [], spread = sak ? 4.5 : 4;
  const tier = (n: number, y: number, rr: number, br: number, sq: number, off: number) => { for (let i = 0; i < n; i++) { const a = off + (i / n) * 6.283 + rnd() * 0.45; blobs.push([Math.cos(a) * rr * (0.85 + rnd() * 0.3), h * (y + (rnd() - 0.5) * 0.09), Math.sin(a) * rr * (0.85 + rnd() * 0.3), br * (0.85 + rnd() * 0.35), sq]); } };
  if (sak) { tier(7, 0.66, 4.3, 1.55, 0.56, 0); tier(5, 0.86, 2.7, 1.7, 0.6, 0.6); tier(2, 1.03, 0.9, 1.8, 0.66, 0.2); }
  else { tier(6, 0.68, 3.5, 1.65, 0.62, 0); tier(5, 0.9, 2.5, 1.75, 0.68, 0.5); tier(3, 1.1, 1.1, 1.75, 0.76, 0.2); }
  return {
    trunk: trunk(h, sak ? 0.42 : 0.6, seed + 3, spread, sak ? 6 : 6), leaf: canopyGeometry(blobs, cards, seed + 9), mat: leafMaterial(pal), r: sak ? 0.42 : 0.6,
    shade: mergeGeometries(blobs.map(([x, y, z, r, q = 0.8]) => new THREE.IcosahedronGeometry(r * 0.94, 1).scale(1, q, 1).translate(x, y, z)))!,
  };
}

function makeTree(h: number, s: Species, bark: THREE.Material) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(s.trunk, bark), new THREE.Mesh(s.leaf, s.mat));
  g.scale.setScalar(h / 8);
  return g;
}

export interface TreeSpot { x: number; z: number; r: number; h: number; sakura: boolean }

/** Forest around the outpost, cherry groves by the sanctuary, lone old oaks on the downs. Sightlines to the landmarks stay open. */
export function buildForest(scene: THREE.Scene): TreeSpot[] {
  const rnd = rng(4242), spots: (TreeSpot & { v: number })[] = [], [cit, bri, san, out] = ZONES;
  const clear = (x: number, z: number) => [cit, bri, san].some((q) => { const dx = q.x - SPAWN.x, dz = q.z - SPAWN.z, l = Math.hypot(dx, dz), t = ((x - SPAWN.x) * dx + (z - SPAWN.z) * dz) / l; return t > -4 && t < l && Math.abs((x - SPAWN.x) * dz - (z - SPAWN.z) * dx) / l < (q === cit ? 15 : 5.5); });
  const put = (x: number, z: number, h: number, sakura: boolean) => spots.push({ x, z, h, sakura, r: ((sakura ? 0.42 : 0.6) * h) / 8 + 0.08, v: Math.floor(rnd() * (sakura ? 2 : 3)) });
  // framing trees, placed by eye
  for (const [x, z, h, s] of [[-13.5, 47, 9.6, 1], [15.5, 50, 9.2, 1], [-34, 33, 11, 0], [33, 30, 10.5, 0], [-33.5, -60, 9.5, 1], [-60, -43, 10, 1], [-32.5, -45, 8.6, 1], [-55, -63, 9, 1], [38, 4, 9.5, 0], [81, -28, 9, 1], [93, -8, 9.4, 1], [46, 46, 10, 1]]) put(x, z, h, !!s);
  for (let i = 0; i < 4200 && spots.length < 92; i++) {
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 106, x = Math.cos(a) * r, z = Math.sin(a) * r, dOut = Math.hypot(x - out.x, z - out.z), dSan = Math.hypot(x - san.x, z - san.z);
    if (!onIsland(x, z, 5) || roadAt(x, z) < 4.6 || slopeAt(x, z) > 0.55 || Math.hypot(x / 34, (z + 2) / 40) < 1.3 || clear(x, z) || dOut < 15 || dSan < 13.5 || (Math.abs(x - canyonX(z)) < 13 && z < 40)) continue;
    const grove = noise2(x * 0.045 + 60, z * 0.045), wood = dOut < 40, want = wood ? 0.95 : dSan < 34 ? 0.8 : grove > 0.55 ? 0.7 : 0.1;
    if (rnd() > want || spots.some((q) => Math.hypot(q.x - x, q.z - z) < (wood ? 6.4 : 8.6))) continue;
    put(x, z, 7.4 + rnd() * 4 + (wood ? 1 : 0), wood ? rnd() < 0.08 : dSan < 36 || noise2(x * 0.03 + 5, z * 0.03) > 0.6);
  }
  const bark = BARK(), kinds = [species('oak', 101, 58), species('oak', 173, 58), species('gold', 239, 58), species('sakura', 311, 60), species('sakura', 389, 60)];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  kinds.forEach((k, ki) => {
    const L = spots.filter((t) => (t.sakura ? 3 + t.v : t.v) === ki);
    if (!L.length) return;
    const parts = [new THREE.InstancedMesh(k.trunk, bark, L.length), new THREE.InstancedMesh(k.leaf, k.mat, L.length), new THREE.InstancedMesh(k.shade, NULL_MAT, L.length)];
    L.forEach((t, i) => { const s = t.h / 8; m.compose(new THREE.Vector3(t.x, heightAt(t.x, t.z) - 0.12, t.z), q.setFromAxisAngle(up, t.x * 1.7 + t.z), new THREE.Vector3(s, s, s)); parts.forEach((p) => p.setMatrixAt(i, m)); });
    parts[0].castShadow = parts[0].receiveShadow = parts[2].castShadow = true;
    parts.forEach((p) => { p.frustumCulled = false; scene.add(p); });
    // the shade stand-in exists only for the shadow map
    const sh = parts[2]; sh.count = 0; sh.onBeforeShadow = () => { sh.count = L.length; }; sh.onAfterShadow = () => { sh.count = 0; };
  });
  scene.add(bushes(spots), petals(spots.filter((t) => t.sakura)), shafts(spots));
  return spots;
}

/** Shrubs crowding the feet of the ruins and the skirts of the wood. */
function bushes(trees: TreeSpot[]) {
  const rnd = rng(61), blobs: Blob[] = [], at: [number, number, number][] = [[-9.6, 19.2, 1.0], [-12.4, 27.4, 1.0], [-23, 25.4, 1.4], [11.2, 23.8, 1.1], [24, 24.4, 1.3], [13.2, 9.2, 1.1], [-26.6, 12, 1.3], [17.4, 5.8, 1.1], [27.4, 8.6, 1.2], [13.6, -8.4, 1.4], [16.2, -11, 1.2], [-14.4, -4.8, 1.3], [-13.6, 3.4, 1.0], [24.6, -12.4, 1.4], [-12, -19, 1.3]];
  for (let i = 0; i < 700 && at.length < 74; i++) {
    const t = trees[Math.floor(rnd() * trees.length)], a = rnd() * 6.283, d = 2 + rnd() * 5, x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
    if (onIsland(x, z, 3) && roadAt(x, z) > 4 && slopeAt(x, z) < 0.8) at.push([x, z, 0.7 + rnd() * 0.7]);
  }
  for (const [x, z, r] of at)
    for (let i = 0; i < 4; i++) { const a = i * 1.9 + rnd(), d = i ? r * 0.75 : 0, q = r * (i ? 0.62 + rnd() * 0.2 : 0.95), bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d; blobs.push([bx, heightAt(bx, bz) + q * 0.5, bz, q]); }
  // shade each shrub by its own height, not by its altitude on the island
  const g = canopyGeometry(blobs, 22, 17), p = g.attributes.position, c = g.attributes.aC;
  for (let i = 0; i < p.count; i++) { const b = blobs[Math.floor(i / 88)]; p.setZ(i, 0.5 + (0.5 * (c.getY(i) - b[1])) / b[3] + 0.05); }
  const m = new THREE.Mesh(g, leafMaterial(OAK));
  m.frustumCulled = false;
  return m;
}

/** Cherry petals drifting down from every blossom tree. */
function petals(trees: TreeSpot[]) {
  const per = 22, n = trees.length * per, g = new THREE.InstancedBufferGeometry(), rnd = rng(12), o = new Float32Array(n * 4), e = new Float32Array(n * 2);
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 0, -0.55, 0.15, 1, 0, 0, 0, 0.55, 0.15], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  trees.forEach((t, k) => { for (let i = 0; i < per; i++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 5 * (t.h / 8); o.set([t.x + Math.cos(a) * r, heightAt(t.x, t.z), t.z + Math.sin(a) * r, rnd()], (k * per + i) * 4); e.set([t.h * 0.8, rnd()], (k * per + i) * 2); } });
  g.setAttribute('aO', new THREE.InstancedBufferAttribute(o, 4)); g.setAttribute('aE', new THREE.InstancedBufferAttribute(e, 2)); g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: U as never,
    vertexShader: `attribute vec4 aO; attribute vec2 aE; uniform float uTime; varying float vS;
      void main(){ float sp=.075+.05*aE.y; float t=fract(uTime*sp+aO.w); vec3 p=aO.xyz; float ph=aO.w*40.; p.y+=aE.x*(1.-t); p.x+=t*4.5+sin(uTime*1.4+ph)*.5; p.z+=t*2.4+cos(uTime*1.1+ph)*.5;
      float a=uTime*2.2+ph,b=uTime*1.6+ph*2.; vec3 q=position*.055*smoothstep(0.,.05,t)*smoothstep(1.,.93,t); q.xy=mat2(cos(a),sin(a),-sin(a),cos(a))*q.xy; q.yz=mat2(cos(b),sin(b),-sin(b),cos(b))*q.yz; vS=.5+.5*sin(b); gl_Position=projectionMatrix*viewMatrix*vec4(p+q,1.); }`,
    fragmentShader: `varying float vS; void main(){ gl_FragColor=vec4(mix(${glc('#dc87aa')},${glc('#ffe6ee')},vS),1.); }`,
  }));
  m.frustumCulled = false;
  return m;
}

/** Slanting sunbeams where light breaks through leaves and arches. */
function shafts(trees: TreeSpot[]) {
  const at: [number, number, number][] = [[0, 26, 3.4], [-19, 26, 2.2], [20, 8, 2.4], [-47, -50, 4], [-40, -44, 2], [57, -26, 3], [4, 0, 2.6]];
  trees.forEach((t, i) => { if (i % 4 === 1) at.push([t.x + 2.5, t.z - 1.5, 1.2 + (i % 5) * 0.35]); });
  const g = new THREE.InstancedBufferGeometry(), o = new Float32Array(at.length * 4);
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  at.forEach(([x, z, w], i) => o.set([x, heightAt(x, z), z, w], i * 4));
  g.setAttribute('aO', new THREE.InstancedBufferAttribute(o, 4)); g.instanceCount = at.length;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: U as never,
    vertexShader: `attribute vec4 aO; varying vec2 vU; varying float vA; varying float vI;
      void main(){ vec3 ax=vec3(${SUN.x.toFixed(4)},${SUN.y.toFixed(4)},${SUN.z.toFixed(4)}); vec3 c=aO.xyz+ax*9.; vec3 v=cameraPosition-c; vec3 s=normalize(cross(ax,v)); float d=length(v); vA=smoothstep(5.,14.,d)*smoothstep(130.,60.,d); vI=aO.x+aO.z; vU=position.xy;
      gl_Position=projectionMatrix*viewMatrix*vec4(aO.xyz+ax*(position.y*20.-1.)+s*position.x*aO.w,1.); }`,
    fragmentShader: `varying vec2 vU; varying float vA,vI; uniform float uTime; float h(float p){return fract(sin(p*127.1)*43758.5);} float n(float x){float i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(h(i),h(i+1.),f);}
      void main(){ float e=pow(max(0.,1.-abs(vU.x)),1.4); float s=.35+.65*smoothstep(.3,.7,n(vU.x*4.+vI+uTime*.12)*.6+n(vU.x*9.-uTime*.09)*.4); float a=e*s*smoothstep(0.,.18,vU.y)*smoothstep(1.,.35,vU.y)*vA; gl_FragColor=vec4(vec3(1.,.86,.58)*a*.16,1.); }`,
  }));
  m.frustumCulled = false; m.renderOrder = 4;
  return m;
}

/** Blue-green ranges standing out of the cloud sea. */
export function mountains() {
  const N = 420, M = 26, pos: number[] = [], idx: number[] = [];
  const ridge = (x: number, y: number) => 1 - Math.abs(noise2(x, y) * 2 - 1);
  for (let j = 0; j <= M; j++) for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, t = j / M, R = 340 + t * 480, cx = Math.cos(a), cz = Math.sin(a), env = Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.8;
    const h = (0.25 + 0.75 * noise2(cx * 2.2 + 9, cz * 2.2 + 4)) * (0.62 * ridge(cx * 5 + t * 2, cz * 5) ** 1.5 + 0.28 * ridge(cx * 13 + t * 3, cz * 13) + 0.1 * noise2(cx * 60, cz * 60 + t * 9));
    pos.push(cx * R, -80 + h * env * 235, cz * R);
    if (j < M) { const k = (i + 1) % N, p = j * N; idx.push(p + i, p + k, p + N + i, p + k, p + N + k, p + N + i); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, toon({ side: THREE.DoubleSide }, { key: 'mountain', rim: 0, color: `{ float n=vn3(vWp*.022)*.6+vn3(vWp*.07)*.4; float st=smoothstep(.55,.8,abs(vOn.y)+(n-.5)*.5); diffuseColor.rgb=mix(${glc('#6f7a72')},mix(${glc('#46683f')},${glc('#7d9550')},n),st); }` }));
  m.frustumCulled = false;
  return m;
}

// ---------------------------------------------------------------- far islands
/** Fluted column with base and capital, low enough in detail for the horizon. */
function farColumn(h: number, whole: boolean) {
  const p: [number, number][] = [[1.15, 0], [1.15, 0.35], [0.95, 0.45], [0.8, 0.75], [0.72, h - 1]];
  if (whole) p.push([0.78, h - 0.9], [1.1, h - 0.45], [1.15, h - 0.4], [1.15, h]); else p.push([0.45, h - 0.6]);
  p.push([0, h]);
  const g = new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y - h / 2)), 10).toNonIndexed();
  g.computeVertexNormals();
  return g;
}

export class FarIslands {
  private items: { g: THREE.Group; y: number; p: number }[] = [];
  constructor(scene: THREE.Scene) {
    const mat = groundMaterial(false);
    const variants = [1, 2, 3].map((v) => {
      const R = (a: number) => 20 + (noise2(Math.cos(a) * 1.6 + v * 9, Math.sin(a) * 1.6 + v) - 0.5) * 13;
      const H = (x: number, z: number) => Math.pow(Math.max(0, noise2(x * 0.09 + v * 7, z * 0.09) - 0.25), 1.6) * 17 * Math.max(0, 1 - Math.hypot(x, z) / 24);
      return { geo: islandGeometry(56, 14, 11, R, H, 25), H };
    });
    const kinds = [species('oak', 700, 30), species('sakura', 800, 30)], bark = BARK();
    const stone = toon({ color: '#a89c86' }, { key: 'farstone', rim: 0.6 });
    const fall = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: U as never,
      vertexShader: 'varying vec2 vUv; void main(){vUv=uv; vec3 p=position; float d=1.-uv.y; p.z+=pow(d,.5)*2.2; p.x*=1.+d*.9; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}',
      fragmentShader: `varying vec2 vUv; uniform float uTime; float h(vec2 p){return fract(sin(dot(p,vec2(12.9,78.2)))*43758.5);}
        float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
        void main(){ float a=n(vec2(vUv.x*9.,vUv.y*7.+uTime*2.2)); float e=smoothstep(.5,.34,abs(vUv.x-.5)+a*.12);
        vec3 c=mix(${glc('#9fd4f7')},vec3(1.),smoothstep(.35,.6,a)); gl_FragColor=vec4(c,e*smoothstep(0.,.55,vUv.y)*.9); }`,
    });
    // angle(0 = straight ahead), distance, height, scale, variant, trees?
    const L: number[][] = [
      [0.50, 150, 52, 0.62, 1, 1], [-0.40, 190, 34, 0.6, 0, 1], [-0.33, 240, 38, 0.32, 2, 0], [0.56, 210, 44, 0.26, 2, 0], [0.12, 420, 120, 0.9, 2, 1], [-0.95, 200, 40, 0.9, 1, 1],
      [1.5, 210, 40, 1.1, 2, 1], [2.6, 190, 46, 0.9, 1, 1], [-2.3, 220, 38, 1.1, 0, 1],
    ];
    L.forEach(([a, d, y, s, v, tree], i) => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(variants[v].geo, mat));
      if (tree) for (let k = 0; k < 3; k++) {
        const x = Math.cos(k * 2.2 + i) * 8, z = Math.sin(k * 2.2 + i) * 8;
        const t = makeTree(5.5 + k * 1.2, kinds[(i + k) % 3 === 0 ? 1 : 0], bark);
        t.position.set(x, variants[v].H(x, z) - 0.2, z);
        g.add(t);
      }
      for (let k = 0; k < 4; k++) {
        const h = 5 + ((k * 7 + i * 3) % 5), c = new THREE.Mesh(farColumn(h, k !== 1), stone);
        const x = -5 + k * 3.2, z = 10 - k * 0.7;
        c.position.set(x, variants[v].H(x, z) + h / 2 - 0.4, z);
        g.add(c);
      }
      const w = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 34, 6, 12), fall);
      w.position.set(4, -17.4, 17);
      g.add(w);
      g.position.set(Math.sin(a) * d * 1.35, y, -Math.cos(a) * d * 1.35);
      g.rotation.y = -a + (i % 3) * 0.35 - 0.3; // waterfalls face the arena
      g.scale.setScalar(s * 1.35);
      scene.add(g);
      this.items.push({ g, y, p: i * 1.9 });
    });
  }
  update(t: number) { for (const i of this.items) i.g.position.y = i.y + Math.sin(t * 0.25 + i.p) * 1.6; }
}
