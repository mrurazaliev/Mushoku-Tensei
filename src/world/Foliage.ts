import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { U, glc } from '../render/shared';
import { toon } from '../render/toon';
import { GROUND, groundMaterial, heightAt, islandGeometry, islandRadius, noise2, pathX } from './Terrain';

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
    const rnd = rng(77), off = new Float32Array(this.max * 4), aux = new Float32Array(this.max * 2);
    let n = 0;
    while (n < this.max) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 60;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (r > islandRadius(a) - 1.2) continue;
      if (Math.hypot(x * 0.82, z + 6) < 11.5 + noise2(x * 0.45, z * 0.45) * 5 && rnd() < 0.86) continue; // castle yard
      if (z > 0 && Math.abs(x - pathX(z)) < 1.6 + rnd() * 1.1) continue;
      if (noise2(x * 0.22 + 50, z * 0.22) < 0.22 + rnd() * 0.2) continue;
      off.set([x, heightAt(x, z) - 0.03, z, rnd() * Math.PI * 2], n * 4);
      aux.set([0.2 + rnd() * 0.2 + noise2(x * 0.15, z * 0.15) * 0.26, rnd()], n * 2);
      n++;
    }
    g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4));
    g.setAttribute('aAux', new THREE.InstancedBufferAttribute(aux, 2));
    const m = toon({ side: THREE.DoubleSide }, {
      key: 'grass', rim: 0,
      vPars: 'attribute vec4 aOff; attribute vec2 aAux; varying vec3 vB;',
      vPos: /* glsl */ `{
        float k=position.y; float hgt=aAux.x*(.75+.5*h11(position.z+aAux.y*31.));
        vec3 b=aOff.xyz; float ba=aOff.w+position.z*2.1; b.xz+=vec2(cos(ba*1.7),sin(ba*1.7))*(.05+.13*position.z*.5);
        vec4 sc=texture2D(uScorch,b.xz/128.+.5); hgt*=1.-smoothstep(.1,.5,sc.r)*.92;
        float dist=length(cameraPosition-b); float w=.019*(1.+dist*.055);
        vec2 d=vec2(cos(ba),sin(ba));
        transformed=b+vec3(d.x*position.x*w,k*hgt,d.y*position.x*w);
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
    const scatter = (n: number, seed: number, cut: number) => {
      const rnd = rng(seed), o = new Float32Array(n * 4);
      for (let i = 0; i < n;) {
        const near = rnd() < 0.42, a = rnd() * 6.2832, r = 12.5 + Math.sqrt(rnd()) * 42, pz = 12 + rnd() * 34, side = rnd() < 0.5 ? -1 : 1;
        const x = near ? pathX(pz) + side * (2.5 + rnd() * rnd() * 10) : Math.cos(a) * r, z = near ? pz : Math.sin(a) * r, d = noise2(x * 0.16 + seed, z * 0.16);
        if (Math.hypot(x, z) > islandRadius(Math.atan2(z, x)) - 2 || Math.hypot(x * 0.82, z + 6) < 15 || d < (near ? cut - 0.12 : cut) || (z > 9 && Math.abs(x - pathX(z)) < 2.3)) continue;
        o.set([x, heightAt(x, z), z, Math.floor(noise2(x * 0.11 + 7, z * 0.11 + seed) * 7) + rnd() * 0.98], i++ * 4);
      }
      return new THREE.InstancedBufferAttribute(o, 4);
    };
    const add = (pos: number[], idx: number[], off: THREE.InstancedBufferAttribute, key: string, size: string, color: string) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(pos.length / 3).fill([0, 1, 0]).flat(), 3));
      g.setIndex(idx); g.setAttribute('aOff', off);
      const m = toon({ side: THREE.DoubleSide }, {
        key, rim: 0, vPars: 'attribute vec4 aOff; varying vec3 vF;',
        vPos: `{ float hh=fract(aOff.w*7.13); vec4 sc=texture2D(uScorch,aOff.xz/128.+.5); float live=1.-smoothstep(.05,.3,sc.r); float g=vn2(aOff.xz*.11-vec2(uTime*1.5,uTime*.8));
          float yaw=aOff.w*40.; vec3 q=position; q.xz=mat2(cos(yaw),sin(yaw),-sin(yaw),cos(yaw))*q.xz; vF=vec3(length(position.xz),aOff.w,position.y); ${size}
          vec2 pd=aOff.xz-uPlayer.xz; float pl=length(pd); transformed+=aOff.xyz+vec3(.8,0.,.45)*g*g*transformed.y*.5+vec3(pd.x,0.,pd.y)/max(pl,.1)*smoothstep(1.,.2,pl)*transformed.y; }`,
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
    add(pos, idx, scatter(1500, 80, 0.5), 'bloom',
      `float s=(.026+.022*hh)*live; float hgt=(.38+.34*fract(aOff.w*3.7))*live; float t=(.75+g*.4)*step(-.5,position.y); q.yz=mat2(cos(t),sin(t),-sin(t),cos(t))*q.yz; transformed=vec3(q.x*s,position.y<-.5?0.:hgt+q.y*s,q.z*s);`,
      `{ float k=mod(floor(vF.y)+step(.7,fract(vF.y*5.3))*2.,7.); vec3 c=k<3.?${glc('#fbf7ec')}:(k<4.?${glc('#b9a3d8')}:(k<5.?${glc('#f2cf5a')}:(k<6.?${glc('#fbf7ec')}:${glc('#e8a89c')})));
        c*=.86+.2*smoothstep(.3,.9,vF.x); c=mix(${glc('#ffb71a')},c,smoothstep(.24,.29,vF.x)); diffuseColor.rgb=vF.z<-.2?${glc('#5d9a3c')}:c; }`);
    // lavender: a spike of stacked whorls
    const lp: number[] = [], li: number[] = [];
    for (let k = 0; k < 6; k++) { const y = 0.45 + k * 0.1, r = 0.085 * (1 - k * 0.11), b = lp.length / 3; for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.2832 + k * 0.6; lp.push(Math.cos(a) * r, y, Math.sin(a) * r); } lp.push(0, y + 0.13, 0); for (let i = 0; i < 4; i++) li.push(b + i, b + 4, b + ((i + 1) % 4)); }
    { const b = lp.length / 3; lp.push(-0.014, 0, 0, 0.014, 0, 0, 0, 0.5, 0); li.push(b, b + 1, b + 2); }
    add(lp, li, scatter(260, 23, 0.6), 'lavender', `float s=(.55+.3*hh)*live; transformed=q*s;`,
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

/** Fluffy canopy: camera-facing leaf cards lit with the normals of the blob they belong to. */
function canopy(blobs: [number, number, number, number][], perBlob: number, cols: [string, string, string], key: string, seed: number) {
  const rnd = rng(seed), pos: number[] = [], nor: number[] = [], uv: number[] = [], ctr: number[] = [], idx: number[] = [];
  const top = Math.max(...blobs.map((b) => b[1] + b[3])), bot = Math.min(...blobs.map((b) => b[1] - b[3]));
  let v = 0;
  for (const [bx, by, bz, br] of blobs)
    for (let i = 0; i < perBlob; i++) {
      const n = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1).normalize();
      const r = br * (0.72 + rnd() * 0.32), sz = br * (0.42 + rnd() * 0.24), rot = rnd() * 6.283;
      const c = [bx + n.x * r, by + n.y * r * 0.82, bz + n.z * r];
      const nn = n.clone().add(new THREE.Vector3(0, 0.25, 0)).normalize();
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        pos.push((a * Math.cos(rot) - b * Math.sin(rot)) * sz, (a * Math.sin(rot) + b * Math.cos(rot)) * sz, (c[1] - bot) / (top - bot));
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
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, (top + bot) / 2, 0), top);
  leafTex ??= leafTexture();
  const m = toon({ map: leafTex, alphaTest: 0.45, side: THREE.DoubleSide }, {
    key: 'leaf' + key, rim: 0.22,
    vPars: 'attribute vec3 aC; varying float vH;',
    vPos: /* glsl */ `{ mat3 vm=mat3(viewMatrix); vec3 rt=vec3(vm[0][0],vm[1][0],vm[2][0]),upv=vec3(vm[0][1],vm[1][1],vm[2][1]);
      vec3 wc=(modelMatrix*vec4(aC,1.)).xyz; float sw=sin(uTime*1.3+wc.x*.4+wc.y*.5)*.10+sin(uTime*2.9+aC.x*3.+aC.z*2.)*.04;
      transformed=aC+transpose(mat3(modelMatrix))*(rt*position.x+upv*position.y)/dot(modelMatrix[0].xyz,modelMatrix[0].xyz)*length(modelMatrix[0].xyz)+vec3(sw,sw*.3,sw*.5); vH=position.z; }`,
    fPars: 'varying float vH;',
    // keep the blob normal on both faces of a card
    color: /* glsl */ `{ float l=diffuseColor.r; float n=vn3(vWp*.55); vec3 c=mix(${glc(cols[0])},${glc(cols[1])},smoothstep(.12,.62,vH+(n-.5)*.5)); c=mix(c,${glc(cols[2])},smoothstep(.62,1.02,vH+(l-.8)*.9)); diffuseColor.rgb=c*(.8+.25*l); }`,
  });
  keepNormals(m);
  return new THREE.Mesh(g, m);
}

function trunk(h: number, r: number, seed: number) {
  const rnd = rng(seed);
  const tube = (pts: THREE.Vector3[], r0: number, r1: number) => {
    const c = new THREE.CatmullRomCurve3(pts), g = new THREE.TubeGeometry(c, 10, 1, 8), p = g.attributes.position, q = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      const t = Math.floor(i / 9) / 10, o = c.getPointAt(Math.min(1, t));
      q.fromBufferAttribute(p, i).sub(o).multiplyScalar(r0 + (r1 - r0) * t + (t < 0.12 ? (0.12 - t) * r0 * 6 : 0)).add(o);
      p.setXYZ(i, q.x, q.y, q.z);
    }
    g.computeVertexNormals();
    return g;
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const lean = rnd() * 0.8 - 0.4, parts = [tube([V(0, -0.6, 0), V(lean * 0.4, h * 0.4, 0.1), V(lean, h, 0)], r, r * 0.42)];
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7 + rnd(), y = h * (0.5 + i * 0.11), l = h * 0.42;
    parts.push(tube([V(lean * 0.6, y, 0), V(Math.cos(a) * l * 0.5, y + l * 0.35, Math.sin(a) * l * 0.5), V(Math.cos(a) * l, y + l * 0.9, Math.sin(a) * l)], r * 0.38, r * 0.12));
  }
  return mergeGeometries(parts)!;
}

const GREEN: [string, string, string] = ['#36532a', '#64813a', '#a6ad55'];

function makeTree(h: number, seed: number, cards: number) {
  const rnd = rng(seed), g = new THREE.Group(), s = h / 6;
  const blobs: [number, number, number, number][] = [[0, h * 1.12, 0, 2.5 * s]];
  for (let i = 0; i < 6; i++) {
    const a = i * 1.047 + rnd() * 0.5, rr = (2 + rnd() * 0.8) * s;
    blobs.push([Math.cos(a) * rr, h * (0.88 + rnd() * 0.2), Math.sin(a) * rr, (1.45 + rnd() * 0.6) * s]);
  }
  const t = new THREE.Mesh(trunk(h, 0.42 * s, seed + 3), toon({}, {
    key: 'bark', rim: 0.4,
    color: `{ float n=vn3(vOp*vec3(5.,.9,5.)); diffuseColor.rgb=mix(${glc('#4c3b2e')},${glc('#8a6f52')},smoothstep(.35,.65,n)); diffuseColor.rgb=mix(diffuseColor.rgb,${glc('#6f8240')},smoothstep(.6,.7,vn3(vOp*1.6))*smoothstep(3.,0.,vOp.y)*.8); }`,
  }));
  t.castShadow = t.receiveShadow = true;
  const c = canopy(blobs, cards, GREEN, 'green', seed + 9);
  c.receiveShadow = false;
  const sh = new THREE.Mesh(mergeGeometries(blobs.map(([x, y, z, r]) => new THREE.IcosahedronGeometry(r * 0.92, 1).translate(x, y, z)))!, NULL_MAT);
  sh.castShadow = true;
  g.add(t, c, sh);
  return g;
}

export interface TreeSpot { x: number; z: number; r: number }

export function buildForest(scene: THREE.Scene): TreeSpot[] {
  const spots: [number, number, number][] = [
    [-29, 20, 7.6], [-31, 30, 8.4], [30, 19, 7.4], [33, 30, 8.2], [-33, 4, 7.8], [31, -3, 6.6], [28, -20, 7.2], [14.5, -24, 6.2],
    [-22, -16, 7.4], [-38, -14, 7.8], [-24, -34, 7.6], [27, -37, 8.0], [2, -44, 7], [44, 8, 7.4],
  ];
  // shrubs crowding the feet of the ruins, all in one canopy mesh
  const rnd = rng(61), blobs: [number, number, number, number][] = [];
  for (const [x, z, r] of [[-9.6, 19.2, 1.1], [-12.4, 27.4, 1.0], [-23, 25.4, 1.5], [11.2, 19.8, 1.2], [24, 24.4, 1.4], [13.2, 9.2, 1.1], [-16.4, 10.4, 1.3], [-26.6, 9.6, 1.5], [17.4, 5.8, 1.2], [26.4, 6.6, 1.4], [13.6, -8.4, 1.5], [16.2, -11, 1.3], [-14.4, -4.8, 1.4], [-13.6, 3.4, 1.0], [24.6, -12.4, 1.5], [-12, -19, 1.4]])
    for (let i = 0; i < 4; i++) { const a = i * 1.9 + rnd(), d = i ? r * 0.75 : 0, q = r * (i ? 0.62 + rnd() * 0.2 : 0.95), bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d; blobs.push([bx, heightAt(bx, bz) + q * 0.55, bz, q]); }
  scene.add(canopy(blobs, 30, GREEN, 'green', 17));
  return spots.map(([x, z, h], i) => {
    const t = makeTree(h, 100 + i * 37, 74);
    t.position.set(x, heightAt(x, z) - 0.1, z);
    t.rotation.y = i * 1.3;
    scene.add(t);
    return { x, z, r: (0.42 * h) / 6 + 0.1 };
  });
}

/** Blue-green ranges standing out of the cloud sea. */
export function mountains() {
  const N = 420, M = 26, pos: number[] = [], idx: number[] = [];
  const ridge = (x: number, y: number) => 1 - Math.abs(noise2(x, y) * 2 - 1);
  for (let j = 0; j <= M; j++) for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, t = j / M, R = 270 + t * 430, cx = Math.cos(a), cz = Math.sin(a), env = Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.8;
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
        const t = makeTree(5.5 + k * 1.2, 900 + i * 13 + k, 26);
        t.traverse((o) => (o.castShadow = false));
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
      g.position.set(Math.sin(a) * d, y, -Math.cos(a) * d);
      g.rotation.y = -a + (i % 3) * 0.35 - 0.3; // waterfalls face the arena
      g.scale.setScalar(s);
      scene.add(g);
      this.items.push({ g, y, p: i * 1.9 });
    });
  }
  update(t: number) { for (const i of this.items) i.g.position.y = i.y + Math.sin(t * 0.25 + i.p) * 1.6; }
}
