import * as THREE from 'three';
import { NOISE, U } from '../render/shared';

const V3 = THREE.Vector3;
const N = NOISE;

/** Magic circle, drawn once as crisp line art. */
function sigilTexture() {
  const S = 1024, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  x.fillStyle = '#000'; x.fillRect(0, 0, S, S);
  x.translate(S / 2, S / 2); x.strokeStyle = x.fillStyle = '#fff'; x.lineCap = 'round'; x.lineJoin = 'round';
  const ring = (r: number, w: number) => { x.lineWidth = w; x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke(); };
  const poly = (n: number, k: number, r: number, w: number, o = 0) => {
    x.lineWidth = w; x.beginPath();
    for (let i = 0; i <= n; i++) { const a = ((i * k) / n) * Math.PI * 2 + o; x.lineTo(Math.sin(a) * r, -Math.cos(a) * r); }
    x.closePath(); x.stroke();
  };
  ring(488, 9); ring(470, 3); ring(396, 5); ring(300, 7); ring(286, 2.5); ring(128, 6); ring(112, 2);
  poly(3, 1, 300, 6); poly(3, 1, 300, 6, Math.PI); poly(8, 3, 396, 2.5);
  const rune = (i: number, h: number) => {
    x.lineWidth = 5; x.beginPath(); x.moveTo(0, -h); x.lineTo(0, h);
    const b = (i * 2654435761) >>> 0;
    if (b & 1) { x.moveTo(0, -h); x.lineTo(h * 0.7, -h * 0.35); }
    if (b & 2) { x.moveTo(0, 0); x.lineTo(-h * 0.7, -h * 0.5); }
    if (b & 4) { x.moveTo(0, 0); x.lineTo(h * 0.7, h * 0.5); }
    if (b & 8) { x.moveTo(-h * 0.6, h); x.lineTo(h * 0.6, h); }
    if (b & 16) { x.moveTo(h * 0.65, -h * 0.35); x.lineTo(h * 0.65, h * 0.4); }
    x.stroke();
    if (b & 32) { x.beginPath(); x.arc(-h * 0.5, h * 0.45, h * 0.2, 0, 7); x.stroke(); }
  };
  for (let i = 0; i < 36; i++) { x.save(); x.rotate((i / 36) * 6.2832); x.translate(0, -433); rune(i + 3, 22); x.restore(); }
  for (let i = 0; i < 18; i++) { x.save(); x.rotate((i / 18) * 6.2832); x.translate(0, -207); rune(i + 71, 15); x.restore(); }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 6.2832;
    x.save(); x.translate(Math.sin(a) * 348, -Math.cos(a) * 348);
    x.fillStyle = '#000'; x.beginPath(); x.arc(0, 0, 38, 0, 7); x.fill();
    ring(38, 5); ring(28, 2); rune(i + 9, 14); x.restore();
  }
  poly(4, 1, 100, 4); poly(4, 1, 100, 4, Math.PI / 4); ring(38, 5);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

/** Sacred seal split into three independently rotating layers: R = rune bands, G = star polygons, B = inner geometry. */
function sealTexture() {
  const S = 1536, layer = (draw: (x: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas'); c.width = c.height = S;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.translate(S / 2, S / 2); x.strokeStyle = x.fillStyle = '#fff'; x.lineJoin = 'miter'; x.lineCap = 'butt';
    draw(x);
    return x.getImageData(0, 0, S, S).data;
  };
  type X = CanvasRenderingContext2D;
  const ring = (x: X, r: number, w: number) => { x.lineWidth = w; x.beginPath(); x.arc(0, 0, r, 0, 7); x.stroke(); };
  const star = (x: X, n: number, k: number, r: number, w: number, o = 0) => { x.lineWidth = w; for (let s = 0; s < (n % k ? 1 : k); s++) { x.beginPath(); for (let i = 0; i <= n; i++) { const a = (((i * k) % n) / n + s / n) * Math.PI * 2 + o; x.lineTo(Math.sin(a) * r, -Math.cos(a) * r); } x.stroke(); } };
  const spin = (x: X, n: number, f: (i: number) => void) => { for (let i = 0; i < n; i++) { x.save(); x.rotate((i / n) * Math.PI * 2); f(i); x.restore(); } };
  const rune = (x: X, i: number, h: number) => { const b = (i * 2654435761) >>> 0; x.lineWidth = h * 0.27; x.beginPath(); x.moveTo(-h * 0.3, -h); x.lineTo(-h * 0.3, h); if (b & 1) { x.moveTo(-h * 0.3, -h); x.lineTo(h * 0.55, -h * 0.3); } if (b & 2) { x.moveTo(-h * 0.3, 0); x.lineTo(h * 0.55, h * 0.6); } if (b & 4) { x.moveTo(h * 0.5, -h); x.lineTo(h * 0.5, h * 0.5); } if (b & 8) { x.moveTo(-h * 0.6, h * 0.9); x.lineTo(h * 0.6, h * 0.9); } x.stroke(); };
  const wipe = (x: X, y: number, r: number) => { x.save(); x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(0, y, r, 0, 7); x.fill(); x.restore(); };
  /** a word of runes set on a circle */
  const word = (x: X, r: number, from: number, n: number, h: number, sd: number) => { for (let i = 0; i < n; i++) { x.save(); x.rotate(from + (i * h * 1.75) / r); x.translate(0, -r); rune(x, i * 5 + sd, h); x.restore(); } };
  const q = S / 1024;
  // rim: hairline rings, a full band of runes and three medallions, with needles past the edge
  const A = layer((x) => {
    x.scale(q, q);
    ring(x, 456, 7); ring(x, 441, 2.5); ring(x, 372, 4.5); ring(x, 361, 1.8);
    for (let i = 0; i < 6; i++) word(x, 406, i * 1.0472 + 0.2, 13, 15, i * 17 + 3);
    spin(x, 3, (i) => { wipe(x, -414, 64); x.translate(0, -414); ring(x, 64, 6); ring(x, 53, 2.2); spin(x, 6, () => { x.lineWidth = 5; x.beginPath(); x.moveTo(0, -36); x.lineTo(0, -9); x.moveTo(-9, -24); x.lineTo(0, -14); x.lineTo(9, -24); x.stroke(); }); x.beginPath(); x.arc(0, 0, 5 + i, 0, 7); x.fill(); });
    spin(x, 6, (i) => { const l = i % 2 ? 494 : 510; x.beginPath(); x.moveTo(0, -l); x.lineTo(5, i % 2 ? -456 : -476); x.lineTo(-5, i % 2 ? -456 : -476); x.fill(); });
  });
  // the star turns with the rim, so its points stay under the medallions
  const B = layer((x) => {
    x.scale(q, q);
    star(x, 6, 2, 360, 4.5); star(x, 6, 2, 334, 1.6); star(x, 12, 5, 360, 1.5); star(x, 3, 1, 360, 2.4, Math.PI);
    spin(x, 6, (i) => word(x, 304, -0.13, 5, 11, i * 11 + 40)); wipe(x, 0, 208);
    spin(x, 6, () => { x.lineWidth = 2; x.beginPath(); x.moveTo(0, -372); x.lineTo(0, -208); x.stroke(); x.beginPath(); x.moveTo(0, -262); x.lineTo(7, -244); x.lineTo(0, -226); x.lineTo(-7, -244); x.fill(); });
  });
  const C = layer((x) => {
    x.scale(q, q);
    ring(x, 206, 5); ring(x, 196, 1.8); ring(x, 150, 3.5); word(x, 173, 0, 38, 10.3, 5);
    star(x, 8, 3, 148, 2.4); star(x, 4, 1, 148, 2); ring(x, 92, 3.5); ring(x, 84, 1.5); star(x, 6, 2, 84, 2.6); ring(x, 38, 3);
  });
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!, im = g.createImageData(S, S);
  for (let i = 0; i < im.data.length; i += 4) { im.data[i] = A[i + 3]; im.data[i + 1] = B[i + 3]; im.data[i + 2] = C[i + 3]; im.data[i + 3] = 255; }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

const VS = 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vUv=uv; vP=position; vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }';
// beams are viewed nearly end-on, so shade them against the view direction with the axis removed
const BEAM_VS = VS.replace('vV=normalize(-mv.xyz);', 'vec3 ax=normalize(mat3(modelViewMatrix)*vec3(0.,0.,1.)); vec3 e=normalize(-mv.xyz); vV=e-ax*dot(e,ax);');
const COLUMN_VS = BEAM_VS.replace('void main(){', 'uniform float len,land; void main(){').replace('vec4 mv=modelViewMatrix*vec4(position,1.);', 'float R=length(modelMatrix[0].xyz); float q=(1.-position.z)*len/R; vec4 mv=modelViewMatrix*vec4(position.xy*(1.+land*.75*exp(-q*1.5)),position.z,1.);');
const FS = 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vP; uniform float uTime,k,a; uniform vec3 c;';

type Mk = { geo: THREE.BufferGeometry; frag: string; extra?: Record<string, unknown>; add?: boolean; side?: THREE.Side; vs?: string };
type Live = { m: THREE.Mesh; pool: string; t: number; d: number; f?: (k: number, m: THREE.Mesh) => void; hold: boolean };

export interface Handle { m: THREE.Mesh; u: Record<string, THREE.IUniform>; end(fade?: number): void }

/** Three ribbon strands; the vertex shader winds them, x = strand, y = edge, z = 0..1 along the beam. */
function helixGeo() {
  const N = 90, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let s = 0; s < 3; s++) for (let i = 0; i <= N; i++) {
    const b = pos.length / 3;
    pos.push(s, -1, i / N, s, 1, i / N); uv.push(0, i / N, 1, i / N);
    if (i < N) idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(pos.length).fill(0), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Pooled, shader-driven effect meshes. `k` runs 0..1 over an effect's life; `a` is its opacity. */
export class Effects {
  group = new THREE.Group();
  private pools: Record<string, THREE.Mesh[]> = {};
  private live: Live[] = [];
  private lights: { l: THREE.PointLight; t: number; d: number; i: number }[] = [];
  private kinds: Record<string, Mk>;

  constructor() {
    const disc = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), quad = new THREE.PlaneGeometry(2, 2), sph = new THREE.IcosahedronGeometry(1, 5);
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 20, 24, true).translate(0, 0.5, 0).rotateX(Math.PI / 2); // unit beam along +z
    const cres = crescent();
    this.kinds = {
      ring: { geo: disc, frag: `${N} void main(){ vec2 p=vUv*2.-1.; float r=length(p),an=atan(p.y,p.x); float w=mix(.34,.03,k); float n=vn2(vec2(an*5.,k*3.))*.05*(1.-k); float x=(k*.94+n-r)/w; float b=step(0.,x)*pow(max(1.-x,0.),2.4); gl_FragColor=vec4(c*b*a*(1.-k*k),1.); }` },
      dome: { geo: sph, frag: `${N} void main(){ float f=1.-abs(dot(normalize(vN),normalize(vV))); float n=vn3(vP*4.+k*3.); float b=pow(f,2.6)*1.5+step(.80,f+n*.2)*.5; gl_FragColor=vec4(c*b*a*pow(1.-k,1.4),1.); }` },
      sigil: { geo: disc, extra: { t: sigilTexture() }, frag: `uniform sampler2D t; vec2 rot(vec2 p,float q){return mat2(cos(q),sin(q),-sin(q),cos(q))*p;}
        void main(){ vec2 p=vUv*2.-1.; float r=length(p); if(r>1.) discard; float dir=r>.79?1.:(r>.575?-1.3:(r>.24?1.9:-3.)); 
        float s=texture2D(t,rot(p,uTime*.35*dir)*.5+.5).r; float rev=smoothstep(r-.05,r+.03,k*1.12); float ed=smoothstep(.08,0.,abs(r-k*1.08))*step(k,.99); 
        gl_FragColor=vec4(c*(s*.62*rev+ed*.4+.03*rev)*a,1.); }` },
      orb: { geo: sph, frag: `${N} void main(){ vec3 q=vP*2.6; float t=uTime*2.4; float n=vn3(q+vec3(0.,-t,t*.6)); n=n*.65+vn3(q*2.3+n*2.-t)*.35; float f=max(dot(normalize(vN),normalize(vV)),0.); vec3 col=mix(c*.55,c*2.6,smoothstep(.38,.62,n)); col=mix(col,vec3(1.8)+c*.8,smoothstep(.62,.98,f*.72+n*.42)); float al=smoothstep(.02,.30,f+n*.18); gl_FragColor=vec4(col,al*a); }`, add: false },
      void: { geo: sph, frag: `${N} void main(){ vec3 v=vP; float an=uTime*5.; v.xz=mat2(cos(an),sin(an),-sin(an),cos(an))*v.xz; float n=vn3(v*3.+uTime*2.)*.6+vn3(v*7.-uTime*4.)*.4; float f=max(dot(normalize(vN),normalize(vV)),0.);
        vec3 col=mix(vec3(.04,.0,.14),vec3(.55,.08,1.9),smoothstep(.36,.6,n)); col=mix(col,vec3(3.2,1.1,4.6),smoothstep(.56,.72,n)); col=mix(col,vec3(5.,4.4,6.),smoothstep(.80,.97,f+n*.12-.02)); col+=vec3(1.5,.35,3.2)*pow(1.-f,2.)*1.6; gl_FragColor=vec4(col,a*smoothstep(.0,.14,f)); }`, add: false },
      halo: { geo: quad, vs: 'varying vec2 vUv; void main(){ vUv=uv; float s=length(modelMatrix[0].xyz); vec4 mv=viewMatrix*vec4(modelMatrix[3].xyz,1.); mv.xy+=position.xy*s; mv.z+=.2; gl_Position=projectionMatrix*mv; }',
        frag: `${N} void main(){ vec2 p=vUv*2.-1.; float r=length(p),an=atan(p.y,p.x); float ry=.7+.5*vn2(vec2(an*4.+uTime*1.5,uTime*2.)); gl_FragColor=vec4(c*(pow(max(1.-r,0.),2.6)*ry+exp(-r*r*26.)*.5)*a,1.); }` },
      beam: { geo: cyl, vs: BEAM_VS, frag: `${N} uniform float len; void main(){ float f=abs(dot(normalize(vN),normalize(vV))); float z=vP.z*len; float n=vn2(vec2(z*.55-uTime*34.,atan(vP.y,vP.x)*1.5)); float n2=vn2(vec2(z*2.4-uTime*70.,atan(vP.y,vP.x)*3.)); vec3 col=c*(pow(f,1.6)*(.45+.9*n)+step(.66,n2)*f*.8); gl_FragColor=vec4(col*a*smoothstep(0.,.02,vP.z)*smoothstep(1.,.985,vP.z),1.); }`, extra: { len: 1 } },
      // pillar of judgment: cream-white core inside streaming golden flame. Strands run the length of it and fray at the edge.
      column: { geo: cyl, add: false, extra: { len: 1, land: 1 }, vs: COLUMN_VS, frag: `${N} uniform float len; void main(){ float f=clamp(abs(dot(normalize(vN),normalize(vV))),0.,1.); float x=sqrt(1.-f*f); float z=vP.z*len; vec2 d=vP.xy;
        float n=vn3(vec3(d*1.7,z*.22-uTime*4.)); float n2=vn3(vec3(d*5.,z*.22-uTime*8.)); float n3=vn3(vec3(d*13.,z*.26-uTime*12.)); float str=n*.38+n2*.36+n3*.26;
        float r1=1.-abs(2.*vn3(vec3(d*7.+3.,z*.10-uTime*6.))-1.),r2=1.-abs(2.*vn3(vec3(d*3.2,z*.34-uTime*9.))-1.); float wisp=max(pow(r1,7.),pow(r2,9.));
        float e=x*1.42+(str-.5)*2.1; float core=1.-smoothstep(.16,.46,e+(n3-.5)*.3); float mid=1.-smoothstep(.36,.80,e); float al=1.-smoothstep(.70,.96,e); al=max(al*mix(1.,.30+.70*smoothstep(.38,.60,n2),smoothstep(.45,.9,x)),wisp*.85*smoothstep(1.,.72,x)); al*=smoothstep(1.,.86,x);
        vec3 col=mix(c*vec3(.40,.21,.08),c*vec3(.58,.50,.42),mid); col=mix(col,vec3(1.95,1.62,.80),wisp*.8); col=mix(col,vec3(2.6,2.4,1.75),core); col*=.80+.36*smoothstep(.35,.65,n3);
        gl_FragColor=vec4(col,al*a*smoothstep(0.,.02,vP.z)); }` },
      // loose ribbons of light circling a column, opening into wide loops near the ground
      helix: { geo: helixGeo(), side: THREE.DoubleSide, extra: { len: 1 }, vs: 'varying vec2 vUv; uniform float uTime,len; void main(){ vUv=uv; float R=length(modelMatrix[0].xyz); float z=position.z*len; float s=position.x*2.0944; float g=exp(-(len-z)/R*.42); float an=s*1.3+z*(.34+.12*position.x)-uTime*(5.5+position.x)+g*2.; float r=1.25+.45*sin(z*.4+s*3.+uTime*2.3)+g*(1.9+.8*position.x); float zz=position.z-g*.02*position.x+position.y*(.15+.12*sin(z*.6+s))/len*R; gl_Position=projectionMatrix*modelViewMatrix*vec4(cos(an)*r,sin(an)*r,zz,1.); }',
        frag: `void main(){ float x=abs(vUv.x*2.-1.); float flow=smoothstep(.05,.8,.5+.5*sin(vUv.y*8.-uTime*7.)); gl_FragColor=vec4((c*pow(1.-x,1.5)*.75+vec3(1.2,1.,.5)*smoothstep(.45,.1,x))*flow*a*smoothstep(0.,.1,vUv.y)*smoothstep(1.,.97,vUv.y),1.); }` },
      slash: { geo: cres, side: THREE.DoubleSide, frag: `${N} void main(){ float u=vUv.x,v=vUv.y; float tip=sin(u*3.14159); float grow=smoothstep(u-.02,u,k*5.); float w=tip*(1.-smoothstep(.35,1.,k)); float q=(1.-v)/max(w,1e-3); float f=max(fwidth(q),1e-3); float s=1.-smoothstep(1.-f,1.+f,q); vec3 col=mix(vec3(6.,3.,2.6),c,smoothstep(.10-f,.10+f,q)); col=mix(col,vec3(.012,.002,.008),smoothstep(.36-f,.36+f,q)); col=mix(col,c*.8,smoothstep(.86-f,.86+f,q)); s*=smoothstep(.02,.16,w); if(s*grow<.004) discard; gl_FragColor=vec4(col,s*grow*a); }`, add: false },
      // sacred seal: fine cream-gold linework on clear air with a soft bloom round every line; `h` heats it before firing
      seal: { geo: disc, side: THREE.DoubleSide, extra: { t: sealTexture(), h: 0 }, frag: `uniform sampler2D t; uniform float h; vec2 rot(vec2 p,float q){return mat2(cos(q),sin(q),-sin(q),cos(q))*p*.5+.5;}
        void main(){ vec2 p=vUv*2.-1.; float r=length(p); if(r>1.) discard; float s=uTime*(1.+h*1.2); vec2 u1=rot(p,s*.16),u2=rot(p,-s*.42);
        vec3 a1=texture2D(t,u1,-.6).rgb,a2=texture2D(t,u2,-.6).rgb,b1=texture2D(t,u1,3.6).rgb,b2=texture2D(t,u2,3.6).rgb; float l=max(max(a1.r,a1.g*.85),a2.b); float soft=max(max(b1.r,b1.g),b2.b); float rev=smoothstep(r-.04,r+.02,k*1.1);
        float edge=smoothstep(.04,0.,abs(r-k*1.05))*step(k,.995); float hot=h*(.6*exp(-r*r*60.)+.12*exp(-r*r*10.)); float lit=smoothstep(.12,.62,l);
        vec3 col=mix(vec3(1.35,.82,.24),vec3(1.38,1.22,.74)*(1.+h*.12),lit); col=mix(col,vec3(3.6,3.1,1.9),clamp(hot*1.6,0.,1.)); float al=clamp((lit*.95+soft*.42+hot)*rev+edge,0.,1.); gl_FragColor=vec4(col,al*a); }`, add: false },
      // iaido cut: a hard-edged spindle. Obsidian body, blood-red rim, one white-hot cutting edge
      cut: { geo: quad, side: THREE.DoubleSide, extra: { ob: 1 }, frag: `uniform float ob; void main(){ float x=vUv.x*2.-1.,y=(vUv.y*2.-1.)*1.7; float head=mix(-1.,1.04,min(1.,k*7.)); if(x>head) discard;
        float body=pow(max(1.-x*x,0.),1.25)*(1.-smoothstep(.42,1.,k)); float px=max(fwidth(y),1e-4)*1.3; float e=max(body,px); float thin=clamp(body/px,0.,1.); // never thinner than a pixel: fade instead of breaking into dots
        float q=abs(y)/e; float f=max(fwidth(q),1e-3);
        float solid=1.-smoothstep(1.-f,1.+f,q); float red=smoothstep(.66-f,.66+f,q); float hot=smoothstep(.86-f,.86+f,q)*step(0.,y);
        vec3 dark=mix(c,vec3(.012,.002,.008),ob); vec3 col=mix(dark,c,red); col=mix(col,vec3(6.,3.,2.6),hot); float tip=smoothstep(.10,0.,head-x)*step(k,.16); col=mix(col,vec3(7.,5.,4.6),tip);
        float bleed=(1.-smoothstep(1.,1.7,q))*(1.-solid); float al=solid+bleed*bleed*.42*step(.02,body); al*=thin*thin; if(al<.004) discard; gl_FragColor=vec4(mix(c*.7,col,solid),al*a); }`, add: false },
      bolt: { geo: ribbon(18), frag: `uniform float w; void main(){ float x=abs(vUv.x*2.-1.); float core=smoothstep(.36,.16,x); gl_FragColor=vec4((c*pow(1.-x,1.7)*1.1+vec3(2.6,2.8,3.4)*core)*a,1.); }`, vs: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }', side: THREE.DoubleSide },
    };
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 26, 1.6);
      l.position.y = -500;
      this.lights.push({ l, t: 1, d: 1, i: 0 });
      this.group.add(l);
    }
    // one hidden instance of each so every program compiles during loading
    for (const k in this.kinds) this.pools[k] = [this.create(k)];
  }

  private create(kind: string) {
    const d = this.kinds[kind], add = d.add ?? true;
    const u: Record<string, THREE.IUniform> = { uTime: U.uTime, k: { value: 0 }, a: { value: 1 }, c: { value: new THREE.Color() } };
    for (const e in d.extra) u[e] = { value: d.extra[e] };
    const m = new THREE.Mesh(kind === 'bolt' ? d.geo.clone() : d.geo, new THREE.ShaderMaterial({
      uniforms: u, vertexShader: d.vs ?? VS, fragmentShader: FS + (add ? d.frag.replace(/\}\s*$/, '{ float mx=max(gl_FragColor.r,max(gl_FragColor.g,gl_FragColor.b)); gl_FragColor.a=min(mx,1.)*.8; } }') : d.frag), transparent: true, depthWrite: false,
      ...(add ? { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } : {}), side: d.side ?? (kind === 'dome' || kind === 'ring' || kind === 'sigil' ? THREE.DoubleSide : THREE.FrontSide),
    }));
    m.frustumCulled = false;
    m.renderOrder = add ? 7 : 6;
    m.visible = false;
    this.group.add(m);
    return m;
  }

  /** duration <= 0 keeps the mesh alive until handle.end() */
  spawn(kind: string, color: THREE.Color, dur: number, f?: Live['f']): Handle {
    const m = this.pools[kind].pop() ?? this.create(kind), u = (m.material as THREE.ShaderMaterial).uniforms;
    m.visible = true; m.scale.setScalar(1); m.quaternion.identity(); m.position.set(0, 0, 0);
    u.c.value.copy(color); u.k.value = 0; u.a.value = 1;
    const L: Live = { m, pool: kind, t: 0, d: Math.max(dur, 0.001), f, hold: dur <= 0 };
    this.live.push(L);
    f?.(0, m);
    return {
      m, u,
      end: (fade = 0.2) => {
        if (!L.hold) return;
        L.hold = false; L.t = 0; L.d = fade;
        const a0 = u.a.value as number, k0 = u.k.value as number;
        L.f = (k) => { u.a.value = a0 * (1 - k); u.k.value = k0; };
      },
    };
  }

  ring(p: THREE.Vector3, r: number, color: THREE.Color, dur = 0.55) { const h = this.spawn('ring', color, dur); h.m.position.copy(p); h.m.scale.setScalar(r); return h; }
  dome(p: THREE.Vector3, r: number, color: THREE.Color, dur = 0.5) {
    const h = this.spawn('dome', color, dur, (k, m) => m.scale.setScalar(r * (0.15 + 0.85 * (1 - Math.pow(1 - k, 3)))));
    h.m.position.copy(p);
    return h;
  }
  flare(p: THREE.Vector3, r: number, color: THREE.Color, dur = 0.25) {
    const h = this.spawn('halo', color, dur, (k, m) => { m.scale.setScalar(r * (0.6 + k * 0.6)); (m.material as THREE.ShaderMaterial).uniforms.a.value = 1.35 * (1 - k); });
    h.m.position.copy(p);
    return h;
  }
  sigil(p: THREE.Vector3, r: number, color: THREE.Color, dur: number, normal?: THREE.Vector3) {
    const h = this.spawn('sigil', color, dur, (k, m) => {
      const u = (m.material as THREE.ShaderMaterial).uniforms, t = k * dur;
      u.k.value = Math.min(1, t / Math.min(0.32, dur * 0.5)); u.a.value = Math.min(1, (dur - t) / 0.28);
    });
    h.m.position.copy(p); h.m.scale.setScalar(r);
    if (normal) h.m.quaternion.setFromUnitVectors(new V3(0, 1, 0), normal);
    return h;
  }

  /** Jagged, camera-facing ribbon from a to b, re-jittered while alive. */
  bolt(a: THREE.Vector3, b: THREE.Vector3, w: number, color: THREE.Color, dur: number, cam: THREE.Vector3, jag = 1) {
    const h = this.spawn('bolt', color, dur, undefined), pos = h.m.geometry.attributes.position as THREE.BufferAttribute, n = pos.count / 2;
    const A = a.clone(), B = b.clone(), d = new V3().subVectors(B, A), len = d.length(), side = new V3(), p = new V3(), o = new V3(), v = new V3();
    d.normalize();
    const shape = () => {
      o.set(0, 0, 0);
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1), env = Math.sin(Math.min(1, t * 1.08) * Math.PI);
        if (i) o.add(v.randomDirection().multiplyScalar(len * 0.055 * jag)).multiplyScalar(0.86);
        p.lerpVectors(A, B, t).addScaledVector(o, Math.min(1, env * 1.6));
        side.subVectors(cam, p).cross(d).normalize().multiplyScalar(w * 1.6 * (0.45 + 0.55 * (1 - t)));
        pos.setXYZ(i * 2, p.x - side.x, p.y - side.y, p.z - side.z); pos.setXYZ(i * 2 + 1, p.x + side.x, p.y + side.y, p.z + side.z);
      }
      pos.needsUpdate = true;
    };
    shape();
    let last = 0;
    const L = this.live[this.live.length - 1];
    L.f = (k) => { if (k - last > 0.22) { last = k; shape(); } h.u.a.value = Math.pow(1 - k, 0.7) * (0.7 + Math.random() * 0.6); };
    return h;
  }

  /** One razor-straight slash: centre p, running along `axis`, thickness along `up`. ob = 0 gives a plain light streak. */
  cut(p: THREE.Vector3, axis: THREE.Vector3, up: THREE.Vector3, len: number, w: number, color: THREE.Color, dur: number, ob = 1) {
    const h = this.spawn('cut', color, dur), x = axis.clone().normalize(), z = new V3().crossVectors(x, up).normalize(), y = new V3().crossVectors(z, x);
    h.m.position.copy(p); h.m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); h.m.scale.set(len / 2, w * 1.7, 1);
    h.u.ob.value = ob;
    h.m.renderOrder = 9;
    return h;
  }
  /** Flat crescent sweeping round the blade in the plane (axis, forward). */
  arc(p: THREE.Vector3, axis: THREE.Vector3, fwd: THREE.Vector3, r: number, color: THREE.Color, dur: number) {
    const h = this.spawn('slash', color, dur), x = axis.clone().normalize(), z = fwd.clone().addScaledVector(x, -fwd.dot(x)).normalize();
    h.m.position.copy(p); h.m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, new V3().crossVectors(z, x), z)); h.m.scale.set(r, 1, r);
    return h;
  }
  seal(p: THREE.Vector3, r: number, color: THREE.Color, normal: THREE.Vector3) {
    const h = this.spawn('seal', color, 0);
    h.m.position.copy(p); h.m.scale.setScalar(r); h.m.quaternion.setFromUnitVectors(new V3(0, 1, 0), normal); h.u.h.value = 0;
    return h;
  }

  light(p: THREE.Vector3, color: THREE.Color, intensity: number, dur: number) {
    const s = this.lights.reduce((a, b) => (a.t / a.d > b.t / b.d ? a : b));
    s.l.position.copy(p); s.l.color.copy(color).multiplyScalar(1 / Math.max(color.r, color.g, color.b, 0.01)); s.i = intensity; s.t = 0; s.d = dur;
  }

  update(dt: number) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const L = this.live[i];
      if (L.hold) continue;
      L.t += dt;
      const k = Math.min(1, L.t / L.d), u = (L.m.material as THREE.ShaderMaterial).uniforms;
      if (L.pool === 'ring' || L.pool === 'dome') u.k.value = 1 - Math.pow(1 - k, 2);
      else if ((L.pool === 'cut' || L.pool === 'slash') && !L.f) u.k.value = k;
      L.f?.(k, L.m);
      if (k >= 1) { L.m.visible = false; this.pools[L.pool].push(L.m); this.live.splice(i, 1); }
    }
    for (const s of this.lights) { s.t += dt; s.l.intensity = s.i * Math.pow(Math.max(0, 1 - s.t / s.d), 1.6); }
  }
}

/** Flat crescent in the xz-plane, bulging toward +z. uv.y = 1 on the cutting edge. */
function crescent() {
  const n = 36, pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, a = (u - 0.5) * 2.5, th = Math.sin(u * Math.PI) * 0.46;
    for (const v of [0, 1]) { const r = 1 - (1 - v) * th; pos.push(Math.sin(a) * r, 0, Math.cos(a) * r - 0.6); uv.push(u, v); nor.push(0, 1, 0); }
    if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
function ribbon(n: number) {
  const g = new THREE.BufferGeometry(), uv: number[] = [], idx: number[] = [];
  for (let i = 0; i < n; i++) { uv.push(0, i / (n - 1), 1, i / (n - 1)); if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); } }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
