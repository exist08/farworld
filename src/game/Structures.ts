import * as THREE from 'three'
import { SNOW_TOP, patch } from '../core/shaders'
import { U } from '../core/uniforms'
import { PROP, PROPS, PROP_STRIDE } from './kinds'
import { RUN } from './plan'
import { DS } from './RoadPath'
import { GLOWS, SOLID, buildProps } from './StructureFactory'
import type { WorldWorker } from './WorldWorker'

/** how far away each kind is still drawn, metres */
const RANGE: number[] = new Array(PROPS).fill(600)
const CAP: number[] = new Array(PROPS).fill(320)
const set = (k: number, range: number, cap: number) => {
  RANGE[k] = range
  CAP[k] = cap
}
set(PROP.tower, 3400, 700)
set(PROP.flats, 2200, 600)
set(PROP.shop, 1500, 900)
set(PROP.pagoda, 2600, 40)
set(PROP.gate, 1400, 60)
set(PROP.shrine, 1400, 80)
set(PROP.machiya, 1300, 700)
set(PROP.house, 1300, 300)
set(PROP.farmhouse, 1300, 120)
set(PROP.kura, 1100, 160)
set(PROP.wall, 800, 160)
set(PROP.toriiL, 900, 360)
set(PROP.toriiS, 700, 80)
set(PROP.neonV, 900, 1300)
set(PROP.neonH, 700, 900)
set(PROP.screen, 2400, 120)
set(PROP.konbini, 900, 80)
set(PROP.street, 800, 140)
set(PROP.pole, 650, 420)
set(PROP.wire, 420, 420)
set(PROP.lamp, 650, 420)
set(PROP.kyotoLamp, 420, 320)
set(PROP.track, 650, 300)
set(PROP.toro, 380, 260)
set(PROP.chochin, 300, 260)
set(PROP.hanok, 1300, 500)
set(PROP.hall, 1600, 40)
set(PROP.dolwall, 800, 400)
set(PROP.pavilion, 1200, 60)
set(PROP.iljumun, 1100, 40)
set(PROP.stupa, 1600, 40)
set(PROP.tinHouse, 1300, 300)
set(PROP.vinyl, 1100, 200)
set(PROP.pots, 450, 120)
set(PROP.apt, 3400, 500)
set(PROP.aptNo, 2400, 500)
set(PROP.vending, 320, 160)
set(PROP.hokora, 300, 60)
set(PROP.sign, 320, 40)
set(PROP.signal, 420, 20)
set(PROP.guide, 600, 30)
set(PROP.deck, 500, 10)
const GLOW_CAP = 6000

interface Run {
  k: number
  data: Float32Array | null
}

interface Kind {
  mesh: THREE.InstancedMesh
  tint: THREE.InstancedBufferAttribute
  vari: THREE.InstancedBufferAttribute
  shadow: number
  radius: number
}

const SIGN_UV = /* glsl */ `
vec2 signUV(float v, vec2 uv){
  uv = clamp(uv, .004, .996);
  if (v < 31.5) return vec2((mod(v, 4.) + uv.x) * .25, (floor(v / 4.) + uv.y) * .0625);
  if (v < 99.5) { float c = v - 32.; return vec2((mod(c, 16.) + uv.x) / 16., .5 + (floor(c / 16.) + uv.y) * .25); }
  float c = v - 100.;
  return vec2(.75 + (mod(c, 4.) + uv.x) * .0625, .75 + (floor(c / 4.) + uv.y) * .0625);
}`

function material(signs: THREE.IUniform) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true })
  return patch(m, 'structure', {
    uniforms: { uSigns: signs, uNight: U.uNight },
    vdecl: `attribute vec2 aMat; attribute float aBend; attribute vec3 aTint; attribute float aVar; attribute vec2 aUv;
      varying vec2 vM; varying vec3 vLoc; varying vec3 vTintS; varying float vVar; varying vec3 vNo; varying vec2 vUv2; varying float vSeed;`,
    vert: [
      [
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        vec3 isc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        transformed.y += aBend * position.z * aVar;
        vLoc = position * isc; vNo = normal; vM = aMat; vTintS = aTint; vVar = aVar; vUv2 = aUv;
        vSeed = fract(sin(dot(floor(instanceMatrix[3].xz * 4.), vec2(12.9898, 78.233))) * 43758.5453);`,
      ],
    ],
    fdecl: /* glsl */ `uniform sampler2D uSigns; uniform float uNight;
      varying vec2 vM; varying vec3 vLoc; varying vec3 vTintS; varying float vVar; varying vec3 vNo; varying vec2 vUv2; varying float vSeed;
      vec3 gGlow;
      /* a hash without sin(), which loses precision on some GPUs and turns into per-pixel noise */
      float h12(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      /* 1 on a stripe, 0 between; fades to the average once the stripes get finer than a pixel */
      float stripes(float x, float period, float duty){
        float w = fwidth(x) / period;
        float f = fract(x / period);
        float s = smoothstep(duty - w, duty + w, f) * (1. - smoothstep(1. - w, 1., f));
        return mix(s, 1. - duty, smoothstep(.2, .55, w));
      }
      ${SIGN_UV}
      /* a grid of windows on a facade: returns 1 on glass; lit says whether the room behind has its lights on */
      float windows(vec2 f, vec2 cell, vec2 frame, out float lit, out vec2 id){
        vec2 q = f / cell; id = floor(q); vec2 g = fract(q);
        // rooms, not single windows, have their lights on
        lit = step(.66, h12(floor(id / vec2(2., 1.)) + floor(vSeed * 97. + .5)));
        return step(frame.x, g.x) * step(g.x, 1. - frame.x) * step(frame.y, g.y) * step(g.y, 1. - frame.y * .6);
      }`,
    frag: [
      [
        '#include <color_fragment>',
        /* glsl */ `
        {
          float id = vM.x;
          float seed = floor(vSeed * 997. + .5) / 997.;
          vec3 c = vColor.rgb;
          if (vM.y > .5) c *= vTintS;
          gGlow = vec3(0.);
          float night = uNight;
          float side = abs(vNo.y) < .5 ? 1. : 0.;
          float fu = abs(vNo.x) > .5 ? vLoc.z * sign(vNo.x) : -vLoc.x * sign(vNo.z + 1e-4);
          float fv = vLoc.y;
          vec4 nz = texture2D(uNoise, vWP.xz / 9.);
          if (id < .5) {
          } else if (id < 1.5) {
            // planks: each its own shade, with a fine grain
            float plank = floor(vUv2.x / .22);
            float g = texture2D(uNoise, vec2(plank * .137 + seed, vUv2.y * .08)).g;
            c *= (.78 + .4 * h12(vec2(plank, seed))) * (.85 + .3 * g) * (.8 + .2 * stripes(vUv2.x, .22, .06));
          } else if (id < 2.5) {
            // kawara: rows of rounded tiles running down the slope, courses across it
            float w = fwidth(vUv2.x) / .29;
            float ridge = mix(sin(fract(vUv2.x / .29) * 3.1416), .64, smoothstep(.2, .6, w));
            float course = stripes(vUv2.y, .33, .1);
            c *= .5 + .62 * ridge * (.8 + .2 * course) + .08 * nz.g;
          } else if (id < 3.5) {
            float n1 = texture2D(uNoise, vUv2 * vec2(.35, 3.) + seed).g;
            float n2 = texture2D(uNoise, vUv2 * vec2(1.1, 9.)).r;
            c *= .55 + .55 * n1 + .25 * n2;
          } else if (id < 4.5) {
            // city facade: shop front at street level, windows above
            if (side > .5) {
              float lit; vec2 wid;
              float bay = 1.7 + 1.3 * fract(seed * 7.1);
              float win = windows(vec2(fu, fv - 4.7), vec2(bay, 3.3), vec2(.14, .2), lit, wid) * step(4.7, fv);
              // far away the grid is finer than a pixel: use its average instead of sparkling
              float aa = smoothstep(.22, .55, max(fwidth(fu) / bay, fwidth(fv) / 3.3));
              win = mix(win, .46 * step(4.7, fv), aa);
              lit = mix(lit, .48, aa);
              vec3 glass = mix(vec3(.035, .045, .06), uFogCol * .3, .35 + .3 * h12(wid) * (1. - aa));
              c = mix(c * (.85 + .3 * nz.r), glass, win);
              vec3 room = mix(vec3(1., .8, .55), vec3(.8, .9, 1.), step(.6, h12(wid + 3.)));
              gGlow += win * lit * room * night * .5;
              if (vNo.z < -.5 && fv < 4.6) {
                float mull = stripes(fu, 2.4, .08) * step(.6, fv) * step(fv, 3.7);
                float shop = floor(fu / 5.);
                vec3 inside = mix(vec3(1., .86, .66), vec3(.82, .92, 1.), step(.5, h12(vec2(shop, seed))));
                float open = .35 + .65 * step(.2, h12(vec2(shop + 7., seed)));
                // shelves and shapes inside, so it is not a flat white pane
                float shelf = .7 + .3 * stripes(fv, .55, .5) * stripes(fu, .9, .5);
                c = mix(vec3(.08), vec3(.12, .12, .13), mull);
                gGlow += inside * mull * open * shelf * mix(.12, .3, night);
                c = mix(c, vec3(.2, .2, .21), step(3.7, fv));
              }
            } else c *= .5;
          } else if (id < 5.5) {
            float mull = step(.06, fract(vUv2.x / 1.85)) * step(.12, vUv2.y) * step(vUv2.y, 2.55);
            c = vec3(.1);
            gGlow += vec3(.92, .96, 1.) * mull * mix(.35, .9, night) * (.75 + .25 * stripes(vUv2.y, .6, .5));
          } else if (id < 6.5) {
            vec4 t = texture2D(uSigns, signUV(vVar, vUv2));
            c = t.rgb * .9;
            gGlow += t.rgb * mix(.22, .78, night) * (vVar > 99.5 ? .12 : 1.);
          } else if (id < 7.5) {
            gGlow += c * mix(.12, 1.15, night);
          } else if (id < 8.5) {
            // koshi lattice: fine wooden slats with the warm house behind them
            float sl = stripes(fu, .055, .42);
            float rail = 1. - stripes(fv, .9, .92) ;
            float slat = max(sl, 1. - rail);
            c *= mix(.3, 1.05, slat);
            gGlow += (1. - slat) * night * vec3(1., .62, .3) * .34 * step(.35, seed);
          } else if (id < 9.5) {
            c *= .86 + .2 * nz.g + .08 * nz.r;
          } else if (id < 10.5) {
            // a video screen: slow colourful panels
            vec2 q = vUv2;
            float t = uTime * .18 + vVar * 1.7;
            float seg = floor(fract(t * .25) * 3.);
            vec3 a = .5 + .5 * cos(6.2832 * (vec3(0., .33, .67) + q.x * .35 + t + seg * .21));
            vec3 b = .5 + .5 * cos(6.2832 * (vec3(.6, .1, .3) + q.y * .5 - t * .7));
            vec3 sc = mix(a, b, step(.5, fract(q.x * 2. + seg * .5)) * .6);
            float px = step(.12, fract(q.x * 160.)) * step(.12, fract(q.y * 100.));
            c = sc * .15;
            gGlow += sc * px * mix(.35, .8, night);
          } else if (id < 11.5) {
            // a vending machine front: three shelves of cans and a lit panel
            vec2 q = vUv2;
            float shelf = floor(q.y * 5.);
            float col2 = floor(q.x * 7.);
            vec3 can = .5 + .5 * cos(6.2832 * (vec3(0., .33, .67) + h12(vec2(col2, shelf) + vVar)));
            float isCan = step(.12, fract(q.x * 7.)) * step(fract(q.x * 7.), .88) * step(.2, fract(q.y * 5.)) * step(fract(q.y * 5.), .8) * step(1.5, shelf);
            vec3 panel = mix(vec3(.92, .95, 1.), can, isCan);
            panel = mix(panel, vec3(.08), step(q.y, .3));
            c = panel * .6;
            gGlow += panel * step(.3, q.y) * mix(.25, .7, night);
          } else if (id < 12.5) {
            // shoji: paper in a timber grid, glowing when the room is lit
            float gx = stripes(fu, .45, .08);
            float gy = stripes(fv, .38, .08);
            float paper = gx * gy;
            c = mix(vec3(.12, .08, .05), c, paper);
            gGlow += paper * night * vec3(1., .7, .38) * .45 * step(.38, seed);
          } else if (id < 13.5) {
            // side street: tarmac with a zebra crossing at its mouth and a centre line
            float along = -vLoc.z;
            c = vec3(.085, .083, .08) * (.75 + .5 * nz.r);
            float zebra = step(.5, fract(vLoc.x / .9)) * step(1., along) * step(along, 4.);
            float line = step(abs(vLoc.x), .07) * step(6., along) * step(.5, fract(along / 6.));
            c = mix(c, vec3(.62, .62, .6), max(zebra, line) * (.75 + .25 * nz.g));
          } else if (id < 14.5) {
            // glass tower: mullions, floor bands and office lights
            if (side > .5) {
              float lit; vec2 wid;
              float win = windows(vec2(fu, fv), vec2(1.5, 3.8), vec2(.06, .12), lit, wid);
              float aa = smoothstep(.22, .55, max(fwidth(fu) / 1.5, fwidth(fv) / 3.8));
              win = mix(win, .78, aa);
              vec3 glass = mix(vec3(.04, .06, .085), uFogCol * .45, .3 + .25 * seed) * (.85 + .3 * h12(wid * .3) * (1. - aa));
              c = mix(c * .55, glass, win);
              float office = mix(step(.35, h12(floor(wid / vec2(6., 1.)) + seed * 7.)), .62, aa);
              gGlow += win * office * vec3(.85, .92, 1.) * night * .38;
            } else c *= .45;
          } else if (id < 15.5) {
            // apartment block: balconies in bands, doors behind them
            if (side > .5) {
              float floorH = 2.95;
              float band = step(fract(fv / floorH), .3);
              float lit; vec2 wid;
              float door = windows(vec2(fu, fv), vec2(3.6, floorH), vec2(.12, .3), lit, wid);
              float aa = smoothstep(.22, .55, max(fwidth(fu) / 3.6, fwidth(fv) / floorH));
              door = mix(door, .45, aa);
              band = mix(band, .3, aa);
              lit = mix(lit, .48, aa);
              c = mix(c * .9, vec3(.05, .06, .07), door * (1. - band));
              c = mix(c, c * 1.25, band);
              gGlow += door * (1. - band) * lit * night * vec3(1., .82, .6) * .45;
            } else c *= .55;
          } else if (id < 16.5) {
            c *= .85 + .3 * nz.g;
          } else {
            c *= .7 + .45 * nz.g + .15 * nz.r;
          }
          diffuseColor.rgb = c;
        }`,
      ],
      ['#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${SNOW_TOP}`],
      ['#include <emissivemap_fragment>', 'totalEmissiveRadiance += gGlow;'],
    ],
  })
}

function glowMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uNight: U.uNight, uWet: U.uWet, uFogDen: U.uFogDen, uFogCol: U.uFogCol },
    vertexShader: /* glsl */ `
      attribute vec4 iPos; attribute vec4 iCol; attribute float iGround;
      uniform float uNight; uniform float uWet; uniform float uFogDen;
      varying vec2 vQ; varying vec3 vC; varying float vA;
      void main(){
        vec3 wp = iPos.xyz + modelMatrix[3].xyz;
        vec3 toC = cameraPosition - wp;
        float d = length(toC);
        vec3 p;
        vQ = position.xy;
        vC = iCol.rgb;
        if (iCol.w < .5) {
          vec3 f = toC / max(d, .001);
          vec3 r = normalize(cross(vec3(0., 1., 0.), f));
          vec3 u = cross(f, r);
          float s = iPos.w * (1. + d * .0035);
          p = wp + (r * position.x + u * position.y) * s + f * min(1.2, d * .1);
          vA = smoothstep(1.5, 5., d) * smoothstep(1600., 250., d) * .3;
        } else {
          // the light's reflection in wet ground, where a mirror below the ground would show it
          float gy = iGround;
          vec3 c = cameraPosition;
          vec3 m = vec3(wp.x, 2. * gy - wp.y, wp.z);
          float t = (c.y - gy) / max(c.y - m.y, .01);
          vec3 R = c + (m - c) * t;
          vec2 dir = normalize(R.xz - c.xz + 1e-4);
          vec2 sd = vec2(-dir.y, dir.x);
          float len = iPos.w * 1.6 + distance(R.xz, c.xz) * .28;
          float wid = iPos.w * .3;
          p = vec3(R.x, gy + .06, R.z) + vec3(sd.x, 0., sd.y) * position.x * wid + vec3(dir.x, 0., dir.y) * position.y * len;
          vA = uWet * .38 * smoothstep(90., 25., d) * step(.5, uWet);
        }
        vA *= uNight * uNight * exp(-uFogDen * d * 1.1);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vQ; varying vec3 vC; varying float vA;
      void main(){
        float r = length(vQ);
        float a = exp(-r * r * 9.) * .9 + exp(-r * r * 2.5) * .25;
        gl_FragColor = vec4(vC * a * vA, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}

/**
 * Buildings, gates, lamps and signs outside Farworld. The worker places them run by run along the road; this
 * draws each model as one instanced mesh, plus a cloud of soft glows that only show at night.
 */
export class Structures {
  readonly group = new THREE.Group()
  private kinds: Kind[] = []
  private runs = new Map<number, Run>()
  private material: THREE.MeshLambertMaterial
  private signUniform: THREE.IUniform
  private glow: THREE.Mesh
  private gPos: THREE.InstancedBufferAttribute
  private gCol: THREE.InstancedBufferAttribute
  private gGround: THREE.InstancedBufferAttribute
  private anchor = new THREE.Vector3(1e9, 0, 0)
  private at = new THREE.Vector3(1e9, 0, 0)
  private dir = new THREE.Vector3()
  private dirty = true
  private frustum = new THREE.Frustum()
  private m4 = new THREE.Matrix4()
  private sphere = new THREE.Sphere()
  private runAt = -1
  enabled = false
  ahead = 3000
  behind = 360
  shadowRange = 70
  castShadows = true

  constructor(private worker: WorldWorker, signs: THREE.Texture) {
    this.group.name = 'structures'
    this.signUniform = { value: signs }
    this.material = material(this.signUniform)
    const geos = buildProps()
    for (let k = 0; k < PROPS; k++) {
      const g = geos[k]
      const mesh = new THREE.InstancedMesh(g, this.material, CAP[k])
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      const tint = new THREE.InstancedBufferAttribute(new Float32Array(CAP[k] * 3), 3)
      const vari = new THREE.InstancedBufferAttribute(new Float32Array(CAP[k]), 1)
      tint.setUsage(THREE.DynamicDrawUsage)
      vari.setUsage(THREE.DynamicDrawUsage)
      g.setAttribute('aTint', tint)
      g.setAttribute('aVar', vari)
      mesh.count = 0
      mesh.frustumCulled = false
      mesh.castShadow = k !== PROP.street && k !== PROP.deck && k !== PROP.wire
      mesh.receiveShadow = true
      const kind: Kind = { mesh, tint, vari, shadow: 0, radius: g.boundingSphere!.radius + g.boundingSphere!.center.length() }
      let full = 0
      mesh.onBeforeShadow = () => {
        full = mesh.count
        mesh.count = this.castShadows ? kind.shadow : 0
      }
      mesh.onAfterShadow = () => {
        mesh.count = full
      }
      mesh.name = `prop-${k}`
      this.kinds.push(kind)
      this.group.add(mesh)
    }
    const q = new THREE.InstancedBufferGeometry()
    q.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    q.setIndex([0, 1, 2, 0, 2, 3])
    this.gPos = new THREE.InstancedBufferAttribute(new Float32Array(GLOW_CAP * 4), 4)
    this.gCol = new THREE.InstancedBufferAttribute(new Float32Array(GLOW_CAP * 4), 4)
    this.gGround = new THREE.InstancedBufferAttribute(new Float32Array(GLOW_CAP), 1)
    for (const a of [this.gPos, this.gCol, this.gGround]) a.setUsage(THREE.DynamicDrawUsage)
    q.setAttribute('iPos', this.gPos)
    q.setAttribute('iCol', this.gCol)
    q.setAttribute('iGround', this.gGround)
    q.instanceCount = 0
    this.glow = new THREE.Mesh(q, glowMaterial())
    this.glow.frustumCulled = false
    this.glow.renderOrder = 20
    this.glow.name = 'glows'
    this.group.add(this.glow)
  }

  /** A new world from a new worker. */
  rebind(worker: WorldWorker) {
    this.reset()
    this.worker = worker
  }

  /** Japan and South Korea share every model; only the writing on the signs changes */
  setSigns(t: THREE.Texture) {
    this.signUniform.value = t
  }

  /** Forget everything: the country or season changed. */
  reset() {
    for (const key of this.runs.keys()) this.worker.cancel(`props${key}`)
    this.runs.clear()
    this.runAt = -1
    this.dirty = true
    for (const k of this.kinds) {
      k.mesh.count = 0
      k.mesh.visible = false
    }
    ;(this.glow.geometry as THREE.InstancedBufferGeometry).instanceCount = 0
  }

  private stream(roadIndex: number) {
    const here = Math.floor(roadIndex / RUN)
    if (here === this.runAt) return
    this.runAt = here
    const a = Math.max(0, here - Math.ceil(this.behind / (RUN * DS)))
    const b = here + Math.ceil(this.ahead / (RUN * DS))
    for (let k = a; k <= b; k++) {
      if (this.runs.has(k)) continue
      const run: Run = { k, data: null }
      this.runs.set(k, run)
      this.worker.request<Float32Array>(`props${k}`, { type: 'props', x: k, z: 0 }, Math.abs(k - here) * 40 + 30, (d) => {
        if (this.runs.get(k) !== run) return
        run.data = d
        this.dirty = true
      })
    }
    for (const [k, r] of this.runs)
      if (k < a - 1 || k > b + 1) {
        this.runs.delete(k)
        this.worker.cancel(`props${r.k}`)
        this.dirty = true
      }
  }

  update(camera: THREE.PerspectiveCamera, roadIndex: number) {
    if (!this.enabled) return
    this.stream(roadIndex)
    const cam = camera.position
    if (Math.hypot(cam.x - this.anchor.x, cam.z - this.anchor.z) > 2048) {
      this.anchor.set(Math.round(cam.x), 0, Math.round(cam.z))
      for (const k of this.kinds) k.mesh.position.copy(this.anchor)
      this.glow.position.copy(this.anchor)
      this.dirty = true
    }
    const e = camera.matrixWorld.elements
    const turned = this.dir.x * -e[8] + this.dir.y * -e[9] + this.dir.z * -e[10] < 0.996
    if (this.dirty || turned || this.at.distanceToSquared(cam) > 16) {
      this.dirty = false
      this.at.copy(cam)
      this.dir.set(-e[8], -e[9], -e[10])
      this.fill(camera)
    }
  }

  private fill(camera: THREE.PerspectiveCamera) {
    const cam = camera.position
    this.m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.m4)
    const lists: number[][][] = this.kinds.map(() => [[], []])
    const ax = this.anchor.x
    const az = this.anchor.z
    const GP = this.gPos.array as Float32Array
    const GC = this.gCol.array as Float32Array
    const GG = this.gGround.array as Float32Array
    let ng = 0
    for (const run of this.runs.values()) {
      const d = run.data
      if (!d) continue
      for (let i = 0; i < d.length; i += PROP_STRIDE) {
        const k = d[i]
        const x = d[i + 1]
        const y = d[i + 2]
        const z = d[i + 3]
        const dist = Math.hypot(x - cam.x, z - cam.z)
        if (dist > RANGE[k]) continue
        const s = Math.max(d[i + 5], d[i + 6], d[i + 7])
        const rad = this.kinds[k].radius * s
        const shadow = this.castShadows && dist < this.shadowRange + rad
        if (!shadow) {
          this.sphere.center.set(x, y + rad * 0.5, z)
          this.sphere.radius = rad
          if (!this.frustum.intersectsSphere(this.sphere)) continue
        }
        lists[k][shadow ? 0 : 1].push(i, run.k)
        // night lights
        const gl = GLOWS[k]
        if (gl && dist < 1400 && ng < GLOW_CAP - 8) {
          const c = Math.cos(d[i + 4])
          const q = Math.sin(d[i + 4])
          for (const g of gl) {
            const lx = g[0] * d[i + 5]
            const ly = g[1] * d[i + 6]
            const lz = g[2] * d[i + 7]
            const wx = x + c * lx + q * lz
            const wz = z - q * lx + c * lz
            const wy = y + ly
            const tinted = g[4] < 0
            const r = tinted ? d[i + 8] : g[4]
            const gg = tinted ? d[i + 9] : g[5]
            const b = tinted ? d[i + 10] : g[6]
            for (let mode = 0; mode < (dist < 95 ? 2 : 1); mode++) {
              const o = ng * 4
              GP[o] = wx - ax
              GP[o + 1] = wy
              GP[o + 2] = wz - az
              GP[o + 3] = g[3] * (k === PROP.neonV || k === PROP.neonH ? 1 : Math.max(d[i + 5], 1))
              GC[o] = r
              GC[o + 1] = gg
              GC[o + 2] = b
              GC[o + 3] = mode
              GG[ng] = y + (k === PROP.shop || k === PROP.konbini ? 0.5 : 0.05)
              ng++
            }
          }
        }
      }
    }
    const runData = new Map<number, Float32Array>()
    for (const r of this.runs.values()) if (r.data) runData.set(r.k, r.data)
    for (let k = 0; k < PROPS; k++) {
      const kind = this.kinds[k]
      const M = kind.mesh.instanceMatrix.array as Float32Array
      const T = kind.tint.array as Float32Array
      const V = kind.vari.array as Float32Array
      let n = 0
      for (let pass = 0; pass < 2; pass++) {
        const L = lists[k][pass]
        for (let j = 0; j < L.length && n < CAP[k]; j += 2, n++) {
          const d = runData.get(L[j + 1])!
          const i = L[j]
          const c = Math.cos(d[i + 4])
          const q = Math.sin(d[i + 4])
          const sx = d[i + 5]
          const sy = d[i + 6]
          const sz = d[i + 7]
          const o = n * 16
          M[o] = c * sx
          M[o + 1] = 0
          M[o + 2] = -q * sx
          M[o + 3] = 0
          M[o + 4] = 0
          M[o + 5] = sy
          M[o + 6] = 0
          M[o + 7] = 0
          M[o + 8] = q * sz
          M[o + 9] = 0
          M[o + 10] = c * sz
          M[o + 11] = 0
          M[o + 12] = d[i + 1] - ax
          M[o + 13] = d[i + 2]
          M[o + 14] = d[i + 3] - az
          M[o + 15] = 1
          T[n * 3] = d[i + 8]
          T[n * 3 + 1] = d[i + 9]
          T[n * 3 + 2] = d[i + 10]
          V[n] = d[i + 11]
        }
        if (pass === 0) kind.shadow = n
      }
      kind.mesh.count = n
      kind.mesh.visible = n > 0
      for (const [a, w] of [[kind.mesh.instanceMatrix, 16], [kind.tint, 3], [kind.vari, 1]] as const) {
        a.clearUpdateRanges()
        a.addUpdateRange(0, n * w)
        a.needsUpdate = true
      }
    }
    ;(this.glow.geometry as THREE.InstancedBufferGeometry).instanceCount = ng
    for (const [a, w] of [[this.gPos, 4], [this.gCol, 4], [this.gGround, 1]] as const) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, ng * w)
      a.needsUpdate = true
    }
  }

  /** Posts, gates and walls near a point, for collisions. */
  obstacles(x: number, z: number, r: number, hit: (x: number, z: number, radius: number) => void) {
    if (!this.enabled) return
    for (const run of this.runs.values()) {
      const d = run.data
      if (!d) continue
      for (let i = 0; i < d.length; i += PROP_STRIDE) {
        const solid = SOLID[d[i]]
        if (!solid) continue
        const px = d[i + 1]
        const pz = d[i + 3]
        if (Math.abs(px - x) > 40 || Math.abs(pz - z) > 40) continue
        const c = Math.cos(d[i + 4])
        const q = Math.sin(d[i + 4])
        for (const s of solid) {
          const lx = s[0] * d[i + 5]
          const lz = s[1] * d[i + 7]
          const ox = px + c * lx + q * lz
          const oz = pz - q * lx + c * lz
          const rr = s[2] * Math.max(d[i + 5], d[i + 7])
          if (Math.hypot(ox - x, oz - z) < r + rr) hit(ox, oz, rr)
        }
      }
    }
  }

  get readiness() {
    if (!this.enabled) return 1
    let have = 0
    let all = 0
    for (const r of this.runs.values()) {
      all++
      if (r.data) have++
    }
    return all ? have / all : 1
  }

  get stats() {
    return {
      instances: this.kinds.reduce((s, k) => s + k.mesh.count, 0),
      glows: (this.glow.geometry as THREE.InstancedBufferGeometry).instanceCount,
      runs: this.runs.size,
      drawn: this.kinds.filter((k) => k.mesh.count > 0).length,
    }
  }

  dispose() {
    for (const k of this.kinds) {
      k.mesh.geometry.dispose()
      k.mesh.dispose()
    }
    this.material.dispose()
    this.glow.geometry.dispose()
    ;(this.glow.material as THREE.Material).dispose()
  }
}
