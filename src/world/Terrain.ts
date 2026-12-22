import * as THREE from 'three';
import { SCORCH_RES, SCORCH_SPAN, U, glc, scorchTex } from '../render/shared';
import { toon } from '../render/toon';


// --- height field, shared by mesh, physics and foliage placement ---
const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
export function noise2(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const ss = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// ---------------------------------------------------------------- the map
export const MAP_N = 512, MAP_SPAN = 240;
/** The four landmarks, plus where the hero arrives. */
export const ZONES = [
  { name: 'Sunken Citadel', x: 0, z: -4, r: 44 },
  { name: 'Canyon Bridge', x: 58, z: -26, r: 27 },
  { name: 'Runic Sanctuary', x: -47, z: -50, r: 22 },
  { name: 'Forest Outpost', x: -62, z: 14, r: 24 },
] as const;
export const SPAWN = { x: 0, z: 60 };
export const BRIDGE = { x: 57, z: -18, top: 5, floor: -8 };

type P2 = [number, number];
/** Paved ways. Each is a spline; terrain is graded to a smooth profile along it. */
export const ROADS: P2[][] = [
  [[0, 78], [-1.5, 68], [0.5, 58], [1.8, 48], [0, 38], [-1.2, 30], [0.4, 21], [0, 12], [0, 2]],
  [[0.4, 21], [9, 19.5], [17.4, 14.7], [22, 8], [26.6, 1.3], [33, -7], [40, -15], [46, -18], [57, -18], [68, -18], [77, -19], [85, -14]],
  [[0, 20], [-8, 17], [-14.8, 9.6], [-19.4, 3.1], [-24, -3.4], [-32, -7], [-41, -2], [-50, 7], [-60, 13]],
  [[-36, -6], [-39.5, -16], [-36, -27], [-40, -38], [-46, -48]],
];
const PADS = [
  { x: 0, z: 62, r: 7, y: 5.6, f: 12 }, { x: -47, z: -50, r: 14.5, y: 12.5, f: 6 }, { x: -62, z: 14, r: 16, y: 4.6, f: 12 },
  { x: 43.5, z: -18, r: 5, y: 5, f: 9 }, { x: 70.5, z: -18, r: 5, y: 5, f: 9 }, { x: 85, z: -14, r: 8, y: 6, f: 9 },
];

export function islandRadius(a: number) {
  return 103 + (noise2(Math.cos(a) * 1.9 + 5, Math.sin(a) * 1.9 + 5) - 0.5) * 17 + (noise2(Math.cos(a) * 8 + 9, Math.sin(a) * 8 + 9) - 0.5) * 6;
}
export const canyonX = (z: number) => 57 + 5 * Math.sin((z + 18) * 0.05);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const fbm = (x: number, z: number) => noise2(x, z) * 0.6 + noise2(x * 2.1 + 9, z * 2.1) * 0.27 + noise2(x * 4.3, z * 4.3 + 5) * 0.13;

/** Hand-placed landforms: sunken bowl, rolling downs, a stepped cliff ridge to the north. */
function landform(x: number, z: number) {
  const e = Math.hypot(x / 34, (z + 2) / 40), wob = (noise2(x * 0.09 + 4, z * 0.09) - 0.5) * 0.16;
  const north = ss(0.25, 0.75, -z / Math.max(1, Math.hypot(x, z)));
  const rim = ss(1.04, mix(1.36, 1.2, north), e + Math.max(0, wob) * -1); // mossy bank, turning to cliff behind the castle
  let h = 5 + (fbm(x * 0.024 + 3, z * 0.024 + 1) - 0.46) * 12 + (noise2(x * 0.1, z * 0.1) - 0.5) * 1.5;
  // cliff ridge in two broken steps
  const r = Math.hypot(x, z) + (fbm(x * 0.05, z * 0.05 + 20) - 0.5) * 22, k = ss(0.05, 0.5, -z / Math.max(1, Math.hypot(x, z)) + (noise2(x * 0.04, 7) - 0.5) * 0.3);
  h += k * (ss(54, 58.5, r) * 4.6 + ss(66, 70, r) * 4.4 - ss(88, 104, r) * 5);
  // a lone tor to the south-east and knolls in the west
  h += 7.5 * ss(15, 6, Math.hypot(x - 46, z - 46) + (noise2(x * 0.2, z * 0.2) - 0.5) * 6) + 4 * ss(18, 3, Math.hypot(x + 40, z - 56));
  return h * rim;
}

/** r = height, g = distance to road, b = grass cover, a = openness (1 = exposed crest, 0 = hollow). */
function bake() {
  const N = MAP_N, C = MAP_SPAN / N, H = new Float32Array(N * N), D = new Float32Array(N * N).fill(99), RH = new Float32Array(N * N), at = (i: number) => (i + 0.5) * C - MAP_SPAN / 2;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = at(i), z = at(j);
    if (x * x + z * z > 120 * 120) { H[j * N + i] = 0; continue; }
    let h = landform(x, z);
    for (const p of PADS) { const d = Math.hypot(x - p.x, z - p.z); if (d < p.r + p.f) h = mix(h, p.y, ss(p.r + p.f, p.r, d)); }
    H[j * N + i] = h;
  }
  const raw = (x: number, z: number) => { const i = Math.round((x + MAP_SPAN / 2) / C - 0.5), j = Math.round((z + MAP_SPAN / 2) / C - 0.5); return H[j * N + i]; };
  for (const road of ROADS) {
    const c = new THREE.CatmullRomCurve3(road.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal'), pts = c.getSpacedPoints(Math.ceil(c.getLength() / 0.6));
    let y = pts.map((p) => raw(p.x, p.z));
    for (let k = 0; k < 60; k++) y = y.map((v, i) => (i && i < y.length - 1 ? (y[i - 1] + v * 2 + y[i + 1]) / 4 : v));
    pts.forEach((p, n) => {
      const ci = Math.round((p.x + MAP_SPAN / 2) / C), cj = Math.round((p.z + MAP_SPAN / 2) / C), w = 24;
      for (let j = Math.max(0, cj - w); j < Math.min(N, cj + w); j++) for (let i = Math.max(0, ci - w); i < Math.min(N, ci + w); i++) {
        const d = Math.hypot(at(i) - p.x, at(j) - p.z), o = j * N + i;
        if (d < D[o]) { D[o] = d; RH[o] = y[n]; }
      }
    });
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = at(i), z = at(j), o = j * N + i, r = Math.hypot(x, z);
    if (D[o] < 10) H[o] = mix(H[o], RH[o], ss(9, 3, D[o]));
    const open = ss(38, 12, z), cd = Math.abs(x - canyonX(z)) + (noise2(x * 0.22, z * 0.22 + 40) - 0.5) * 3.2 * ss(6, 14, Math.abs(z + 18)) + (noise2(x * 0.6, z * 0.6) - 0.5) * 0.7;
    if (open > 0 && cd < 13) {
      const floor = mix(H[o], BRIDGE.floor + (noise2(x * 0.3, z * 0.3) - 0.5) * 0.7 * ss(3, 6, Math.abs(z + 18)), open);
      const wall = ss(5.4, 7.2, cd) * 0.52 + ss(7.8, 9.4, cd) * 0.48; // a ledge halfway up
      H[o] = mix(floor, H[o], wall);
      if (cd < 9) D[o] = 99;
    }
    H[o] -= ss(-4, 0, r - islandRadius(Math.atan2(z, x))) * 1.7;
  }
  // broad blur -> openness
  const B = new Float32Array(H), T = new Float32Array(N * N), w = 5;
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let q = 0; for (let k = -w; k <= w; k++) q += B[j * N + Math.min(N - 1, Math.max(0, i + k))]; T[j * N + i] = q / (2 * w + 1); }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let q = 0; for (let k = -w; k <= w; k++) q += T[Math.min(N - 1, Math.max(0, j + k)) * N + i]; B[j * N + i] = q / (2 * w + 1); }
  }
  const half = new Uint16Array(N * N * 4), G = new Float32Array(N * N), hf = THREE.DataUtils.toHalfFloat;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = at(i), z = at(j), o = j * N + i, i0 = Math.max(1, Math.min(N - 2, i)), j0 = Math.max(1, Math.min(N - 2, j));
    const sl = Math.hypot(H[j0 * N + i0 + 1] - H[j0 * N + i0 - 1], H[(j0 + 1) * N + i0] - H[(j0 - 1) * N + i0]) / (2 * C);
    let g = ss(1.15, 0.7, sl) * ss(2.0, 3.6, D[o] + (noise2(x * 0.9, z * 0.9) - 0.5) * 1.6) * ss(-1, -2.4, Math.hypot(x, z) - islandRadius(Math.atan2(z, x)));
    g *= 1 - 0.9 * ss(17, 9, Math.hypot(x * 0.82, z + 6) + (noise2(x * 0.45, z * 0.45) - 0.5) * 9); // castle yard
    g *= 1 - 0.85 * ss(10.5, 7, Math.hypot(x + 47, z + 50)); // sanctuary floor
    g *= 0.35 + 0.65 * ss(9, 4, Math.hypot(x + 62, z - 14)) + 0.65 * ss(4, 9, Math.hypot(x + 62, z - 14)); // camp clearing
    if (H[o] < -4) g *= 0.25;
    g *= ss(0.02, 0.3, noise2(x * 0.22 + 50, z * 0.22));
    G[o] = g;
    half.set([hf(H[o]), hf(Math.min(40, D[o])), hf(g), hf(Math.min(1, Math.max(0, 0.5 + (H[o] - B[o]) * 0.32)))], o * 4);
  }
  return { H, D, G, half };
}
const map = bake();
export const mapTex = new THREE.DataTexture(map.half, MAP_N, MAP_N, THREE.RGBAFormat, THREE.HalfFloatType);
mapTex.magFilter = mapTex.minFilter = THREE.LinearFilter;
mapTex.needsUpdate = true;
U.uMap.value = mapTex;

function sample(F: Float32Array, x: number, z: number) {
  const u = Math.min(MAP_N - 1.001, Math.max(0, (x / MAP_SPAN + 0.5) * MAP_N - 0.5)), v = Math.min(MAP_N - 1.001, Math.max(0, (z / MAP_SPAN + 0.5) * MAP_N - 0.5));
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, o = j * MAP_N + i;
  return (F[o] * (1 - a) + F[o + 1] * a) * (1 - b) + (F[o + MAP_N] * (1 - a) + F[o + MAP_N + 1] * a) * b;
}
export const heightAt = (x: number, z: number) => sample(map.H, x, z);
export const roadAt = (x: number, z: number) => sample(map.D, x, z);
export const coverAt = (x: number, z: number) => sample(map.G, x, z);
export const onIsland = (x: number, z: number, margin = 0) => Math.hypot(x, z) < islandRadius(Math.atan2(z, x)) - margin;
/** steepness (rise over run) */
export const slopeAt = (x: number, z: number) => Math.hypot(heightAt(x + 0.6, z) - heightAt(x - 0.6, z), heightAt(x, z + 0.6) - heightAt(x, z - 0.6)) / 1.2;

/** GLSL: painted ground colour, shared by terrain and grass so blades melt into the turf. */
export const GROUND = /* glsl */ `
vec4 mapAt(vec2 p){ return texture2D(uMap,p/${MAP_SPAN.toFixed(1)}+.5); }
float cloudShade(vec2 p){ return smoothstep(.40,.58,fbm2(p*.017+vec2(uTime*.010,uTime*.005))); }
vec3 turf(vec2 p){ float a=fbm2(p*.07),b=vn2(p*.45+9.),m=vn2(p*.028+3.);
  vec3 c=mix(${glc('#4d6a26')},${glc('#7f9036')},smoothstep(.3,.7,a));
  c=mix(c,${glc('#a9ad4c')},smoothstep(.58,.85,b)*.45);
  c=mix(c,${glc('#3f7238')},smoothstep(.52,.8,vn2(p*.11+20.))*.55);
  c=mix(c,${glc('#b7a955')},smoothstep(.60,.82,m)*.38);
  return c; }
vec4 scorchAt(vec2 p){ return texture2D(uScorch,p/${SCORCH_SPAN.toFixed(1)}+.5); }
`;

export class Terrain {
  mesh: THREE.Mesh;
  vertices: Float32Array;
  indices: Uint32Array;

  constructor() {
    const g = mainIsland(212, 15, 78);
    this.vertices = g.attributes.position.array as Float32Array;
    this.indices = new Uint32Array(g.index!.array);
    this.mesh = new THREE.Mesh(g, groundMaterial(true));
    this.mesh.receiveShadow = this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
  }
}

/** Near-uniform ~1 m cells everywhere: a square grid bent onto the island outline, with a hanging rock root sewn to its rim. */
function mainIsland(M: number, under: number, depth: number) {
  const pos: number[] = [], idx: number[] = [], W = M + 1;
  for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) {
    const u = (i / M) * 2 - 1, v = (j / M) * 2 - 1;
    let r = 0, f = 0;
    if (Math.abs(u) > Math.abs(v)) { r = u; f = (Math.PI / 4) * (v / u); } else if (v) { r = v; f = Math.PI / 2 - (Math.PI / 4) * (u / v); }
    let x = r * Math.cos(f), z = r * Math.sin(f);
    const R = islandRadius(Math.atan2(z, x));
    x *= R; z *= R;
    pos.push(x, heightAt(x, z), z);
  }
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
    // split along the flatter diagonal, so ridges and ledges stay clean
    if (Math.abs(pos[a * 3 + 1] - pos[d * 3 + 1]) < Math.abs(pos[b * 3 + 1] - pos[c * 3 + 1])) idx.push(a, d, b, a, c, d); else idx.push(a, c, b, b, c, d);
  }
  const rim: number[] = [];
  for (let i = 0; i < M; i++) rim.push(i);
  for (let j = 0; j < M; j++) rim.push(j * W + M);
  for (let i = M; i > 0; i--) rim.push(M * W + i);
  for (let j = M; j > 0; j--) rim.push(j * W);
  let prev = rim;
  for (let k = 1; k <= under; k++) {
    const t = k / under, row: number[] = [];
    for (const q of rim) {
      const x = pos[q * 3], z = pos[q * 3 + 2], y0 = pos[q * 3 + 1], a = Math.atan2(z, x), n = noise2(Math.cos(a) * 6 + t * 4, Math.sin(a) * 6 + t * 7), n2 = noise2(Math.cos(a) * 22 + 31, Math.sin(a) * 22 + t * 11);
      const s = k === under ? 0.001 : Math.pow(1 - t, 0.6) * (0.86 + n * 0.2 + n2 * 0.09) + (t < 0.1 ? 0.02 : 0);
      row.push(pos.length / 3);
      pos.push(x * s, mix(y0, -3, Math.min(1, t * 3)) - Math.pow(t, 0.85) * depth * (0.7 + n * 0.55) - n2 * 2.2, z * s);
    }
    for (let i = 0; i < rim.length; i++) { const j = (i + 1) % rim.length; idx.push(prev[i], prev[j], row[i], prev[j], row[j], row[i]); }
    prev = row;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function islandGeometry(
  seg: number, topRings: number, underRings: number,
  radius: (a: number) => number, height: (x: number, z: number) => number, depth: number,
) {
  const pos: number[] = [0, height(0, 0), 0], idx: number[] = [];
  const total = topRings + underRings;
  for (let r = 1; r <= total; r++) {
    for (let s = 0; s < seg; s++) {
      const a = (s / seg) * Math.PI * 2, R = radius(a);
      let rr: number, y: number;
      if (r <= topRings) {
        rr = (r / topRings) * R;
        y = height(Math.cos(a) * rr, Math.sin(a) * rr);
      } else {
        const t = (r - topRings) / underRings;
        const n = noise2(Math.cos(a) * 5 + t * 4, Math.sin(a) * 5 + t * 7);
        const n2 = noise2(Math.cos(a) * 14 + 31, Math.sin(a) * 14 + t * 11);
        rr = R * (Math.pow(1 - t, 0.62) * (0.84 + n * 0.24 + n2 * 0.1) + (t < 0.08 ? 0.03 : 0));
        if (r === total) rr = 0.01;
        y = -1.6 - Math.pow(t, 0.85) * depth * (0.72 + n * 0.5) - n2 * 1.5;
      }
      pos.push(Math.cos(a) * rr, y, Math.sin(a) * rr);
    }
  }
  const at = (r: number, s: number) => 1 + (r - 1) * seg + (s % seg);
  for (let s = 0; s < seg; s++) idx.push(0, at(1, s + 1), at(1, s));
  for (let r = 1; r < total; r++)
    for (let s = 0; s < seg; s++) idx.push(at(r, s), at(r, s + 1), at(r + 1, s), at(r, s + 1), at(r + 1, s + 1), at(r + 1, s));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function groundMaterial(main: boolean) {
  return toon({}, {
    key: 'ground' + main, rim: 0.1,
    fPars: GROUND + /* glsl */ `
    vec3 gEm=vec3(0.); float gRock=0.;
    float strata(vec3 p){ return vn2(vec2(p.y*.62+vn3(p*.13)*5.,3.))*.62+vn3(p*vec3(.4,.12,.4))*.5; }
    // irregular flagstones: x = distance to the joint, y = tone of this stone
    vec2 flags(vec2 p){ vec2 n=floor(p),f=fract(p); float a=8.,b=8.,id=0.;
      for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(float(i),float(j)); vec2 o=vec2(h21(n+g),h21(n+g+47.3))*.72+.14; vec2 d=abs(g+o-f); float m=max(d.x,d.y)*.72+length(d)*.36; if(m<a){b=a;a=m;id=h21(n+g+11.7);} else if(m<b)b=m; }
      return vec2(b-a,id); }`,
    normal: main ? /* glsl */ `if(gRock>.02){ vec3 q=vWp*vec3(.75,.9,.75); float e=.22; float n0=vn3(q)+.5*vn3(q*2.7);
        vec3 gr=vec3(vn3(q+vec3(e,0,0))+.5*vn3((q+vec3(e,0,0))*2.7),vn3(q+vec3(0,e,0))+.5*vn3((q+vec3(0,e,0))*2.7),vn3(q+vec3(0,0,e))+.5*vn3((q+vec3(0,0,e))*2.7))-n0;
        normal=normalize(normal-(viewMatrix*vec4(gr,0.)).xyz*1.5*gRock); }` : '',
    color: /* glsl */ `{
      vec2 p=vWp.xz; float ny=normalize(vOn).y; vec3 q=vOp;
      float up=smoothstep(.60,.78,ny+(vn2(p*.8)-.5)*.16);
      // cliff rock: stacked painterly strata
      float st=strata(q);
      vec3 rock=mix(${glc('#6f6863')},${glc('#bfae90')},smoothstep(.34,.66,st));
      rock=mix(rock,${glc('#93806a')},smoothstep(.52,.6,vn3(q*vec3(.5,.22,.5)+9.))*.6);
      rock*=.74+.42*smoothstep(.35,.6,vn3(q*vec3(.9,.35,.9)));
      // weathered blocks: big plates split by fissures, each plate its own tone
      vec3 an_=abs(normalize(vOn)); vec2 wuv=(an_.x>an_.z?q.zy:q.xy)*vec2(.30,.52)+vec2(vn3(q*.35),vn3(q*.35+7.))*.9; vec2 pl_=flags(wuv); vec2 pm_=flags(wuv*2.7+3.);
      rock*=(.80+.36*pl_.y)*(.92+.16*pm_.y); rock*=mix(.50,1.,smoothstep(.01,.07,pl_.x))*mix(.80,1.,smoothstep(.01,.08,pm_.x)); rock=mix(rock,${glc('#d9c8a4')},smoothstep(.05,.09,pl_.x)*(1.-smoothstep(.09,.17,pl_.x))*.35);
      rock=mix(rock,${glc('#59667a')},smoothstep(-14.,-62.,q.y)*.65);
      ${main ? '' : `rock=mix(rock,${glc('#6d8a3c')},smoothstep(-7.,-1.,q.y+vn3(q*.5)*7.-3.)*.75);`}
      vec3 c=turf(${main ? 'p' : 'q.xz*1.7'});
      ${main ? /* glsl */ `
      vec4 mp=mapAt(p); float hill=step(-3.,q.y);
      // damp moss clings to ledges and banks
      vec3 moss=mix(${glc('#3e5a24')},${glc('#738a35')},smoothstep(.35,.65,vn3(q*1.1)));
      rock=mix(rock,moss,smoothstep(.50,.62,vn3(q*.42)*.62+ny*.42+vn3(q*2.4)*.12)*.85*smoothstep(-22.,-4.,q.y));
      c=mix(c,moss,smoothstep(.93,.80,ny)*.75);
      float mott=vn2(p*3.1); c*=.86+.24*smoothstep(.35,.7,mott); 
      // wildflower drifts, read as colour from afar
      float fl=smoothstep(.62,.78,vn2(p*.15+31.))*step(.80,h21(floor(p*4.)))*smoothstep(26.,48.,length(vWp-cameraPosition)); c=mix(c,mix(${glc('#f2ead2')},${glc('#c9a5d6')},step(.55,vn2(p*.07))),fl*.65*up);
      vec3 dirt=mix(${glc('#82663f')},${glc('#b0905f')},smoothstep(.35,.65,vn2(p*1.3))); dirt*=.9+.2*step(.62,vn2(p*4.5));
      // the road: worn flagstones sinking into packed earth
      float rd=mp.g+(vn2(p*.7)-.5)*1.5; float earth=smoothstep(3.7,2.7,rd); c=mix(c,dirt,earth*.92);
      float keep=smoothstep(2.9,1.7,rd+(vn2(p*.35+5.)-.5)*1.4);
      if(keep>.01){ vec2 fg=flags(p*1.12+vec2(vn2(p*.5),vn2(p*.5+8.))*.35); float jn=smoothstep(.02,.10,fg.x); float has=step(.10+(1.-keep)*.9,fract(fg.y*7.13));
        vec3 pv=mix(${glc('#9a8f7c')},${glc('#cfc1a2')},fg.y)*(.84+.24*smoothstep(.35,.65,vn2(p*2.7))); pv=mix(pv,${glc('#e6d8b6')},smoothstep(.10,.16,fg.x)*(1.-smoothstep(.16,.26,fg.x))*.35);
        c=mix(c*mix(.62,1.,1.-has),mix(c,pv,has),jn); c=mix(c,moss*1.1,(1.-jn)*has*smoothstep(.45,.7,vn2(p*1.1))*.7); }
      // trampled, gravelled ground around the castle and in the camp
      vec2 yd=p-vec2(0.,-6.); float yard=smoothstep(17.,8.,length(yd*vec2(.82,1.))+(vn2(p*.45)-.5)*9.); yard=max(yard,.75*smoothstep(11.,4.,length(p-vec2(-62.,14.))+(vn2(p*.4)-.5)*7.));
      vec3 grav=mix(dirt*.88,${glc('#a39476')},smoothstep(.45,.6,vn2(p*2.6))); grav*=.86+.22*step(.6,vn2(p*7.)); c=mix(c,grav,yard*.85*(1.-keep));
      // canyon bed: pale gravel and a thread of water
      float bed=smoothstep(-5.6,-6.8,q.y)*step(-14.,q.y); float cx=abs(p.x-57.-5.*sin((p.y+18.)*.05)+(vn2(p*.3)-.5)*2.); vec3 sand=mix(${glc('#a7987c')},${glc('#d3c4a0')},smoothstep(.4,.6,vn2(p*1.9))); c=mix(c,sand,bed);
      float wat=bed*smoothstep(1.9,1.5,cx); float rp=smoothstep(.52,.62,vn2(vec2(p.x*2.2,p.y*.7+uTime*1.6))*.6+vn2(vec2(p.x*4.,p.y*1.3+uTime*2.4))*.4); c=mix(c,mix(${glc('#3f8f97')},${glc('#d9f3ee')},rp),wat*.92);
      // sanctuary floor: concentric runic paving
      vec2 sp=p-vec2(-47.,-50.); float sr=length(sp); if(sr<13.){ float an=atan(sp.y,sp.x); float flr=smoothstep(12.2,11.2,sr+(vn2(p*.6)-.5)*2.4); float rn=floor(sr/1.6),seg=max(6.,floor(rn*5.+4.)); float u=fract(an/6.2832*seg+rn*.37),v=fract(sr/1.6); float w1=6.2832*sr/seg; float jd=min(min(u,1.-u)*w1,min(v,1.-v)*1.6); vec3 pv=mix(${glc('#8f8c93')},${glc('#c4bfb8')},h21(vec2(floor(an/6.2832*seg+rn*.37),rn)))*(.85+.2*vn2(p*2.5)); pv*=smoothstep(.0,.07,jd)*.45+.55; c=mix(c,pv,flr);
        float ring=smoothstep(.09,.03,abs(sr-4.8))+smoothstep(.07,.02,abs(sr-5.5))+smoothstep(.09,.03,abs(sr-9.4)); float tk=fract(an/6.2832*24.); float gl=step(4.95,sr)*step(sr,5.35)*step(.32,tk)*step(tk,.62); float st6=1.; for(int i=0;i<3;i++){ float a2=float(i)*1.0472; st6=min(st6,abs(abs(dot(sp,vec2(cos(a2),sin(a2))))-2.4)); } ring+=smoothstep(.07,.02,st6)*step(sr,4.8);
        gEm+=vec3(.25,1.1,1.5)*(ring+gl)*flr*(.55+.35*sin(uTime*1.3+sr))*.8; }
      // hollows gather shade, crests catch sun
      c*=mix(${glc('#8f94a6')},vec3(1.),smoothstep(.12,.55,mp.a)); rock*=mix(.66,1.12,smoothstep(.15,.75,mp.a)*hill+(1.-hill)*.8);
      float cs=cloudShade(p); c*=mix(.70,1.,cs); c=mix(c*vec3(.96,.98,1.05),c,cs);
      vec4 sc=scorchAt(p); float bn=smoothstep(.12,.6,sc.r+(vn2(p*2.4)-.5)*.3*step(.02,sc.r));
      c=mix(c,mix(${glc('#2b231d')},${glc('#5a4a3b')},vn2(p*3.)),bn*.86); gEm*=1.-bn;
      float hot=sc.g*smoothstep(.42,.62,vn2(p*2.8)*.7+vn2(p*7.)*.3+sc.g*.25); 
      gEm+=mix(vec3(1.6,.38,.06),vec3(1.0,.25,2.2),sc.b)*hot*2.2; gEm*=up; gRock=1.-up;` : ''}
      diffuseColor.rgb=mix(rock,c,up);
    }`,
    emissive: main ? 'totalEmissiveRadiance+=gEm;' : '',
  });
}

/** CPU-painted burn map: r = scorch, g = heat (cools), b = heat hue (0 fire, 1 void). */
export class Scorch {
  private d = scorchTex.image.data as Uint8Array;
  private hot = false;
  private acc = 0;
  private fading = false;
  private box = [SCORCH_RES, SCORCH_RES, -1, -1];

  paint(x: number, z: number, radius: number, amt = 1, heat = 1, hue = 0) {
    const k = SCORCH_RES / SCORCH_SPAN, cx = (x / SCORCH_SPAN + 0.5) * SCORCH_RES, cy = (z / SCORCH_SPAN + 0.5) * SCORCH_RES, r = radius * k;
    for (let j = Math.max(0, Math.floor(cy - r)); j <= Math.min(SCORCH_RES - 1, cy + r); j++)
      for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(SCORCH_RES - 1, cx + r); i++) {
        const f = 1 - Math.hypot(i - cx, j - cy) / r;
        if (f <= 0) continue;
        const o = (j * SCORCH_RES + i) * 4, v = Math.min(1, f * 1.8);
        this.d[o] = Math.max(this.d[o], v * amt * 255);
        this.d[o + 1] = Math.max(this.d[o + 1], v * heat * 255);
        this.d[o + 2] = hue * 255;
      }
    const b = this.box;
    b[0] = Math.min(b[0], Math.max(0, Math.floor(cx - r))); b[1] = Math.min(b[1], Math.max(0, Math.floor(cy - r))); b[2] = Math.max(b[2], Math.min(SCORCH_RES - 1, Math.ceil(cx + r))); b[3] = Math.max(b[3], Math.min(SCORCH_RES - 1, Math.ceil(cy + r)));
    this.hot = true;
    scorchTex.needsUpdate = true;
  }
  heal() { this.fading = true; this.hot = true; }
  update(dt: number) {
    if (!this.hot) return;
    this.acc += dt;
    if (this.acc < 0.066) return;
    const cool = this.acc * 85, heal = this.fading ? this.acc * 170 : 0;
    this.acc = 0;
    let any = false;
    const [x0, y0, x1, y1] = this.box;
    for (let y = y0; y <= y1; y++) for (let i = (y * SCORCH_RES + x0) * 4, e = (y * SCORCH_RES + x1) * 4; i <= e; i += 4) {
      if (this.d[i + 1]) { this.d[i + 1] = Math.max(0, this.d[i + 1] - cool); any = true; }
      if (heal && this.d[i]) { this.d[i] = Math.max(0, this.d[i] - heal); any = true; }
    }
    if (!any) { this.hot = false; if (this.fading) this.box = [SCORCH_RES, SCORCH_RES, -1, -1]; this.fading = false; }
    scorchTex.needsUpdate = true;
  }
}
