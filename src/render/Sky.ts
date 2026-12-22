import * as THREE from 'three';
import { NOISE, U, glc } from './shared';

/** Anime cumulus: puffs are baked once into an atlas as lit height-fields, then billboarded. */
function bakeClouds(r: THREE.WebGLRenderer) {
  const W = 2048, H = 1024;
  const rt = new THREE.WebGLRenderTarget(W, H, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: false });
  const mat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    vertexShader: `varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: /* glsl */ `varying vec2 vUv; ${NOISE}
    float seed;
    // returns (soft height, coverage); a smooth union keeps the shading billowy instead of faceted
    vec2 puffs(vec2 p){
      p+=(vec2(vn2(p*7.+seed),vn2(p*7.+seed+40.))-.5)*.045+(vec2(vn2(p*31.+seed),vn2(p*31.+seed+9.))-.5)*.022;
      float h=0.,cov=-1.;
      for(int i=0;i<60;i++){ float f=float(i)+seed*71.;
        float x=(h11(f)*2.-1.); x*=.80;
        float tower=.55+.45*sin(x*3.2+seed*2.3);
        float env=pow(max(1.-abs(x)/.88,0.),.62);
        float y=.10+pow(h11(f+.37),1.25)*env*.66*tower;
        float rr=mix(.10,.21,h11(f+.71))*(.42+.58*env)*(1.18-.6*y);
        vec2 q=(p-vec2(x,y))*vec2(1.,1.06); float d=length(q);
        float b=max(0.,1.-d*d/(rr*rr)); h+=exp(16.*(sqrt(b)*rr*1.3+(.6-y)*.12+h11(f+.13)*.05))*step(d,rr)*smoothstep(0.,.12,b);
        cov=max(cov,rr-d);
      }
      return vec2(log(h+1.)/16.,cov); }
    void main(){
      vec2 cell=floor(vUv*2.); seed=1.+cell.x+cell.y*2.; vec2 q=fract(vUv*2.);
      vec2 p=vec2(q.x*2.-1.,q.y);
      vec2 a=puffs(p); float e=.012;
      vec2 bx=puffs(p+vec2(e,0.)),by=puffs(p+vec2(0.,e));
      vec3 n=normalize(vec3(clamp((a.x-bx.x)/e,-1.6,1.6),clamp((a.x-by.x)/e,-1.6,1.6),.8));
      float l=dot(n,normalize(vec3(-.55,.75,.35)));
      float lit=smoothstep(-.35,.45,l)*.6+smoothstep(.35,.8,l)*.4;
      lit*=.62+.38*smoothstep(.02,.45,p.y);
      vec3 c=mix(${glc('#8499b2')},${glc('#c3ced8')},smoothstep(0.,.45,lit));
      c=mix(c,${glc('#fbf5e8')},smoothstep(.4,.95,lit));
      c=mix(c,${glc('#e9dccb')},(1.-smoothstep(.0,.2,p.y))*.35);
      float al=smoothstep(0.,.016,a.y)*smoothstep(.02,.17,p.y+.05*vn2(p*8.)+.03);
      al*=smoothstep(0.,.05,q.x)*smoothstep(1.,.95,q.x);
      gl_FragColor=vec4(c,al); }`,
  });
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  r.setRenderTarget(rt);
  r.render(s, new THREE.Camera());
  r.setRenderTarget(null);
  mat.dispose();
  return rt.texture;
}

export class Sky {
  group = new THREE.Group();
  private clouds: THREE.Mesh;
  private sea: THREE.Mesh;

  constructor(r: THREE.WebGLRenderer) {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1800, 32, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: { uSun: U.uSun, uTime: U.uTime },
        vertexShader: `varying vec3 vD; void main(){vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: /* glsl */ `varying vec3 vD; uniform vec3 uSun; uniform float uTime; ${NOISE}
        void main(){ vec3 d=normalize(vD); float y=d.y;
          vec3 c=mix(${glc('#e2e4dc')},${glc('#c4d7e2')},smoothstep(-.02,.12,y));
          c=mix(c,${glc('#82aace')},smoothstep(.07,.32,y));
          c=mix(c,${glc('#3d70ab')},smoothstep(.26,.72,y));
          c=mix(c,${glc('#28558f')},smoothstep(.65,1.,y));
          c=mix(c,${glc('#d5dde2')},smoothstep(.0,-.25,y));
          float s=max(dot(d,uSun),0.);
          c+=vec3(1.,.86,.6)*(pow(s,9.)*.20+pow(s,60.)*.35);
          c+=vec3(1.,.95,.82)*smoothstep(.9986,.9992,s)*7.;
          // high wispy cirrus
          vec2 w=d.xz/max(y+.12,.05); float ci=fbm2(w*vec2(1.1,3.4)+uTime*.004)*fbm2(w*.7+3.);
          c=mix(c,vec3(1.),smoothstep(.27,.55,ci)*.42*smoothstep(.12,.4,y));
          gl_FragColor=vec4(c,1.); }`,
      }),
    );
    dome.renderOrder = -100;
    dome.frustumCulled = false;
    this.group.add(dome);

    const tex = bakeClouds(r);
    this.clouds = this.ring(tex, 46, 3, (i, rnd) => {
      const R = 620 + rnd() * 620;
      const w = 260 + rnd() * 420;
      return { a: (i / 46) * Math.PI * 2 + rnd() * 0.2, R, y: -90 + rnd() * 70 + (rnd() < 0.42 ? 120 + rnd() * 330 : 0), w: w * 1.15, h: w * (0.42 + rnd() * 0.3) };
    }, 1);
    this.sea = this.ring(tex, 150, 9, (_i, rnd) => {
      const R = 130 + Math.pow(rnd(), 0.8) * 760;
      const w = 90 + R * 0.34 * (0.6 + rnd());
      return { a: rnd() * Math.PI * 2, R, y: -70 - R * 0.055 - rnd() * 22, w, h: w * 0.32 };
    }, 0.94);
    this.group.add(this.clouds, this.sea);
  }

  private ring(
    tex: THREE.Texture, n: number, seed: number,
    place: (i: number, rnd: () => number) => { a: number; R: number; y: number; w: number; h: number }, opacity: number,
  ) {
    let s = seed * 9301 + 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const items = Array.from({ length: n }, (_, i) => ({ ...place(i, rnd), c: (rnd() * 4) | 0, f: rnd() < 0.3 }));
    items.sort((a, b) => b.R - a.R);
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    items.forEach((it, i) => {
      const cx = Math.sin(it.a) * it.R, cz = Math.cos(it.a) * it.R;
      const tx = Math.cos(it.a), tz = -Math.sin(it.a);
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const o = (u - 0.5) * it.w;
        pos.push(cx + tx * o, it.y + v * it.h, cz + tz * o);
        const uu = it.f ? u : 1 - u;
        uv.push(((it.c % 2) + uu) / 2, ((it.c >> 1) + v) / 2);
      }
      idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { t: { value: tex }, uSun: U.uSun, op: { value: opacity } },
      vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w;}`,
      fragmentShader: `varying vec2 vUv; varying vec3 vW; uniform sampler2D t; uniform vec3 uSun; uniform float op;
        void main(){ vec4 c=texture2D(t,vUv); if(c.a<.01) discard; vec3 v=vW-cameraPosition; float d=length(v); float s=pow(max(dot(v/d,uSun),0.),4.);
          vec3 f=mix(${glc('#bccedb')},${glc('#f3e6cc')},s); c.rgb=mix(c.rgb*(1.+s*.22),f,(1.-exp(-d*.00105))*.62);
          float e=c.a*(1.-c.a)*4.; c.rgb+=e*s*vec3(1.,.8,.5)*.6; gl_FragColor=vec4(c.rgb,c.a*op); }`,
    }));
    m.frustumCulled = false;
    m.renderOrder = -50;
    return m;
  }

  update(cam: THREE.Vector3, t: number) {
    this.group.position.set(cam.x * 0.9, 0, cam.z * 0.9);
    this.clouds.rotation.y = t * 0.0009;
    this.sea.rotation.y = -t * 0.0016;
  }
}
