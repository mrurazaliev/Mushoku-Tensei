import * as THREE from 'three';

/** Uniforms shared by every world material. Mutate `.value`, never replace the wrapper. */
export const SUN = new THREE.Vector3(-0.70, 0.62, 0.36).normalize();

export const SCORCH_RES = 256;
export const SCORCH_SPAN = 128; // metres covered by the scorch map
const scorchData = new Uint8Array(SCORCH_RES * SCORCH_RES * 4);
export const scorchTex = new THREE.DataTexture(scorchData, SCORCH_RES, SCORCH_RES);
scorchTex.magFilter = scorchTex.minFilter = THREE.LinearFilter;
scorchTex.needsUpdate = true;

export const U = {
  uTime: { value: 0 },
  uSun: { value: SUN },
  uScorch: { value: scorchTex },
  uPlayer: { value: new THREE.Vector3() },
  /** xyz = centre, w = age-faded strength. Bends grass around blasts. */
  uPush: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, -999, 0, 0)) },
};

/** sRGB hex -> linear GLSL vec3 literal */
export function glc(hex: string): string {
  const c = new THREE.Color(hex);
  return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`;
}

export const NOISE = /* glsl */ `
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h21(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float vn3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
  mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm2(vec2 p){return vn2(p)*.55+vn2(p*2.1+7.)*.28+vn2(p*4.3+3.)*.17;}
`;

/** Aerial perspective: distance tints toward the horizon, warmer near the sun. */
export const AERIAL = /* glsl */ `
vec3 aerial(vec3 col, vec3 wp){
  vec3 v=wp-cameraPosition; float d=length(v); vec3 dir=v/max(d,.001);
  float s=pow(max(dot(dir,uSun),0.),5.);
  vec3 f=mix(${glc('#b3c8d8')},${glc('#efe2c6')},s);
  float a=1.-exp(-max(d-14.,0.)*.0021);
  return mix(col,f,a*.94);
}
`;
