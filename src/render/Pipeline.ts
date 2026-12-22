import * as THREE from 'three';
import { SUN } from './shared';

const VERT = `varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}`;

function pass(frag: string, uniforms: Record<string, THREE.IUniform>, blending: THREE.Blending = THREE.NoBlending) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: `varying vec2 vUv;\n${frag}`, uniforms,
    depthTest: false, depthWrite: false, blending, toneMapped: false,
  });
}

/**
 * Hand-rolled post stack: MSAA HDR scene -> mip-chain bloom -> god rays -> composite.
 * The composite also owns the "anime impact" effects so they cost nothing extra.
 */
export class Pipeline {
  private scene = new THREE.Scene();
  private cam = new THREE.Camera();
  private quad: THREE.Mesh;
  private main!: THREE.WebGLRenderTarget;
  private mips: THREE.WebGLRenderTarget[] = [];
  private rays!: THREE.WebGLRenderTarget;
  raysOn = true;
  samples = 4;

  fx = {
    flash: 0, flashColor: new THREE.Color(1, 1, 1), invert: 0, chroma: 0, dim: 0, speed: 0,
    ripple: new THREE.Vector4(0.5, 0.5, 0, 0),
    /** screen x, y, radius, strength of rising heat shimmer */
    heat: new THREE.Vector4(0.5, 0.5, 0.2, 0),
  };

  private down = pass(
    `uniform sampler2D t; uniform vec2 px; uniform float first;
     vec3 s(vec2 o){vec3 c=min(texture2D(t,vUv+o*px).rgb,vec3(24.)); 
       if(first>.5){float l=max(c.r,max(c.g,c.b)); c*=smoothstep(.98,1.75,l); c/=1.+l*.16;} return c;}
     void main(){ gl_FragColor=vec4(s(vec2(0))*.25+(s(vec2(1,1))+s(vec2(-1,1))+s(vec2(1,-1))+s(vec2(-1,-1)))*.125
       +(s(vec2(2,0))+s(vec2(-2,0))+s(vec2(0,2))+s(vec2(0,-2)))*.0625,1.); }`,
    { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } },
  );
  private up = pass(
    `uniform sampler2D t; uniform vec2 px; uniform float k;
     void main(){ vec3 c=texture2D(t,vUv).rgb*4.;
      c+=(texture2D(t,vUv+vec2(px.x,0)).rgb+texture2D(t,vUv-vec2(px.x,0)).rgb+texture2D(t,vUv+vec2(0,px.y)).rgb+texture2D(t,vUv-vec2(0,px.y)).rgb)*2.;
      c+=texture2D(t,vUv+px).rgb+texture2D(t,vUv-px).rgb+texture2D(t,vUv+px*vec2(1,-1)).rgb+texture2D(t,vUv+px*vec2(-1,1)).rgb;
      gl_FragColor=vec4(c/16.*k,1.); }`,
    { t: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } }, THREE.AdditiveBlending,
  );
  private ray = pass(
    `uniform sampler2D t; uniform sampler2D d; uniform vec2 sun; uniform float amt; uniform float asp;
     float h(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5);}
     void main(){ vec2 st=(sun-vUv)*.9/26.; vec2 p=vUv+st*h(gl_FragCoord.xy); float a=0.,w=1.;
      for(int i=0;i<26;i++){ vec2 q=clamp(p,0.,1.);
        float sky=step(.99999,texture2D(d,q).r);
        float near=1.-smoothstep(.0,.75,length((q-sun)*vec2(asp,1.)));
        float l=dot(texture2D(t,q).rgb,vec3(.33));
        a+=sky*near*smoothstep(.45,1.3,l)*w; w*=.955; p+=st; }
      gl_FragColor=vec4(vec3(a/15.*amt),1.); }`,
    { t: { value: null }, d: { value: null }, sun: { value: new THREE.Vector2() }, amt: { value: 0 }, asp: { value: 1 } },
  );
  /** Contact shading from the depth buffer: tight and dark where things touch, soft in corners. */
  private ao = pass(
    `uniform sampler2D d; uniform vec2 px; uniform vec2 tanf; uniform vec2 nf;
     float lin(float z){ return nf.x*nf.y/(nf.y-z*(nf.y-nf.x)); }
     vec3 P(vec2 uv){ float z=lin(texture2D(d,uv).r); return vec3((uv*2.-1.)*tanf*z,-z); }
     void main(){ vec3 p=P(vUv); float z=-p.z; if(z>95.){ gl_FragColor=vec4(1.,z,0.,1.); return; }
      vec3 r=P(vUv+vec2(px.x,0.)),l=P(vUv-vec2(px.x,0.)),u=P(vUv+vec2(0.,px.y)),b=P(vUv-vec2(0.,px.y));
      vec3 dx=abs(r.z-p.z)<abs(p.z-l.z)?r-p:p-l, dy=abs(u.z-p.z)<abs(p.z-b.z)?u-p:p-b; vec3 n=normalize(cross(dx,dy));
      float R=mix(.75,2.2,smoothstep(4.,40.,z)); float sr=clamp(R/(z*tanf.y*2.),.004,.16); vec2 c4=mod(floor(gl_FragCoord.xy),4.); float rot=(c4.x*4.+c4.y+fract(c4.x*.5)*3.)*.3927; float a=0.;
      for(int i=0;i<11;i++){ float f=(float(i)+.5)/11.; float an=rot+float(i)*2.39996; vec2 o=vec2(cos(an)*tanf.y/tanf.x,sin(an))*sr*sqrt(f); vec3 v=P(vUv+o)-p; float vv=dot(v,v); a+=max(dot(v,n)-.02-z*.0022,0.)/(vv+.03*R)*smoothstep(R*R*1.6,0.,vv); }
      gl_FragColor=vec4(max(0.,1.-a*R*.30),z,0.,1.); }`,
    { d: { value: null }, px: { value: new THREE.Vector2() }, tanf: { value: new THREE.Vector2() }, nf: { value: new THREE.Vector2() } },
  );
  private aoBlur = pass(
    `uniform sampler2D t; uniform vec2 px; void main(){ vec2 c=texture2D(t,vUv).rg; float s=0.,w=0.; for(int j=-2;j<2;j++)for(int i=-2;i<2;i++){ vec2 q=texture2D(t,vUv+(vec2(float(i),float(j))+.5)*px).rg; float k=exp(-abs(q.g-c.g)/(c.g*.03+.05)*2.); s+=q.r*k; w+=k; } gl_FragColor=vec4(w>.01?s/w:c.r,c.g,0.,1.); }`,
    { t: { value: null }, px: { value: new THREE.Vector2() } },
  );
  private aoA!: THREE.WebGLRenderTarget; private aoB!: THREE.WebGLRenderTarget;
  aoOn = true;
  private comp = pass(
    `uniform sampler2D tS,tB,tR,tA; uniform float aoK; uniform float flash,invert,chroma,dim,speed,time,asp; uniform vec3 fcol; uniform vec4 ripple,heat;
     float hs(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5);}
     float hn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+1.),f.x),f.y);}
     float h1(float p){return fract(sin(p*127.1)*43758.5);}
     vec3 curve(vec3 x){ const float a=.58; vec3 y=a+(1.-a)*tanh((x-a)/(1.-a)*.78); y=mix(x,y,step(a,x)); float m=max(x.r,max(x.g,x.b)); float t=m<a?m:a+(1.-a)*tanh((m-a)/(1.-a)*.78); return mix(y,x*(t/max(m,1e-4)),.55); }
     vec3 srgb(vec3 c){return mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));}
     void main(){
      vec2 uv=vUv; vec2 rd=(uv-ripple.xy)*vec2(asp,1.); float rl=length(rd);
      float rw=exp(-pow((rl-ripple.z)*11.,2.))*ripple.w; uv-=rd/max(rl,.01)*rw*.05/vec2(asp,1.);
      if(heat.w>.003){ vec2 hd=(vUv-heat.xy)*vec2(asp,.8); float hm=heat.w*smoothstep(1.,.15,length(hd)/heat.z); vec2 hp=vUv*vec2(asp,1.)*5./heat.z;
        uv+=(vec2(hn(hp*vec2(1.6,.8)-vec2(0.,time*7.)),hn(hp*vec2(1.4,.9)+vec2(9.,-time*6.)))-.5)*hm*.0065; }
      vec2 c=uv-.5; float ca=chroma*dot(c,c)*.05+chroma*.0015;
      vec3 col=vec3(texture2D(tS,uv+c*ca).r,texture2D(tS,uv).g,texture2D(tS,uv-c*ca).b);
      if(aoK>.5){ float ao=texture2D(tA,uv).r; ao=ao*ao*(3.-2.*ao); float lm=max(col.r,max(col.g,col.b)); col*=mix(vec3(1.),mix(vec3(.34,.29,.36),vec3(1.),ao),1.-smoothstep(.85,1.7,lm)); }
      vec3 bl=texture2D(tB,uv).rgb;
      col=col+bl*.40;
      col+=texture2D(tR,uv).r*vec3(1.,.84,.58)*.42;
      col=mix(col,col*vec3(.50,.50,.56),dim);
      float l=dot(col,vec3(.2126,.7152,.0722));
      col=mix(vec3(l),col,1.10);
      col=mix(col,col*vec3(1.02,.99,.98)+vec3(.003,.002,.002),1.-smoothstep(0.,.35,l));
      // radial anime speed lines
      if(speed>.01){ vec2 q=(vUv-.5)*vec2(asp,1.); float an=atan(q.y,q.x)*26.; float id=floor(an); float t=floor(time*24.);
        float ln=step(.72,h1(id+t*3.7))*smoothstep(.5,.1,abs(fract(an)-.5)); col+=ln*smoothstep(.42,.95,length(q))*speed*.55; }
      col=curve(max(col,0.));
      col=mix(col,fcol,clamp(flash,0.,1.));
      // single-frame-style high contrast impact inversion
      if(invert>.01){ float g=smoothstep(.34,.5,dot(col,vec3(.33))); col=mix(col,mix(vec3(.96,.93,1.),vec3(.07,.02,.16),g),invert); }
      float v=dot(vUv-.5,vUv-.5); col*=1.-v*.36;
      col=srgb(col)+(h1(dot(gl_FragCoord.xy,vec2(.071,.137))+fract(time))-.5)/255.;
      gl_FragColor=vec4(col,1.); }`,
    {
      tS: { value: null }, tB: { value: null }, tR: { value: null }, tA: { value: null }, aoK: { value: 0 }, flash: { value: 0 }, fcol: { value: this.fx.flashColor },
      invert: { value: 0 }, chroma: { value: 0 }, dim: { value: 0 }, speed: { value: 0 }, time: { value: 0 }, asp: { value: 1 },
      ripple: { value: this.fx.ripple }, heat: { value: this.fx.heat },
    },
  );
  private v = new THREE.Vector3();

  constructor(private r: THREE.WebGLRenderer) {
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.comp);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  resize() {
    const s = this.r.getDrawingBufferSize(new THREE.Vector2());
    this.main?.dispose(); this.rays?.dispose(); this.aoA?.dispose(); this.aoB?.dispose(); this.mips.forEach((m) => m.dispose());
    const w = Math.max(2, s.x), h = Math.max(2, s.y);
    this.main = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType, samples: this.samples, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType),
    });
    const o = { type: THREE.HalfFloatType, depthBuffer: false };
    this.mips = [];
    for (let i = 1; i <= 6; i++) this.mips.push(new THREE.WebGLRenderTarget(Math.max(2, w >> i), Math.max(2, h >> i), o));
    this.aoA = new THREE.WebGLRenderTarget(Math.max(2, w >> 1), Math.max(2, h >> 1), o); this.aoB = this.aoA.clone();
    this.rays = new THREE.WebGLRenderTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), o);
  }

  private blit(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.r.setRenderTarget(to);
    this.r.render(this.scene, this.cam);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, time: number) {
    const r = this.r;
    r.autoClear = true;
    r.setRenderTarget(this.main);
    r.render(scene, camera);
    r.autoClear = false;
    let src = this.main;
    this.mips.forEach((m, i) => {
      this.down.uniforms.t.value = src.texture;
      this.down.uniforms.px.value.set(1 / src.width, 1 / src.height);
      this.down.uniforms.first.value = i === 0 ? 1 : 0;
      this.blit(this.down, m);
      src = m;
    });
    for (let i = this.mips.length - 1; i > 0; i--) {
      const a = this.mips[i];
      this.up.uniforms.t.value = a.texture;
      this.up.uniforms.px.value.set(1 / a.width, 1 / a.height);
      this.up.uniforms.k.value = 0.85;
      this.blit(this.up, this.mips[i - 1]);
    }
    // sun position on screen
    this.v.copy(SUN).multiplyScalar(500).add(camera.position).project(camera);
    const fwd = camera.getWorldDirection(new THREE.Vector3()).dot(SUN);
    const amt = this.raysOn ? THREE.MathUtils.smoothstep(fwd, 0.15, 0.7) : 0;
    const ru = this.ray.uniforms;
    ru.t.value = this.main.texture;
    ru.d.value = this.main.depthTexture;
    ru.sun.value.set(this.v.x * 0.5 + 0.5, this.v.y * 0.5 + 0.5);
    ru.amt.value = amt; ru.asp.value = camera.aspect;
    r.setRenderTarget(this.rays);
    if (amt > 0.01) this.blit(this.ray, this.rays);
    else { r.setClearColor(0, 1); r.clear(); }

    if (this.aoOn) {
      const a = this.ao.uniforms, th = Math.tan((camera.fov * Math.PI) / 360);
      a.d.value = this.main.depthTexture; a.px.value.set(1 / this.main.width, 1 / this.main.height); a.tanf.value.set(th * camera.aspect, th); a.nf.value.set(camera.near, camera.far);
      this.blit(this.ao, this.aoA);
      this.aoBlur.uniforms.t.value = this.aoA.texture; this.aoBlur.uniforms.px.value.set(1 / this.aoA.width, 1 / this.aoA.height);
      this.blit(this.aoBlur, this.aoB);
    }
    const c = this.comp.uniforms, f = this.fx;
    c.tA.value = this.aoB.texture; c.aoK.value = this.aoOn ? 1 : 0;
    c.tS.value = this.main.texture; c.tB.value = this.mips[0].texture; c.tR.value = this.rays.texture;
    c.flash.value = f.flash; c.invert.value = f.invert; c.chroma.value = f.chroma; c.dim.value = f.dim;
    c.speed.value = f.speed; c.time.value = time % 100; c.asp.value = camera.aspect;
    this.blit(this.comp, null);
  }
}
