import * as THREE from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NOISE, U, glc } from '../render/shared';
import { toon } from '../render/toon';

/** Every carved stone shape. All geometry lives in a unit cube and is stretched per instance. */
export const CAP = { box: 1100, drum: 120, shaft: 280, stump: 40, capital: 60, base: 60, cornice: 110, plinth: 160, spire: 24, rock: 80, chunkA: 420, chunkB: 420 };
export type Kind = keyof typeof CAP;
export const isRound = (k: Kind) => k === 'shaft' || k === 'stump' || k === 'drum';

const BEVEL = 0.07, TAU = Math.PI * 2, V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Box whose faces carry inner vertices, so the shader can round, chip and swell each block. */
function blockGeometry() {
  const pos: number[] = [], nor: number[] = [], core: number[] = [], idx: number[] = [], cs = [-1, -1, -0.34, 0.34, 1, 1];
  for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3, o = pos.length / 3;
    for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) {
      const c = [0, 0, 0], n = [0, 0, 0];
      c[ax] = s; c[u] = cs[i]; c[v] = cs[j]; n[ax] = s;
      if (i === 0 || i === 5) n[u] = cs[i]; if (j === 0 || j === 5) n[v] = cs[j];
      const l = Math.hypot(...n);
      for (let k = 0; k < 3; k++) { core.push(c[k]); nor.push(n[k] / l); pos.push(c[k] * (0.5 - BEVEL) + (n[k] / l) * BEVEL); }
    }
    for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) { const a = o + j * 6 + i, q = s > 0 ? [a, a + 1, a + 7, a, a + 7, a + 6] : [a, a + 7, a + 1, a, a + 6, a + 7]; idx.push(...q); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aCore', new THREE.Float32BufferAttribute(core, 3));
  g.setIndex(idx);
  return g;
}

/** Stack of closed rings; `f` gives the outline of each ring. Creases stay sharp. */
function rings(n: number, rows: number, f: (row: number, a: number) => THREE.Vector3) {
  const P: number[] = [], tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => P.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  const R = Array.from({ length: rows }, (_, r) => Array.from({ length: n }, (_, i) => f(r, (i / n) * TAU)));
  for (let r = 0; r + 1 < rows; r++) for (let i = 0; i < n; i++) { const k = (i + 1) % n; tri(R[r][i], R[r][k], R[r + 1][k]); tri(R[r][i], R[r + 1][k], R[r + 1][i]); }
  for (const [ring, up] of [[R[0], 0], [R[rows - 1], 1]] as const) {
    const c = ring.reduce((a, b) => a.add(b), V(0, 0, 0)).divideScalar(n);
    for (let i = 0; i < n; i++) { const k = (i + 1) % n; if (up) tri(c, ring[i], ring[k]); else tri(c, ring[k], ring[i]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.computeVertexNormals();
  return g;
}
const polar = (r: number, a: number, y: number) => V(Math.sin(a) * r, y, Math.cos(a) * r);
/** rounded-square outline: `p` = 2 is a circle, large is a square */
const squarish = (a: number, half: number, p: number) => half / Math.pow(Math.abs(Math.sin(a)) ** p + Math.abs(Math.cos(a)) ** p, 1 / p);
const FL = 16, flute = (a: number) => 1 - 0.115 * Math.pow(Math.abs(Math.sin((a * FL) / 2)), 0.65);

function shaft(broken: boolean) {
  const Y = [-0.5, -0.465, -0.44, 0, 0.44, 0.465, 0.5], R = [0.462, 0.492, 0.5, 0.5, 0.5, 0.492, 0.462];
  return rings(FL * 5, broken ? 8 : 7, (r, a) => {
    const k = Math.min(r, 6), jag = 0.42 * (0.5 + 0.5 * Math.sin(a + 0.7)) + 0.16 * Math.abs(Math.sin(a * 2.5 + 1)) + 0.07 * Math.sin(a * 9);
    const cut = broken ? Math.max(0, jag) * sm(-0.44, 0.5, Y[k]) : 0;
    if (r === 7) return polar(0.24, a, 0.28 - 0.42 * (0.5 + 0.5 * Math.sin(a + 0.7)) + 0.06 * Math.sin(a * 5));
    return polar(R[k] * (k === 0 || k === 6 ? 0.96 : flute(a)), a, Y[k] - cut);
  });
}
const lathe = (n: number, pr: [number, number][], shape: (a: number, r: number, row: number) => number = (_a, r) => r) => rings(n, pr.length, (i, a) => polar(shape(a, pr[i][0], i), a, pr[i][1]));

function capital() {
  // leafy bell, four corner volutes and a concave abacus
  const bell = lathe(48, [[0.3, -0.5], [0.352, -0.47], [0.352, -0.42], [0.318, -0.39], [0.345, -0.2], [0.41, -0.07], [0.375, -0.05], [0.37, 0.05], [0.46, 0.2], [0.42, 0.24]], (a, r, i) => (i < 4 ? r : r * (1 - (i === 5 || i === 8 ? 0.02 : 0.13) * Math.abs(Math.sin(a * 4 + (i > 6 ? Math.PI / 2 : 0))))));
  const ab = lathe(48, [[0.43, 0.22], [0.47, 0.25], [0.47, 0.33], [0.5, 0.37], [0.5, 0.48], [0.485, 0.5]], (a, r) => squarish(a, r, 14) * (1 - 0.09 * Math.cos(a * 2) ** 2));
  const parts = [bell, ab];
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2, v = lathe(14, [[0.05, -0.085], [0.115, -0.07], [0.125, 0], [0.115, 0.07], [0.05, 0.085]]);
    v.rotateZ(Math.PI / 2).rotateY(a).translate(Math.sin(a) * 0.5, 0.13, Math.cos(a) * 0.5);
    parts.push(v);
  }
  return mergeGeometries(parts.map((p) => (p.computeVertexNormals(), p)));
}
const base = () => mergeGeometries([
  lathe(32, [[0.485, -0.5], [0.5, -0.47], [0.5, -0.16], [0.485, -0.13]], (a, r) => squarish(a, r, 40)),
  lathe(40, [[0.44, -0.14], [0.475, -0.08], [0.48, 0.0], [0.45, 0.07], [0.4, 0.1], [0.385, 0.17], [0.395, 0.23], [0.425, 0.28], [0.425, 0.35], [0.39, 0.4], [0.37, 0.42], [0.365, 0.5]]),
]);
const CORNICE: [number, number][] = [[0.4, -0.5], [0.405, -0.3], [0.43, -0.26], [0.43, -0.14], [0.445, -0.02], [0.485, 0.1], [0.485, 0.18], [0.5, 0.21], [0.5, 0.46], [0.485, 0.5]];
const moulding = (flip: boolean) => lathe(32, flip ? (CORNICE.map(([r, y]) => [r, -y]).reverse() as [number, number][]) : CORNICE, (a, r) => squarish(a, r, 60));

function rock() {
  const g = new THREE.IcosahedronGeometry(0.5, 5), p = g.attributes.position, v = V(0, 0, 0);
  // planes shave the sphere into a craggy boulder
  const planes = Array.from({ length: 10 }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / 10, r = Math.sqrt(1 - y * y), a = i * 2.4; return [V(Math.cos(a) * r, y, Math.sin(a) * r), 0.24 + ((i * 0.618) % 1) * 0.13] as const; });
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); for (const [n, d] of planes) { const k = v.dot(n) - d; if (k > 0) v.addScaledVector(n, -k); } p.setXYZ(i, v.x * 1.4, v.y * 1.4, v.z * 1.4); }
  g.computeVertexNormals();
  g.deleteAttribute('uv');
  return g;
}

/** round walls: replace facet normals with radial ones, leaving caps and bevels crisp */
function smoothSides(g: THREE.BufferGeometry) {
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) if (Math.abs(n.getY(i)) < 0.4) { const l = Math.hypot(p.getX(i), p.getZ(i)) || 1; n.setXYZ(i, p.getX(i) / l, 0, p.getZ(i) / l); }
}

export function geometryFor(k: Kind): THREE.BufferGeometry {
  let g: THREE.BufferGeometry;
  if (k === 'box') { g = blockGeometry(); g.setAttribute('aSm', g.attributes.normal.clone()); return g; }
  if (k === 'shaft') g = shaft(false);
  else if (k === 'stump') g = shaft(true);
  else if (k === 'drum') g = lathe(32, [[0.485, -0.5], [0.5, -0.485], [0.5, -0.2], [0.5, 0.2], [0.5, 0.485], [0.485, 0.5]]), smoothSides(g);
  else if (k === 'capital') g = capital();
  else if (k === 'base') g = base();
  else if (k === 'cornice') g = moulding(false);
  else if (k === 'plinth') g = moulding(true);
  else if (k === 'rock') g = rock();
  else if (k === 'spire') { g = lathe(4, [[0.66, -0.5], [0.7071, -0.44], [0.3, 0.2], [0.02, 0.5]]); g.rotateY(Math.PI / 4); g.computeVertexNormals(); }
  else {
    // angular rubble: hull of a box whose corners were knocked off
    const pts: THREE.Vector3[] = [];
    let h = k === 'chunkA' ? 3.1 : 8.7;
    const rnd = () => ((h = Math.abs(Math.sin(h * 91.7 + 3.3) * 4375.5) % 1), h);
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
      const cut = rnd() < 0.5 ? 0.12 : 0.42;
      for (let i = 0; i < 3; i++) pts.push(V(x * (0.5 - (i === 0 ? cut : rnd() * 0.08)), y * (0.5 - (i === 1 ? cut : rnd() * 0.08)), z * (0.5 - (i === 2 ? cut : rnd() * 0.08))));
    }
    g = new ConvexGeometry(pts);
  }
  // radial normals keep the inverted-hull outline closed across hard creases
  const n = g.attributes.position.clone(), t = V(0, 0, 0);
  for (let i = 0; i < n.count; i++) { t.fromBufferAttribute(n, i); if (k !== 'rock' && !k.startsWith('chunk') && k !== 'spire') t.y *= 0.5; t.normalize(); n.setXYZ(i, t.x, t.y, t.z); }
  g.setAttribute('aSm', n);
  return g;
}

const DISSOLVE = /* glsl */ `float dissN(vec3 p){return vn3(p*3.6)*.62+vn3(p*10.)*.38;}`;
/** aGlow.w tapers a block: positive widens x toward the top (arch wedges), negative narrows x and z (spires). aCut tilts the top (xy) and bottom (zw) faces for sword cuts. */
const V_PARS = (k: Kind) => /* glsl */ `attribute vec4 aFx; attribute vec4 aGlow; attribute vec4 aCut; ${k === 'box' ? 'attribute vec3 aCore;' : ''} varying vec4 vFx; varying vec3 vGlow; varying vec3 vSz; varying float vChip; varying float vCav; varying float vTp;
vec3 iscale(){return max(vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz)),vec3(1e-4));}`;
const BLOCK = `vec3 core=aCore*(.5*sz-${BEVEL}); vec3 ec=step(.99,abs(aCore)); float edges=ec.x+ec.y+ec.z; vec3 sd=vec3(aFx.z*41.,aFx.z*17.,aFx.z*29.);
 float hn=vn3(core*2.3+sd); float corner=h31(floor(aCore*1.5+2.)+floor(aFx.z*997.));
 float chip=0.; if(edges>1.5) chip=smoothstep(.50,.78,hn)*.13; if(edges>2.5) chip=max(chip,corner>.66?.10+.28*(corner-.66)/.34:0.); chip*=min(1.,min(sz.x,min(sz.y,sz.z))*1.2)*(aFx.y>.01?.28:.8); vChip=chip;
 core-=sign(aCore)*ec*chip; if(edges<1.5) core+=ec*sign(aCore)*(vn3(core*1.4+sd.zxy)-.42)*.07;
 transformed=(core+normal*${BEVEL}*(1.-chip*2.))/sz;`;
const WEAR = `{ float wn=vn3(position*sz*1.7+aFx.z*37.); float w=smoothstep(.56,.78,wn); vChip=w*.12; transformed.xz*=1.-w*.085; }`;
const TAIL = `{ float tp=aGlow.w; float q=1.-abs(tp)*(transformed.y); transformed.x*=tp>0.?2.-q:q; if(tp<0.) transformed.z*=q; }
 transformed.y+=dot(transformed.xz,transformed.y>0.?aCut.xy:aCut.zw)*min(1.,abs(transformed.y)*2.05);`;
const shapeGLSL = (k: Kind) => `vChip=0.; vTp=abs(aGlow.w); ${k === 'box' ? BLOCK : k === 'rock' || k === 'spire' || k.startsWith('chunk') ? '' : WEAR} ${TAIL}`;

export function stoneMaterial(k: Kind) {
  const chunk = k.startsWith('chunk'), round = k === 'shaft' || k === 'stump', drum = k === 'drum', mould = k === 'capital' || k === 'base' || k === 'cornice' || k === 'plinth', box = k === 'box';
  return toon({}, {
    key: 'stone-' + (box ? 'box' : drum ? 'drum' : chunk ? 'chunk' : round ? 'round' : mould ? 'mould' : 'rock'), rim: 0.28, vPars: V_PARS(k),
    vNormal: 'objectNormal*=iscale();',
    vPos: `{vec3 sz=iscale(); vSz=sz; vFx=aFx; vGlow=aGlow.rgb; ${shapeGLSL(k)} vCav=length(position.xz); vOp=transformed*sz;}`,
    fPars: DISSOLVE + /* glsl */ `varying vec4 vFx; varying vec3 vGlow; varying vec3 vSz; varying float vChip,vCav,vTp; vec3 sEm;
    // courses of small bricks painted across a block: x = joint darkness, y = per-brick tone
    vec2 bricks(vec2 uv,float h,float sd){ float n=max(1.,floor(h/.44+.5)),bh=h/n; float v=uv.y/bh+.5*n; float ro=floor(v); float bl=.78+.34*h11(ro+sd*91.); float u=uv.x/bl+h11(ro*3.7+sd*57.);
      vec2 f=vec2(fract(u)*bl,fract(v)*bh); vec2 e=min(f,vec2(bl,bh)-f); float wob=(vn2(uv*6.+sd*9.)-.5)*.022; float d=min(e.x,e.y)+wob;
      return vec2(1.-smoothstep(.006,.034,d),h21(vec2(floor(u)+ro*7.,ro+floor(sd*400.)))); }`,
    // chipped corners and boulders shade as flat facets
    normal: box ? 'if(vChip>.02){ vec3 fn=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition))); normal=normalize(mix(normal,-fn*sign(dot(-fn,normal)),smoothstep(.02,.06,vChip))); }' : '',
    color: /* glsl */ `{
      vec3 q=vOp+vFx.z*19.; float n1=vn3(q*.75),n2=vn3(q*2.6),n3=vn3(q*8.5);
      vec3 st=mix(${glc('#ccbfa6')},${glc('#9d968a')},smoothstep(.34,.74,n1));
      st=mix(st,${glc('#b89b74')},smoothstep(.62,.8,vn3(q*.5+8.))*.5);
      st*=.86+.12*smoothstep(.40,.46,n2)+.09*smoothstep(.57,.62,n2);
      // strata and chisel marks
      float str=vn2(vec2(vOp.y*7.+n1*2.,vFx.z*50.)); st*=.93+.09*smoothstep(.42,.5,str); st*=.95+.09*step(.55,n3);
      float cr=abs(vn3(q*1.15+n2*.6)-.5); float cm=step(n1,.55); st*=mix(.58,1.,max(smoothstep(.002,.012,cr),1.-cm)); st*=mix(.84,1.,max(smoothstep(.01,.075,cr),1.-cm));
      vec3 hs=vSz*.5; vec3 e=hs-abs(vOp); float mx=max(e.x,max(e.y,e.z)),mn=min(e.x,min(e.y,e.z));
      // occlusion: soot under ledges, damp feet, dark joints, then a worn bright arris
      float hY=(vOp.y+hs.y); st*=mix(vec3(.62,.58,.54),vec3(1.),smoothstep(0.,.55,hY+.16*n2)); st*=mix(vec3(.62,.58,.50),vec3(1.),smoothstep(-.1,1.9,vWp.y+n2*.5)); st*=vOn.y<-.5?.62:1.;
      ${box ? `float ed=e.x+e.y+e.z-mx-mn; float worn=(1.-smoothstep(.035,.075+.09*n2,ed))*smoothstep(.30,.5,n2+n3*.3); st=mix(st*mix(.70,1.,smoothstep(.0,.03,ed)),${glc('#ecdcb8')},worn*.6); st=mix(st,${glc('#dcc69c')}*(.86+.2*n3),smoothstep(.015,.05,vChip)*.75);` : ''}
      ${round ? `float side=step(abs(vOn.y),.6); st*=mix(vec3(1.),mix(vec3(.60,.54,.47),vec3(1.14,1.11,1.04),smoothstep(.446,.480,vCav)),side); st*=mix(.62,1.,smoothstep(.0,.055,e.y)); st=mix(st,${glc('#ecdcb8')},side*smoothstep(.488,.499,vCav)*smoothstep(.35,.55,n2)*.45);` : ''}
      ${mould ? `st*=mix(vec3(.52,.47,.41),vec3(1.),smoothstep(.31,.47,vCav+.05*n2)); st=mix(st,${glc('#ecdcb8')},smoothstep(.485,.5,max(abs(vOp.x/vSz.x),abs(vOp.z/vSz.z)))*step(abs(vOn.y),.7)*smoothstep(.4,.6,n2)*.4);` : ''}
      ${box || drum ? `{ vec2 uv=${drum ? 'vec2(atan(vOp.x,vOp.z)*vSz.x*.5,vOp.y)' : 'abs(vOn.x)>.5?vec2(vOp.z,vOp.y):vec2(vOp.x,vOp.y)'}; float flat_=step(abs(vOn.y),.35);
        if(vTp<.001&&vSz.y>.7&&flat_>.5){ vec2 bk=bricks(uv,vSz.y,vFx.z); st*=.84+.30*bk.y; st*=mix(1.,.50,bk.x*(.55+.45*n2)); }
        if(vFx.y>.01&&flat_>.5){ float per=${drum ? '1.9' : '2.1'}; vec2 q2=vec2(uv.x-per*floor(uv.x/per+.5),uv.y+.04); float hw=.23,hh=vSz.y*.32; vec2 a2=vec2(abs(q2.x),q2.y); float rd=a2.y>hh-hw?length(vec2(a2.x,a2.y-hh+hw))-hw:max(a2.x-hw,-hh-a2.y);
          st=mix(st,${glc('#cdbb95')},smoothstep(.13,.11,rd)*.75); st*=mix(1.,.55,smoothstep(.03,.0,abs(rd-.12))); st=mix(st,${glc('#211b17')}*(1.+.8*smoothstep(0.,-hw,rd)),smoothstep(.02,.0,rd)); } }` : ''}
      ${chunk ? `st=mix(st*1.08,${glc('#cdb88f')},.35);` : ''}
      st*=vColor.rgb;
      float up=smoothstep(.35,.75,vOn.y); float hang=(1.-smoothstep(.05,.18+.62*vn2(vec2(q.x*2.1+q.z*2.1,3.)),vSz.y*.5-vOp.y))*step(-.3,vOn.y);
      float mo=smoothstep(.52,.60,(up*.60+hang*.46*(1.-up)+(n1-.5)*.75+(n2-.5)*.5)*min(vFx.w,1.4));
      vec3 mc=mix(${glc('#5d6f30')},${glc('#93994a')},smoothstep(.4,.62,n2*.6+n3*.4+up*.12)); st=mix(st,mc,mo);
      sEm=vec3(0.);
      sEm+=vGlow*(.10+.45*smoothstep(.45,.7,n2)+1.8*smoothstep(.035,.0,cr));
      if(vFx.x>.001){ float dn=dissN(q); float d=vFx.x*1.08; if(dn<d) discard; float ed2=1.-smoothstep(d,d+.11,dn); sEm+=(vGlow*2.+vec3(.12))*ed2*3.2; }
      diffuseColor.rgb=st; }`,
    emissive: 'totalEmissiveRadiance+=sEm;',
  });
}

export function outlineMaterial(k: Kind) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, uniforms: U as never,
    vertexShader: `${NOISE}\nattribute vec3 aSm; ${V_PARS(k)} varying vec3 vQ; varying float vD;
      void main(){ vec3 sz=iscale(); vec3 transformed=position; ${shapeGLSL(k)} vCav=0.; vFx=aFx; vGlow=aGlow.rgb; vSz=sz; vQ=transformed*sz+aFx.z*19.;
      vec4 w=modelMatrix*instanceMatrix*vec4(transformed,1.); vec3 n=normalize(mat3(instanceMatrix)*(aSm/sz)); float d=length(w.xyz-cameraPosition); vD=d;
      w.xyz+=n*clamp(d*.0011,.007,.034)*step(.02,sz.x); gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `${NOISE}\n${DISSOLVE} varying vec4 vFx; varying vec3 vQ; varying float vD; void main(){ if(vFx.x>.001&&dissN(vQ)<vFx.x*1.08) discard;
      gl_FragColor=vec4(mix(${glc('#2c231c')},${glc('#8b97a0')},smoothstep(25.,120.,vD)),1.); }`,
  });
}
