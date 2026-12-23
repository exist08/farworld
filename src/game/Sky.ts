import * as THREE from 'three'
import { ATMOS } from '../core/shaders'
import { U } from '../core/uniforms'

export const SKY = {
  uTop: { value: new THREE.Color() },
  uCover: { value: 0.4 },
  uSoft: { value: 0.3 },
  uCloudL: { value: new THREE.Color() },
  uCloudD: { value: new THREE.Color() },
  uStars: { value: 0 },
  uMoon: { value: 0 },
  uDisc: { value: 1 },
  uDiscCol: { value: new THREE.Color() },
  uFlash: { value: 0 },
  uGroundCol: { value: new THREE.Color() },
  /** Mount Fuji: how much of it shows, which way it lies, and where its snow starts (0 base, 1 summit) */
  uFuji: { value: 0 },
  uFujiDir: { value: new THREE.Vector2(-0.18, -0.98).normalize() },
  uFujiCap: { value: 0.55 },
  /** South Korea: a wooded hill on the horizon with a broadcast tower on top */
  uTower: { value: 0 },
  uTowerDir: { value: new THREE.Vector2(0.42, -0.91).normalize() },
}

const FRAG = /* glsl */ `
varying vec3 vDir;
uniform sampler2D uNoise; uniform float uTime; uniform vec2 uCloudOff;
uniform vec3 uTop; uniform float uCover; uniform float uSoft; uniform vec3 uCloudL; uniform vec3 uCloudD;
uniform float uStars; uniform float uMoon; uniform float uDisc; uniform vec3 uDiscCol; uniform float uFlash; uniform vec3 uGroundCol;
uniform float uFuji; uniform vec2 uFujiDir; uniform float uFujiCap; uniform float uTower; uniform vec2 uTowerDir;
${ATMOS}
float h13(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
void main(){
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.);
  vec3 c = mix(atmosColor(d), uTop, 1. - exp(-up * 4.2));
  float s = dot(d, uSunDir);
#ifndef ENV
  if (uStars > .01 && d.y > 0.) {
    vec3 q = d * 190.; vec3 id = floor(q); vec3 f = fract(q) - .5;
    float h = h13(id);
    float st = smoothstep(.988, 1., h) * smoothstep(.34, .0, length(f));
    float tw = .7 + .3 * sin(uTime * (1.5 + h * 40. - 39.) * 3. + h * 400.);
    c += vec3(.8, .88, 1.) * st * tw * uStars * smoothstep(.02, .3, d.y) * 1.6;
    float milky = texture2D(uNoise, d.xz * .9 + .3).r * texture2D(uNoise, d.xy * 1.3).g;
    c += vec3(.035, .045, .08) * milky * uStars * smoothstep(.45, .0, abs(dot(d, normalize(vec3(.5, .35, .8))))) * up * 2.;
  }
  // sun or moon
  float rad = mix(.99965, .99955, uMoon);
  float disc = smoothstep(rad, rad + .00012, s);
  float crater = .72 + .5 * texture2D(uNoise, d.xy * 9.).g;
  c += uDiscCol * disc * uDisc * mix(9., 2.1 * crater, uMoon);
  c += uDiscCol * uDisc * (pow(max(s, 0.), 900.) * .9 + pow(max(s, 0.), 90.) * .10) * mix(1., .35, uMoon);
#endif
  if (uTower > .001 && d.y > -.05 && d.y < .17) {
    vec2 hz = normalize(d.xz + 1e-5);
    float da = atan(hz.x * uTowerDir.y - hz.y * uTowerDir.x, dot(hz, uTowerDir));
    float ad = abs(da);
    float hill = .07 * max(0., 1. - pow(ad / .26, 2.)) * (1. + .06 * sin(da * 41.)) + .004 * sin(da * 130.);
    float edge = max(fwidth(d.y), 1e-4) * 1.2;
    float mh = (1. - smoothstep(hill - edge, hill + edge, d.y)) * smoothstep(-.05, -.02, d.y) * step(ad, .26);
    // the tower: a slim shaft, a wider deck near the top, a mast above
    float top = .07;
    float shaft = step(ad, .0026 + .0014 * (1. - smoothstep(top, top + .045, d.y))) * step(d.y, top + .056);
    float deck = step(ad, .0068) * step(top + .038, d.y) * step(d.y, top + .05);
    float mast = step(ad, .0008) * step(d.y, top + .088);
    float mt = clamp(shaft + deck + mast, 0., 1.) * step(top - .01, d.y);
    vec3 hillC = vec3(.07, .1, .07) * (uFogCol * .9 + uFogSun * .6);
    hillC = mix(hillC, atmosColor(d), clamp(1. - exp(-uFogDen * 4000.), .74, .93));
    vec3 towerC = mix(vec3(.8, .8, .79) * (uFogCol + uFogSun * .8), atmosColor(d), clamp(1. - exp(-uFogDen * 4000.), .45, .9));
    towerC += vec3(1., .3, .2) * step(top + .08, d.y) * mast * uStars * 2.;
    // the deck lights up at night
    towerC += vec3(1., .85, .6) * deck * uStars * .8;
    c = mix(c, hillC, mh * uTower);
    c = mix(c, towerC, mt * uTower);
  }
  // Mount Fuji, far away on the horizon: a concave cone with a flat top, snow streaming down its gullies
  if (uFuji > .001 && d.y > -.05 && d.y < .16) {
    vec2 hz = normalize(d.xz + 1e-5);
    float da = atan(hz.x * uFujiDir.y - hz.y * uFujiDir.x, dot(hz, uFujiDir));
    float ad = abs(da);
    const float E = .19;
    const float W = 1.;
    float k = clamp(1. - ad / W, 0., 1.);
    float h = E * pow(k, 2.7) * (1. + .03 * sin(da * 23.));
    h = min(h, E * .955 + .0012 * sin(da * 310.));
    float edge = max(fwidth(d.y), 1e-4) * 1.2;
    float m = (1. - smoothstep(h - edge, h + edge, d.y)) * smoothstep(-.05, -.02, d.y);
    if (m > 0.) {
      float t = clamp(d.y / (E * .955), 0., 1.);
      float gully = texture2D(uNoise, vec2(da * 5.3 + .2, d.y * 2.1)).g;
      float rib = .5 + .5 * sin(da * 140. + gully * 6.);
      float cap = smoothstep(uFujiCap - .03, uFujiCap + .03, t + (gully - .5) * .28 + (rib - .5) * .12 * (1. - t));
      // flanks: the side facing the sun is bright, the other in shade
      float slope = sign(da) * (1. - t * .4);
      vec3 sideDir = normalize(vec3(hz.y, 0., -hz.x)) * slope;
      vec3 n = normalize(sideDir * .9 - vec3(hz.x, 0., hz.y) * .5 + vec3(0., .55, 0.));
      float lit = clamp(dot(n, uSunDir) * .8 + .35, .12, 1.2);
      vec3 alb = mix(vec3(.05, .065, .095) * (.8 + .4 * gully), vec3(.88, .91, .96), cap);
      vec3 col = alb * (uFogCol * .85 + uFogSun * 1.4 * lit + uDiscCol * .25 * lit * uDisc * (1. - uMoon));
      float haze = clamp(1. - exp(-uFogDen * 1900.), 0., .85);
      haze = mix(haze, 1., (1. - smoothstep(0., .35, t)) * .34);
      col = mix(col, atmosColor(d), haze);
      c = mix(c, col, m * uFuji);
    }
  }
  if (d.y > .004) {
    vec2 p = d.xz / (d.y + .11) * .17;
    vec2 w = uCloudOff * .00016;
    vec4 a = texture2D(uNoise, p * vec2(.42, .62) + w);
    vec2 wp = p + (a.gb - .5) * .10;
    float f = texture2D(uNoise, wp * vec2(.75, 1.25) + w * 1.6).r * .56 + texture2D(uNoise, wp * 2.3 + w * 2.2).g * .24 + texture2D(uNoise, wp * 6.1 + w * 3.).g * .1 + a.r * .22;
    vec2 ld = normalize(uSunDir.xz + 1e-4) * .045;
    float g = texture2D(uNoise, (wp + ld) * vec2(.75, 1.25) + w * 1.6).r * .56 + texture2D(uNoise, (wp + ld) * 2.3 + w * 2.2).g * .24 + a.r * .22 + .05;
    float lo = mix(.86, .12, uCover);
    float k = smoothstep(lo, lo + uSoft + .08, f);
    float lit = clamp(.52 + (f - g) * 2.6 - (k - .5) * .38, 0., 1.);
    vec3 cc = mix(uCloudD, uCloudL, lit) + uFogSun * pow(max(s, 0.), 12.) * .6 * (1. - k * .6);
    cc += vec3(.75, .8, 1.) * uFlash * (.35 + f);
    // clouds sink into the haze towards the horizon
    c = mix(c, mix(atmosColor(d), cc, smoothstep(.0, .30, d.y)), k * smoothstep(.0, .13, d.y) * .97);
  }
  c += vec3(.5, .55, .7) * uFlash * .25;
#ifdef ENV
  c = mix(uGroundCol, c, smoothstep(-.06, .03, d.y));
#endif
  gl_FragColor = vec4(c, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

const make = (env: boolean) =>
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: !env,
    defines: env ? { ENV: 1 } : {},
    uniforms: { ...SKY, ...U } as Record<string, THREE.IUniform>,
    vertexShader: env
      ? `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`
      : `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; }`,
    fragmentShader: FRAG,
  })

/** The sky dome, plus a small copy of it that is blurred into reflections for paintwork, water and wet tarmac. */
export class Sky {
  readonly mesh: THREE.Mesh
  private envScene = new THREE.Scene()
  private cubeRT = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType })
  private cube = new THREE.CubeCamera(0.1, 10, this.cubeRT)
  private pmrem: THREE.PMREMGenerator
  private envRT: THREE.WebGLRenderTarget | null = null
  private geo = new THREE.IcosahedronGeometry(1, 5)

  constructor(private renderer: THREE.WebGLRenderer) {
    this.mesh = new THREE.Mesh(this.geo, make(false))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 10
    this.mesh.name = 'sky'
    const e = new THREE.Mesh(this.geo, make(true))
    e.frustumCulled = false
    this.envScene.add(e, this.cube)
    this.pmrem = new THREE.PMREMGenerator(renderer)
  }

  captureEnvironment(): THREE.Texture {
    this.cube.update(this.renderer, this.envScene)
    this.envRT = this.pmrem.fromCubemap(this.cubeRT.texture, this.envRT as THREE.WebGLCubeRenderTarget | null)
    return this.envRT.texture
  }

  dispose() {
    this.geo.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.cubeRT.dispose()
    this.envRT?.dispose()
    this.pmrem.dispose()
  }
}
