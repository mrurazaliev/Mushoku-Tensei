import * as THREE from 'three';
import { U, glc } from '../render/shared';

export interface Emit {
  p: THREE.Vector3; n?: number; color: THREE.Color; color2?: THREE.Color; spread?: number;
  /** base velocity + random spherical speed */
  v?: THREE.Vector3; speed?: number; up?: number; life?: number; size?: number; drag?: number; grav?: number;
  /** additive: 0 glow, 1 streak, 2 glint. solid: 0 cel smoke, 1 stone chip */
  type?: number; grow?: number; delay?: number;
}

/**
 * Stateless GPU particles: a spawn writes 16 floats, the vertex shader integrates motion
 * analytically, so thousands of live particles cost no per-frame CPU.
 */
class System {
  mesh: THREE.Mesh;
  private buf: THREE.InstancedInterleavedBuffer;
  private head = 0; private lo = Infinity; private hi = -1;
  private a: Float32Array;

  constructor(private max: number, solid: boolean) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new Float32Array(max * 16).fill(0);
    for (let i = 0; i < max; i++) this.a[i * 16 + 3] = -1e3;
    this.buf = new THREE.InstancedInterleavedBuffer(this.a, 16, 1);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    ['a0', 'a1', 'a2', 'a3'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = max;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: U as never, ...(solid ? {} : { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }),
      vertexShader: /* glsl */ `attribute vec4 a0,a1,a2,a3; uniform float uTime; varying vec2 vU; varying vec4 vC; varying float vT; varying float vK; varying float vS;
      void main(){ float age=uTime-a0.w,t=age/a1.w; vT=t; vU=position.xy; vC=vec4(a2.rgb,1.); float ty=floor(a3.z); vK=ty; vS=fract(a3.z)*37.;
        if(t<0.||t>=1.){gl_Position=vec4(2.,2.,2.,1.);return;}
        float dr=max(a3.x,.001); float e=(1.-exp(-dr*age))/dr;
        vec3 p=a0.xyz+a1.xyz*e+vec3(0.,.5*a3.y*age*age,0.);
        vec3 vel=a1.xyz*exp(-dr*age)+vec3(0.,a3.y*age,0.);
        float s=a2.w*mix(1.,a3.w,${solid ? '1.-pow(1.-t,2.5)' : 't'});
        ${solid ? 'if(ty>.5){ p.y=max(p.y,.06); s*=smoothstep(1.,.8,t);}' : 's*=ty>1.5?sin(t*3.14):1.;'}
        vec4 mv=viewMatrix*vec4(p,1.);
        vec2 q=position.xy;
        ${solid ? `float an=vS*3.+age*(ty>.5?9.:.35)*(fract(vS)>.5?1.:-1.); q=mat2(cos(an),sin(an),-sin(an),cos(an))*q; if(ty<.5) vU=q;` : ''}
        vec2 o=q*s;
        ${solid ? '' : `if(ty>.5&&ty<1.5){ vec3 vv=mat3(viewMatrix)*vel; vec2 d=vv.xy; float l=length(d); d=l>.001?d/l:vec2(0.,1.); o=(d*q.y*(s+l*.028)+vec2(-d.y,d.x)*q.x*s*.32); }`}
        ${solid ? 'if(ty<.5) vC.a=smoothstep(4.,11.,-mv.z);' : ''} // dust never fogs the hero or the lens
        mv.xy+=o; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: solid
        ? /* glsl */ `varying vec2 vU; varying vec4 vC; varying float vT,vK,vS; uniform float uTime;
          float h(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5);}
          float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
          void main(){ if(vK>.5){ if(abs(vU.x)+abs(vU.y)*.8>.85) discard; gl_FragColor=vec4(vC.rgb*(vU.y>-.1?1.:.62),1.); return; }
            // cel-shaded puff: lumpy sphere lit in two tones, eaten away from the shadow side
            float w=n(vU*2.3+vS)*.55+n(vU*5.2+vS*2.)*.25; float r=length(vU)+w*.62-.12; float a=1.-smoothstep(.80,.86,r);
            float er=smoothstep(.25,1.,vT); a*=smoothstep(-.09,.09,n(vU*1.9+vS+3.)*.75+n(vU*4.6+vS)*.25+.08-er*1.12)*(1.-smoothstep(.45,1.,vT))*vC.a;
            if(a<.02) discard; float z=sqrt(max(0.,1.-r*r)); float l=dot(normalize(vec3(vU+(w-.4)*.9,z+.25)),normalize(vec3(-.45,.75,.45)));
            vec3 c=mix(vC.rgb*vec3(.66,.64,.84),vC.rgb,smoothstep(.12,.2,l)); c=mix(c,vC.rgb*1.16+.05,smoothstep(.60,.68,l)); gl_FragColor=vec4(c,a*.94*smoothstep(0.,.04,vT)); }`
        : /* glsl */ `varying vec2 vU; varying vec4 vC; varying float vT,vK,vS;
          void main(){ float r=length(vU); float a; vec3 c=vC.rgb;
            if(vK>1.5){ vec2 q=abs(vU); a=smoothstep(1.,0.,q.x+q.y*8.)+smoothstep(1.,0.,q.y+q.x*8.)+smoothstep(.5,0.,r)*.6; }
            else if(vK>.5){ a=smoothstep(1.,.1,abs(vU.x))*smoothstep(1.,.2,abs(vU.y)); a+=smoothstep(.4,0.,abs(vU.x))*a; }
            else a=pow(max(1.-r,0.),2.2)*1.6;
            a*=pow(1.-vT,.8); if(a<.004) discard; c*=.7; gl_FragColor=vec4(c*a,min(1.,max(c.r,max(c.g,c.b))*a)*.7); }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = solid ? 5 : 8;
  }

  put(x: number, y: number, z: number, t: number, vx: number, vy: number, vz: number, life: number, r: number, g: number, b: number, size: number, drag: number, grav: number, type: number, grow: number) {
    const i = this.head;
    this.head = (i + 1) % this.max;
    const o = i * 16, a = this.a;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = t; a[o + 4] = vx; a[o + 5] = vy; a[o + 6] = vz; a[o + 7] = life;
    a[o + 8] = r; a[o + 9] = g; a[o + 10] = b; a[o + 11] = size; a[o + 12] = drag; a[o + 13] = grav; a[o + 14] = type + Math.random() * 0.98; a[o + 15] = grow;
    this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i);
  }
  flush() {
    if (this.hi < 0) return;
    this.buf.addUpdateRange(this.lo * 16, (this.hi - this.lo + 1) * 16);
    this.buf.needsUpdate = true;
    this.lo = Infinity; this.hi = -1;
  }
}

export class Particles {
  group = new THREE.Group();
  /** quality multiplier on spawn counts */
  density = 1;
  private add = new System(5200, false);
  private solid = new System(1500, true);
  constructor() { this.group.add(this.add.mesh, this.solid.mesh); }

  private run(s: System, e: Emit, d: { life: number; size: number; drag: number; grav: number }) {
    const want = (e.n ?? 1) * this.density, n = Math.floor(want) + (Math.random() < want % 1 ? 1 : 0), t = U.uTime.value;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.2832, u = Math.random() * 2 - 1, k = Math.sqrt(1 - u * u), x = Math.cos(a) * k, z = Math.sin(a) * k;
      const sp = (e.speed ?? 0) * (0.35 + Math.random() * 0.8), r = (e.spread ?? 0) * Math.cbrt(Math.random()), m = e.color2 ? Math.random() : 0;
      const c = e.color, c2 = e.color2 ?? c;
      s.put(e.p.x + x * r, e.p.y + u * r, e.p.z + z * r, t + (e.delay ?? 0) * Math.random(),
        (e.v?.x ?? 0) + x * sp, (e.v?.y ?? 0) + u * sp + (e.up ?? 0) * Math.random(), (e.v?.z ?? 0) + z * sp,
        (e.life ?? d.life) * (0.6 + Math.random() * 0.6), c.r + (c2.r - c.r) * m, c.g + (c2.g - c.g) * m, c.b + (c2.b - c.b) * m,
        (e.size ?? d.size) * (0.6 + Math.random() * 0.7), e.drag ?? d.drag, e.grav ?? d.grav, e.type ?? 0, e.grow ?? 1);
    }
  }
  glow(e: Emit) { this.run(this.add, { grow: 0.2, ...e }, { life: 0.7, size: 0.18, drag: 1.5, grav: 0 }); }
  smoke(e: Emit) { this.run(this.solid, { grow: 2.2, ...e, type: 0 }, { life: 1.3, size: 0.9, drag: 2.6, grav: 0.5 }); }
  chips(e: Emit) { this.run(this.solid, { grow: 1, ...e, type: 1 }, { life: 1.1, size: 0.09, drag: 0.4, grav: -19 }); }
  /** Motes that fall inward and vanish at the centre. */
  converge(c: THREE.Vector3, r: number, n: number, col: THREE.Color, life: number, size = 0.13) {
    const v = new THREE.Vector3();
    for (let i = 0; i < n * this.density; i++) {
      v.randomDirection().multiplyScalar(r * (0.7 + Math.random() * 0.5));
      this.add.put(c.x + v.x, c.y + v.y, c.z + v.z, U.uTime.value, -v.x / life, -v.y / life, -v.z / life, life, col.r, col.g, col.b, size, 0.001, 0, 1, 0.6);
    }
  }
  flush() { this.add.flush(); this.solid.flush(); }
}

/** Petals and pollen drifting through the air around the camera. */
export function ambientMotes(): THREE.Mesh {
  const n = 380, g = new THREE.InstancedBufferGeometry(), s = new Float32Array(n * 4);
  for (let i = 0; i < n * 4; i++) s[i] = Math.random();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('s', new THREE.InstancedBufferAttribute(s, 4));
  g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: U as never,
    vertexShader: `attribute vec4 s; uniform float uTime; varying vec2 vU; varying vec3 vC; varying float vP; varying float vA;
      void main(){ vU=position.xy; float pet=step(.45,s.w); vP=pet; vec3 b=vec3(44.,20.,44.); vec3 p=s.xyz*b+vec3(uTime*(1.1+s.w),-uTime*(.35+s.x*.4)*pet+sin(uTime*.5+s.y*20.)*.6,uTime*.5);
      p+=vec3(sin(uTime+s.x*30.),0.,cos(uTime*.8+s.z*30.))*.5; p=mod(p-cameraPosition+b*.5,b)+cameraPosition-b*.5; 
      vC=pet>.5?mix(${glc('#e9e2c8')},${glc('#fbf8ee')},s.x):vec3(1.5,1.3,.75); vec4 mv=viewMatrix*vec4(p,1.); vA=smoothstep(22.,14.,-mv.z)*smoothstep(1.,3.,-mv.z);
      float a=uTime*(1.+s.y*2.)+s.x*20.; vec2 q=position.xy; if(pet>.5){ q.x*=.35+.65*abs(cos(a*1.3)); q=mat2(cos(a),sin(a),-sin(a),cos(a))*q*.062; } else q*=.055; mv.xy+=q; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `varying vec2 vU; varying vec3 vC; varying float vP,vA; void main(){ float r=length(vU); float a=vP>.5?step(length(vU*vec2(1.5,1.)),.9):pow(max(1.-r,0.),2.); if(a*vA<.02) discard; gl_FragColor=vec4(vC,a*vA); }`,
  }));
  m.frustumCulled = false;
  return m;
}
