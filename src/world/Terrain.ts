import * as THREE from 'three';
import { SCORCH_RES, SCORCH_SPAN, glc, scorchTex } from '../render/shared';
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
export function islandRadius(a: number) {
  return 55 + (noise2(Math.cos(a) * 1.7 + 5, Math.sin(a) * 1.7 + 5) - 0.5) * 15 + (noise2(Math.cos(a) * 6 + 9, Math.sin(a) * 6 + 9) - 0.5) * 5;
}
export function heightAt(x: number, z: number) {
  const r = Math.hypot(x, z), R = islandRadius(Math.atan2(z, x));
  const out = ss(35, 48, r);
  let h = out * ((noise2(x * 0.07 + 3, z * 0.07) - 0.25) * 4.2 + (noise2(x * 0.2, z * 0.2) - 0.5) * 0.7);
  if (z > 24) h *= 1 - ss(7, 2, Math.abs(x - pathX(z))) * 0.85; // keep the approach path level
  return h - ss(R - 3.5, R, r) * 1.4;
}
export const pathX = (z: number) => Math.sin(z * 0.13) * 1.6;

/** GLSL: painted ground colour, shared by terrain and grass so blades melt into the turf. */
export const GROUND = /* glsl */ `
float pathMask(vec2 p){ float w=2.1+vn2(p*.6)*1.3; float d=abs(p.x-sin(p.y*.13)*1.6);
  return smoothstep(w,w-.7,d)*smoothstep(-4.,2.,p.y); }
float cloudShade(vec2 p){ return smoothstep(.40,.58,fbm2(p*.021+vec2(uTime*.011,uTime*.005))); }
vec3 turf(vec2 p){ float a=fbm2(p*.09),b=vn2(p*.55+9.);
  vec3 c=mix(${glc('#516a28')},${glc('#7f8c38')},smoothstep(.3,.7,a));
  c=mix(c,${glc('#b0a850')},smoothstep(.62,.85,b)*.45);
  c=mix(c,${glc('#47763a')},smoothstep(.60,.8,vn2(p*.13+20.))*.5);
  return c; }
vec4 scorchAt(vec2 p){ return texture2D(uScorch,p/${SCORCH_SPAN.toFixed(1)}+.5); }
`;

export class Terrain {
  mesh: THREE.Mesh;
  vertices: Float32Array;
  indices: Uint32Array;

  constructor() {
    const g = islandGeometry(150, 46, 16, islandRadius, heightAt, 46);
    this.vertices = g.attributes.position.array as Float32Array;
    this.indices = new Uint32Array(g.index!.array);
    this.mesh = new THREE.Mesh(g, groundMaterial(true));
    this.mesh.receiveShadow = true;
  }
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
    key: 'ground' + main, rim: 0.12,
    fPars: GROUND + /* glsl */ `
    vec3 gEm=vec3(0.);
`,
    color: /* glsl */ `{
      vec2 p=vWp.xz; float up=smoothstep(.45,.72,normalize(vOn).y);
      // cliff rock: stacked painterly strata
      float st=vn2(vec2(vOp.y*.55+vn3(vOp*.16)*5.,3.)); float fa=vn3(vOp*vec3(.35,.1,.35)); 
      vec3 rock=mix(${glc('#77706a')},${glc('#b9a98f')},smoothstep(.3,.7,st*.6+fa*.5));
      rock*=.78+.4*smoothstep(.35,.6,vn3(vOp*vec3(.9,.35,.9)));
      rock=mix(rock,${glc('#59667a')},smoothstep(-8.,-42.,vOp.y)*.65);
      rock=mix(rock,${glc('#6d8a3c')},smoothstep(-7.,-1.,vOp.y+vn3(vOp*.5)*7.-3.)*.75);
      vec3 c=turf(${main ? 'p' : 'vOp.xz*1.7'});
      ${main ? /* glsl */ `
      float pm=pathMask(p); vec3 dirt=mix(${glc('#8d7450')},${glc('#b89c70')},smoothstep(.35,.65,vn2(p*1.3)));
      dirt*=.9+.2*step(.62,vn2(p*4.5)); c=mix(c,dirt,pm*.92);
      // trampled, gravelled ground around the castle
      vec2 yd=p-vec2(0.,-6.); float yard=smoothstep(17.,8.,length(yd*vec2(.82,1.))+(vn2(p*.45)-.5)*9.); vec3 grav=mix(dirt*.88,${glc('#a39476')},smoothstep(.45,.6,vn2(p*2.6))); grav*=.86+.22*step(.6,vn2(p*7.)); c=mix(c,grav,yard*.85);
      c*=mix(.70,1.,cloudShade(p)); c=mix(c*vec3(.96,.98,1.05),c,cloudShade(p));
      vec4 sc=scorchAt(p); float bn=smoothstep(.12,.6,sc.r+(vn2(p*2.4)-.5)*.3*step(.02,sc.r));
      c=mix(c,mix(${glc('#2b231d')},${glc('#5a4a3b')},vn2(p*3.)),bn*.86); gEm*=1.-bn;
      float hot=sc.g*smoothstep(.42,.62,vn2(p*2.8)*.7+vn2(p*7.)*.3+sc.g*.25); 
      gEm+=mix(vec3(1.6,.38,.06),vec3(1.0,.25,2.2),sc.b)*hot*2.2;` : ''}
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
    for (let i = 0; i < this.d.length; i += 4) {
      if (this.d[i + 1]) { this.d[i + 1] = Math.max(0, this.d[i + 1] - cool); any = true; }
      if (heal && this.d[i]) { this.d[i] = Math.max(0, this.d[i] - heal); any = true; }
    }
    if (!any) { this.hot = false; this.fading = false; }
    scorchTex.needsUpdate = true;
  }
}
