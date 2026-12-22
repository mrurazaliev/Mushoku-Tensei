import * as THREE from 'three';
import { AERIAL, NOISE, U } from './shared';

/** Three soft-edged cel bands instead of a smooth Lambert falloff. */
function makeRamp() {
  const n = 128;
  const d = new Uint8Array(n * 4);
  const ss = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1);
    const v = 0.62 * ss(0.5, 0.535, x) + 0.38 * ss(0.68, 0.73, x);
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v * 255;
    d[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, 1);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
export const ramp = makeRamp();

export interface ToonHooks {
  key: string;
  uniforms?: Record<string, THREE.IUniform>;
  vPars?: string;
  /** may write objectNormal */
  vNormal?: string;
  /** may write transformed */
  vPos?: string;
  fPars?: string;
  /** may write diffuseColor */
  color?: string;
  /** may write normal */
  normal?: string;
  /** may write totalEmissiveRadiance */
  emissive?: string;
  rim?: number;
}

/** MeshToonMaterial + rim light + aerial perspective + per-material GLSL hooks. */
export function toon(params: THREE.MeshToonMaterialParameters, h: ToonHooks) {
  const m = new THREE.MeshToonMaterial({ gradientMap: ramp, ...params });
  m.customProgramCacheKey = () => 'toon:' + h.key;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, h.uniforms);
    const decl = `uniform float uTime; uniform vec3 uSun; uniform sampler2D uScorch; uniform sampler2D uMap; uniform vec2 uGrass; uniform vec3 uPlayer; uniform vec4 uPush[4];
varying vec3 vWp; varying vec3 vOn; varying vec3 vOp;`;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${decl}\n${NOISE}\n${h.vPars ?? ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\nvOn=objectNormal;\n${h.vNormal ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvOp=position;\n${h.vPos ?? ''}`)
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vec4 wp4=vec4(transformed,1.);
#ifdef USE_INSTANCING
wp4=instanceMatrix*wp4;
#endif
vWp=(modelMatrix*wp4).xyz;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${decl}\n${NOISE}\n${AERIAL}\n${h.fPars ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${h.color ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${h.normal ?? ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${h.emissive ?? ''}`)
      .replace(
        '#include <opaque_fragment>',
        `{
  vec3 V=normalize(vViewPosition); vec3 sv=(viewMatrix*vec4(uSun,0.)).xyz;
  float fr=1.-max(dot(normal,V),0.);
  float rim=smoothstep(.58,.74,fr)*smoothstep(-.35,.5,dot(normal,sv));
  outgoingLight+=rim*${(h.rim ?? 0.5).toFixed(2)}*vec3(1.,.93,.78)*(.35+diffuseColor.rgb);
  outgoingLight=aerial(outgoingLight,vWp);
}
#include <opaque_fragment>`,
      );
  };
  return m;
}
