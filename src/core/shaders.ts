import * as THREE from 'three'
import { U } from './uniforms'

/* ---- atmosphere: one function colours both the sky's horizon and everything that fades into it ---- */
export const ATMOS = /* glsl */ `
uniform vec3 uSunDir; uniform vec3 uFogCol; uniform vec3 uFogSun; uniform float uFogDen; uniform float uFogEnd; uniform float uFogLow;
vec3 atmosColor(vec3 d){
  float s = max(dot(d, uSunDir), 0.);
  return uFogCol + uFogSun * (pow(s, 5.) * .55 + pow(s, 28.) * .5);
}
float atmosAmount(vec3 v, float camY){
  float d = length(v);
  float k = uFogDen * d;
  // low-lying mist: thicker below the camera's horizon, thinner up on the hills
  float y = camY + v.y;
  k *= 1. + uFogLow * clamp(1.2 - y / 90., -.55, 1.2);
  return max(1. - exp(-k), smoothstep(.72, .985, d / uFogEnd));
}`

const C = THREE.ShaderChunk as Record<string, string>
let installed = false
/** Moves fog into linear light, before tone mapping, so distance and sky match exactly. */
export function installFog() {
  if (installed) return
  installed = true
  C.fog_pars_vertex = `#ifdef USE_FOG\n varying vec3 vFogV;\n#endif`
  C.fog_vertex = `#ifdef USE_FOG\n vFogV = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif`
  C.fog_pars_fragment = `#ifdef USE_FOG\n varying vec3 vFogV;\n ${ATMOS}\n#endif`
  C.fog_fragment = ''
  C.opaque_fragment += `\n#ifdef USE_FOG\n gl_FragColor.rgb = mix(gl_FragColor.rgb, atmosColor(normalize(vFogV)), atmosAmount(vFogV, cameraPosition.y));\n#endif`
}

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0]
type Edit = { vert?: [string, string][]; frag?: [string, string][]; vdecl?: string; fdecl?: string; uniforms?: Record<string, THREE.IUniform> }

const WORLD = /* glsl */ `
#ifdef USE_INSTANCING
  vWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;
#else
  vWP = (modelMatrix * vec4(transformed, 1.)).xyz;
#endif`

export const FRAG_COMMON = /* glsl */ `
varying vec3 vWP;
uniform float uTime; uniform float uWet; uniform float uSnow; uniform float uRain; uniform float uCloudShade; uniform vec2 uCloudOff; uniform sampler2D uNoise;
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float cloudShadow(){
  float c = texture2D(uNoise, (vWP.xz + uCloudOff) / 2600.).r * .7 + texture2D(uNoise, (vWP.xz + uCloudOff * 1.3) / 830.).r * .3;
  return 1. - uCloudShade * smoothstep(.46, .66, c);
}`

const VERT_COMMON = /* glsl */ `varying vec3 vWP; uniform float uTime; uniform float uWind; uniform float uSnow;`

/** Adds the shared atmosphere, cloud shadows and weather uniforms to a built-in material, plus any edits. */
export function patch<T extends THREE.Material>(mat: T, key: string, e: Edit = {}): T {
  mat.onBeforeCompile = (s: Shader) => {
    Object.assign(s.uniforms, U, e.uniforms)
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_COMMON}\n${e.vdecl ?? ''}`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_COMMON}\n${e.fdecl ?? ''}`)
    for (const [a, b] of e.vert ?? []) {
      if (!s.vertexShader.includes(a)) console.error(`[shader:${key}] vertex anchor missing: ${a}`)
      s.vertexShader = s.vertexShader.replace(a, b)
    }
    s.vertexShader = s.vertexShader.replace('#include <project_vertex>', `${WORLD}\n#include <project_vertex>`)
    for (const [a, b] of e.frag ?? []) {
      if (!s.fragmentShader.includes(a)) console.error(`[shader:${key}] fragment anchor missing: ${a}`)
      s.fragmentShader = s.fragmentShader.replace(a, b)
    }
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `reflectedLight.directDiffuse *= cloudShadow();\n#include <lights_fragment_end>`)
  }
  mat.customProgramCacheKey = () => key
  return mat
}

/** Snow settling on upward faces and rain darkening, for walls, rocks, posts and trunks. */
export const SNOW_TOP = /* glsl */ `
{
  vec3 nW = normalize((vec4(normal, 0.) * viewMatrix).xyz);
  float sn = uSnow * smoothstep(.35, .75, nW.y + texture2D(uNoise, vWP.xz / 3.1).g * .3 - .1);
  diffuseColor.rgb = mix(diffuseColor.rgb * (1. - .38 * uWet), vec3(.84, .88, .94), sn);
}`

/** Light wraps round and shines through leaves. */
export const WRAP_LAMBERT = (wrap: number, through: number) =>
  C.lights_lambert_pars_fragment.replace(
    'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
    `float ndl = dot( geometryNormal, directLight.direction );
     float dotNL = saturate( ( ndl + ${wrap.toFixed(2)} ) / ${(1 + wrap).toFixed(2)} );
     dotNL += ${through.toFixed(2)} * pow( saturate( dot( -geometryViewDir, directLight.direction ) ), 3. ) ;`,
  )
