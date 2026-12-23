import * as THREE from 'three'
import { SNOW_TOP, WRAP_LAMBERT, patch } from '../core/shaders'
import type { GameTextures } from '../core/textures'
import { U } from '../core/uniforms'
import { ALL_KINDS, BLOSSOM_MAP, IS_TREE, KIND, TREE_SLOT, TREE_SLOTS } from './kinds'
import { CLUMP_CELL, CLUMP_STRIDE, VEG_CELL, VEG_STRIDE } from './landscape'
import { growAll } from './TreeFactory'
import type { WorldWorker } from './WorldWorker'

const KINDS = ALL_KINDS
const FADE = 16
const NEAR_CAP = [520, 520, 420, 620, 320, 220, 900, 1500, 900, 700, 500, 760, 760, 260, 1150, 300, 900, 520, 200, 760, 520, 1800, 1700]
const FAR_CAP = 52000
/** Average bark colour for the billboards by atlas slot, linear */
const BARK = [
  [0.1, 0.08, 0.055], [0.1, 0.08, 0.055], [0.55, 0.54, 0.5], [0.09, 0.065, 0.045], [0.16, 0.09, 0.055],
  [0.05, 0.04, 0.035], [0.05, 0.04, 0.035], [0.05, 0.04, 0.035], [0.25, 0.32, 0.12], [0.1, 0.07, 0.055],
  [0.12, 0.06, 0.035], [0.08, 0.06, 0.045], [0.09, 0.07, 0.05], [0.05, 0.04, 0.035], [0.08, 0.06, 0.045],
]
/** Rows of 256 px in the billboard atlas: Farworld's trees and groves fill four, the rest follow */
const ATLAS_ROWS = 4 + Math.ceil(((TREE_SLOTS - 5) * 4) / 8)
const ATLAS_H = ATLAS_ROWS * 256
/** atlas cell of a tree slot's view; Farworld's 20 cells keep their places, the groves sit in cells 20..31 */
const cellOf = (slot: number, view: number) => slot * 4 + view + (slot >= 5 ? 12 : 0)

interface Cell {
  x: number
  z: number
  data: Float32Array | null
}

interface Near {
  mesh: THREE.InstancedMesh
  tint: THREE.InstancedBufferAttribute
  shadow: number
}

const INSTANCE = /* glsl */ `
#ifdef USE_INSTANCING
  vec3 iOrg = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.)).xyz;
#else
  vec3 iOrg = modelMatrix[3].xyz;
#endif`

/** All plants and rocks: full models close by, billboards further out, billboards of whole groves beyond that. */
export class Vegetation {
  readonly group = new THREE.Group()
  private near: Near[] = []
  private cells = new Map<string, Cell>()
  private clumps = new Map<string, Cell>()
  private far!: THREE.Mesh
  private farPos!: THREE.InstancedBufferAttribute
  private farTint!: THREE.InstancedBufferAttribute
  private atlas!: THREE.WebGLRenderTarget
  private anchor = new THREE.Vector3(1e9, 0, 0)
  private farAt = new THREE.Vector3(1e9, 0, 0)
  private nearAt = new THREE.Vector3(1e9, 0, 0)
  private nearDir = new THREE.Vector3()
  private cellAt = ''
  private clumpAt = ''
  private farDirty = true
  private nearDirty = true
  private farTimer = 0
  private frustum = new THREE.Frustum()
  private tmpM = new THREE.Matrix4()
  private sphere = new THREE.Sphere()
  private geos: THREE.BufferGeometry[]
  private mats: THREE.Material[]
  private smallFade = { value: 170 }
  range = 1000
  shadowRange = 75
  castShadows = true

  constructor(private worker: WorldWorker, renderer: THREE.WebGLRenderer, t: GameTextures) {
    this.group.name = 'vegetation'
    this.geos = growAll()
    const fadeOut = (u: string) => `vFade = 1. - smoothstep(${u} - ${(FADE / 2).toFixed(1)}, ${u}, distance(iOrg.xz, cameraPosition.xz));`
    const discard = '#include <clipping_planes_fragment>\n if (vFade < .999 && ign(gl_FragCoord.xy) >= vFade) discard;'
    const bark = (key: string, fade: string, uni: Record<string, THREE.IUniform>) =>
      patch(new THREE.MeshLambertMaterial({ map: t.bark, vertexColors: true }), key, {
        uniforms: uni,
        vdecl: `varying float vFade; uniform float ${fade};`,
        vert: [['#include <begin_vertex>', `#include <begin_vertex>\n${INSTANCE}\n${fadeOut(fade)}`]],
        fdecl: 'varying float vFade;',
        frag: [['#include <clipping_planes_fragment>', discard], ['#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${SNOW_TOP}`]],
      })
    const leaf = (key: string, fade: string, uni: Record<string, THREE.IUniform>, map = t.foliage) => {
      const m = new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide })
      m.alphaToCoverage = true
      return patch(m, key, {
        uniforms: uni,
        vdecl: `attribute vec3 aTint; varying vec3 vTint; varying float vFade; varying float vUp; uniform float ${fade};`,
        vert: [
          [
            '#include <begin_vertex>',
            `#include <begin_vertex>\n${INSTANCE}\n${fadeOut(fade)}
             vTint = aTint; vUp = normal.y;
             float ph = iOrg.x * .13 + iOrg.z * .17;
             float sw = position.y * .0045 * uWind;
             transformed.x += sin(uTime * 1.1 + ph) * sw * position.y * .35 + sin(uTime * 2.7 + position.x * 1.7 + position.y + ph) * .035 * uWind;
             transformed.z += cos(uTime * .9 + ph) * sw * position.y * .3 + cos(uTime * 3.1 + position.z * 1.9 + ph) * .03 * uWind;`,
          ],
        ],
        fdecl: `varying vec3 vTint; varying float vFade; varying float vUp;${map === t.foliage ? '' : ' uniform float uNight;'}`,
        frag: [
          ['#include <clipping_planes_fragment>', discard],
          [
            '#include <map_fragment>',
            /* glsl */ `
            {
              vec4 t = texture2D(map, vMapUv);
              // mip-mapping thins leaves out with distance; push coverage back up
              vec2 tx = vMapUv * vec2(2048., 1024.);
              float mip = max(0., .5 * log2(max(dot(dFdx(tx), dFdx(tx)), dot(dFdy(tx), dFdy(tx)))));
              float a = t.a * (1. + mip * .22);
              float l = t.r;
              vec3 c = vTint * (.10 + 1.75 * l * l + .42 * l);
              float sn = uSnow * smoothstep(.1, .65, vUp + (l - .5) * .8);
              c = mix(c * (1. - .22 * uWet), vec3(.80, .85, .92) * (.55 + .5 * l), sn * .93);
              diffuseColor = vec4(c, a);
            }`,
          ],
          ['#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'],
          ['#include <lights_lambert_pars_fragment>', WRAP_LAMBERT(0.3, 0.4)],
          // blossom petals are thin and pale: light comes through them, so a canopy seen from below glows instead of going grey
          ...(map === t.foliage
            ? []
            : ([
                // by moonlight pink turns violet; let the blossom go pale instead, the way it looks at night
                [
                  '#include <emissivemap_fragment>',
                  `{ float bloomN = smoothstep(.3, .55, min(vTint.g, vTint.b)) * uNight;
                     diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.3, .45, .25))) * vec3(1., .96, .92), bloomN * .7); }
                   #include <emissivemap_fragment>`,
                ],
                [
                  '#include <opaque_fragment>',
                  `{ float bloom = smoothstep(.3, .55, min(vTint.g, vTint.b));
                     outgoingLight += bloom * (1. - .75 * uNight) * (reflectedLight.indirectDiffuse * 1.1 + diffuseColor.rgb * uFogSun * .1); }
                   #include <opaque_fragment>`,
                ],
              ] as [string, string][])),
        ],
      })
    }
    const small = { uSmall: this.smallFade }
    const solid = patch(new THREE.MeshLambertMaterial({ vertexColors: true }), 'solid', {
      uniforms: { ...small, uGround: U.uGround },
      vdecl: 'attribute vec3 aTint; varying vec3 vTint; varying vec3 vOb; varying float vFade; uniform float uSmall;',
      vert: [['#include <begin_vertex>', `#include <begin_vertex>\n${INSTANCE}\n${fadeOut('uSmall')}\n vTint = aTint; vOb = position;`]],
      fdecl: 'uniform sampler2D uGround; varying vec3 vTint; varying vec3 vOb; varying float vFade;',
      frag: [
        ['#include <clipping_planes_fragment>', discard],
        ['#include <map_fragment>', 'diffuseColor.rgb *= vTint * (.35 + 1.3 * mix(texture2D(uGround, vOb.xy * .31).g, texture2D(uGround, vOb.zy * .31 + .4).g, .5));'],
        ['#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${SNOW_TOP}`],
      ],
    })
    const treeBark = bark('bark', 'uTreeNear', { uTreeNear: U.uTreeNear })
    const treeLeaf = leaf('leaf', 'uTreeNear', { uTreeNear: U.uTreeNear })
    const smallLeaf = leaf('leaf-small', 'uSmall', small)
    const treeLeafJ = leaf('leaf-j', 'uTreeNear', { uTreeNear: U.uTreeNear }, t.blossom)
    const smallLeafJ = leaf('leaf-small-j', 'uSmall', small, t.blossom)
    this.mats = [treeBark, treeLeaf, smallLeaf, solid, treeLeafJ, smallLeafJ]
    for (let k = 0; k < KINDS; k++) {
      const set = IS_TREE[k] ? [treeBark, BLOSSOM_MAP[k] ? treeLeafJ : treeLeaf, solid] : [treeBark, BLOSSOM_MAP[k] ? smallLeafJ : smallLeaf, solid]
      const mesh = new THREE.InstancedMesh(this.geos[k], set, NEAR_CAP[k])
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      const tint = new THREE.InstancedBufferAttribute(new Float32Array(NEAR_CAP[k] * 3), 3)
      tint.setUsage(THREE.DynamicDrawUsage)
      this.geos[k].setAttribute('aTint', tint)
      mesh.count = 0
      mesh.frustumCulled = false
      mesh.receiveShadow = true
      mesh.castShadow = k !== KIND.fern && k !== KIND.dry && k !== KIND.sasa
      const n: Near = { mesh, tint, shadow: 0 }
      let full = 0
      // shadow casters are packed first, so the shadow pass only draws those
      mesh.onBeforeShadow = () => {
        full = mesh.count
        mesh.count = this.castShadows ? n.shadow : 0
      }
      mesh.onAfterShadow = () => {
        mesh.count = full
      }
      this.near.push(n)
      this.group.add(mesh)
    }
    this.bakeAtlas(renderer, t)
    this.buildFar()
  }

  /** Photographs every tree from four sides into one texture, for the distant billboards. */
  private bakeAtlas(renderer: THREE.WebGLRenderer, t: GameTextures) {
    this.atlas = new THREE.WebGLRenderTarget(2048, ATLAS_H, {
      generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4,
    })
    // each picture is drawn with antialiasing into a small target, then copied into place
    const shotRT = new THREE.WebGLRenderTarget(512, 256, { samples: 4, generateMipmaps: false, minFilter: THREE.LinearFilter })
    const mk = (leafy: boolean, map = t.foliage) =>
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { map: { value: leafy ? map : t.bark } },
        vertexShader: `attribute vec3 color; varying vec2 vU; varying float vA; varying vec3 vN;
          void main(){ vU = uv; vA = color.r; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
        fragmentShader: leafy
          ? `uniform sampler2D map; varying vec2 vU; varying float vA; varying vec3 vN;
             void main(){ vec4 t = texture2D(map, vU); if (t.a < .4) discard; float l = t.r;
               gl_FragColor = vec4((.10 + 1.75 * l * l + .42 * l) * vA * .52, 0., vN.y * .5 + .5, 1.); }`
          : `uniform sampler2D map; varying vec2 vU; varying float vA; varying vec3 vN;
             void main(){ gl_FragColor = vec4(0., texture2D(map, vU).g * vA * 1.6, .5, 1.); }`,
      })
    const bm = mk(false)
    const lm = mk(true)
    const lmJ = mk(true, t.blossom)
    const scene = new THREE.Scene()
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200)
    const old = { rt: renderer.getRenderTarget(), auto: renderer.autoClear, col: renderer.getClearColor(new THREE.Color()), a: renderer.getClearAlpha() }
    renderer.autoClear = false
    renderer.setRenderTarget(this.atlas)
    renderer.setClearColor(0, 0)
    renderer.clear()
    const box = new THREE.Box2()
    const to = new THREE.Vector2()
    const shot = (meshes: THREE.Mesh[], x: number, y: number, w: number, S: number) => {
      scene.clear()
      scene.add(...meshes)
      cam.left = (-S / 2) * (w / 256)
      cam.right = (S / 2) * (w / 256)
      cam.bottom = -0.02 * S
      cam.top = 0.98 * S
      cam.position.set(0, 0, 100)
      cam.updateProjectionMatrix()
      shotRT.viewport.set(0, 0, w, 256)
      shotRT.scissor.set(1, 1, w - 2, 254)
      shotRT.scissorTest = false
      renderer.setRenderTarget(shotRT)
      renderer.clear()
      shotRT.scissorTest = true
      renderer.setRenderTarget(shotRT)
      renderer.render(scene, cam)
      shotRT.scissorTest = false
      box.min.set(0, 0)
      box.max.set(w, 256)
      to.set(x, y)
      renderer.copyTextureToTexture(shotRT.texture, this.atlas.texture, box, to)
    }
    for (let k = 0; k < KINDS; k++) {
      if (!IS_TREE[k]) continue
      const S = this.squareOf(k)
      for (let a = 0; a < 4; a++) {
        const m = new THREE.Mesh(this.geos[k], [bm, BLOSSOM_MAP[k] ? lmJ : lm, bm])
        m.rotation.y = (a * Math.PI) / 2 + 0.3
        const cell = cellOf(TREE_SLOT[k], a)
        shot([m], (cell % 8) * 256, Math.floor(cell / 8) * 256, 256, S)
      }
    }
    // groves, 40 m wide
    for (let c = 0; c < 4; c++) {
      const conifer = c >= 2
      const ms: THREE.Mesh[] = []
      for (let i = 0; i < 9; i++) {
        const h = Math.abs(Math.sin(i * 12.9 + c * 78.2) * 43758.5) % 1
        const h2 = Math.abs(Math.sin(i * 39.3 + c * 11.7) * 9758.5) % 1
        const k = conifer ? (h < 0.8 ? KIND.spruce : KIND.pine) : h < 0.45 ? KIND.oak : h < 0.85 ? KIND.maple : KIND.birch
        const m = new THREE.Mesh(this.geos[k], [bm, lm, bm])
        m.position.set(-15.5 + (i / 8) * 31 + (h2 - 0.5) * 3, -0.3, -12 + h * 24)
        m.scale.setScalar((0.85 + 0.35 * h2) * (1 - 0.22 * Math.abs(i / 4 - 1)))
        m.rotation.y = h * 40
        ms.push(m)
      }
      shot(ms, c < 2 ? 1024 + c * 512 : (c - 2) * 512, c < 2 ? 512 : 768, 512, 20)
    }
    // one empty pass over the atlas has the renderer build its mip-maps
    renderer.setRenderTarget(this.atlas)
    scene.clear()
    renderer.render(scene, cam)
    renderer.setRenderTarget(old.rt)
    renderer.setClearColor(old.col, old.a)
    renderer.autoClear = old.auto
    bm.dispose()
    lm.dispose()
    lmJ.dispose()
    shotRT.dispose()
  }

  private squareOf(k: number) {
    const b = this.geos[k].boundingBox!
    const w = 2 * Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z)
    return Math.max(b.max.y * 1.04, w * 1.02)
  }

  private buildFar() {
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
    g.setIndex([0, 1, 2, 0, 2, 3])
    this.farPos = new THREE.InstancedBufferAttribute(new Float32Array(FAR_CAP * 4), 4)
    this.farTint = new THREE.InstancedBufferAttribute(new Float32Array(FAR_CAP * 4), 4)
    this.farPos.setUsage(THREE.DynamicDrawUsage)
    this.farTint.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('iPos', this.farPos)
    g.setAttribute('iTint', this.farTint)
    g.instanceCount = 0
    const size = Array.from({ length: TREE_SLOTS }, (_, s) => this.squareOf(TREE_SLOT.indexOf(s)).toFixed(3))
    const m = new THREE.MeshLambertMaterial({ alphaTest: 0.36, side: THREE.DoubleSide })
    m.alphaToCoverage = true
    patch(m, 'far', {
      uniforms: { uAtlas: { value: this.atlas.texture }, uTreeNear: U.uTreeNear, uFarEnd: U.uFarEnd },
      vdecl: `attribute vec4 iPos; attribute vec4 iTint; varying vec3 vTint; varying vec2 vU; varying float vFade; varying vec3 vBark; varying float vClump; uniform float uTreeNear; uniform float uFarEnd;`,
      vert: [
        [
          '#include <beginnormal_vertex>',
          /* glsl */ `
          vec3 fp = iPos.xyz + modelMatrix[3].xyz;
          vec2 toC = cameraPosition.xz - fp.xz;
          float fd = length(toC); toC /= max(fd, .001);
          vec3 fR = vec3(toC.y, 0., -toC.x);
          vec3 objectNormal = normalize(fR * position.x * 1.5 + vec3(0., .35 + position.y * .65, 0.) + vec3(toC.x, 0., toC.y) * .55);`,
        ],
        [
          '#include <begin_vertex>',
          /* glsl */ `
          float kind = floor(iTint.w + .01); float rnd = fract(iTint.w);
          float S; vec2 org; vec2 ext; float grow;
          vClump = step(199.5, kind);
          const float RH = 256. / ${ATLAS_H.toFixed(1)};
          if (kind < 199.5) {
            float SZ[${TREE_SLOTS}] = float[${TREE_SLOTS}](${size.join(',')});
            S = SZ[int(kind) / 4];
            float cell = kind + (kind > 19.5 ? 12. : 0.);
            org = vec2(mod(cell, 8.) * .125, floor(cell / 8.) * RH);
            ext = vec2(.125, RH);
            vFade = smoothstep(uTreeNear - ${FADE.toFixed(1)}, uTreeNear - ${(FADE / 2).toFixed(1)}, fd);
            // thin the forest out gradually: each tree has its own cut-off distance
            float keep = mix(1.02, .22, smoothstep(160., uFarEnd - 170., fd));
            grow = smoothstep(-.05, .02, keep - rnd) * (1. - smoothstep(uFarEnd * .93, uFarEnd, fd));
            vec3 B[${TREE_SLOTS}] = vec3[${TREE_SLOTS}](${BARK.map((b) => `vec3(${b.join(',')})`).join(',')});
            vBark = B[int(kind) / 4];
          } else {
            float c = kind - 200.;
            S = 20.;
            org = c < 1.5 ? vec2(.5 + c * .25, 2. * RH) : vec2((c - 2.) * .25, 3. * RH);
            ext = vec2(.25, RH);
            vFade = 1.;
            grow = smoothstep(uFarEnd * .80, uFarEnd * .97, fd);
            vBark = vec3(.12, .1, .07);
          }
          vTint = iTint.rgb;
          vU = org + (uv * .98 + .01) * ext;
          float W = S * iPos.w * grow;
          vec3 transformed = iPos.xyz + fR * position.x * W * (vClump > .5 ? 2. : 1.) + vec3(0., (position.y - .02) * W, 0.);`,
        ],
      ],
      fdecl: 'uniform sampler2D uAtlas; varying vec3 vTint; varying vec2 vU; varying float vFade; varying vec3 vBark; varying float vClump;',
      frag: [
        ['#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (vFade < .999 && 1. - ign(gl_FragCoord.xy) >= vFade) discard;'],
        [
          '#include <map_fragment>',
          /* glsl */ `
          {
            vec4 t = texture2D(uAtlas, vU);
            vec3 q = t.rgb / max(t.a, .02);
            float l = q.r * 1.92;
            vec3 c = vTint * l + vBark * q.g;
            float sn = uSnow * smoothstep(.5, .85, q.b + (l - .6) * .18) * step(.02, q.r);
            c = mix(c * (1. - .22 * uWet), vec3(.80, .85, .92) * (.5 + .45 * l), sn * .9);
            float mip = max(0., .5 * log2(max(dot(dFdx(vU * vec2(2048., ${ATLAS_H.toFixed(1)})), dFdx(vU * vec2(2048., ${ATLAS_H.toFixed(1)}))), 1.)));
            diffuseColor = vec4(c, t.a * (1. + mip * .2));
          }`,
        ],
        ['#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'],
        ['#include <lights_lambert_pars_fragment>', WRAP_LAMBERT(0.3, 0.22)],
      ],
    })
    this.far = new THREE.Mesh(g, m)
    this.far.name = 'far-trees'
    this.far.frustumCulled = false
    this.group.add(this.far)
  }

  private stream(map: Map<string, Cell>, type: 'veg' | 'clump', size: number, range: number, cam: THREE.Vector3) {
    const r = Math.ceil(range / size)
    const cx = Math.floor(cam.x / size)
    const cz = Math.floor(cam.z / size)
    const keep = new Set<string>()
    for (let z = cz - r; z <= cz + r; z++)
      for (let x = cx - r; x <= cx + r; x++) {
        const d = Math.hypot((x + 0.5) * size - cam.x, (z + 0.5) * size - cam.z)
        if (d > range + size) continue
        const key = `${type}${x}:${z}`
        keep.add(key)
        if (map.has(key)) continue
        const cell: Cell = { x, z, data: null }
        map.set(key, cell)
        this.worker.request<Float32Array>(key, { type, x, z }, d + (type === 'veg' ? 60 : 900), (data) => {
          cell.data = data
          this.farDirty = true
          if (type === 'veg' && d < 300) this.nearDirty = true
        })
      }
    for (const key of map.keys())
      if (!keep.has(key)) {
        map.delete(key)
        this.worker.cancel(key)
        this.farDirty = true
      }
  }

  private fillFar(cam: THREE.Vector3) {
    const P = this.farPos.array as Float32Array
    const T = this.farTint.array as Float32Array
    const ax = this.anchor.x
    const az = this.anchor.z
    const near = U.uTreeNear.value - FADE - 26
    let n = 0
    for (const c of this.cells.values()) {
      const d = c.data
      if (!d) continue
      const ox = c.x * VEG_CELL
      const oz = c.z * VEG_CELL
      const cd = Math.hypot(ox + 32 - cam.x, oz + 32 - cam.z)
      const k = Math.min(1, Math.max(0, (cd - 210) / (this.range - 330)))
      const keep = 1.06 - 0.8 * k * k * (3 - 2 * k)
      for (let i = 0; i < d.length && n < FAR_CAP; i += VEG_STRIDE) {
        if (!IS_TREE[d[i]] || d[i + 9] > keep) continue
        const x = d[i + 1] + ox
        const z = d[i + 3] + oz
        if (cd < near + 50 && (x - cam.x) ** 2 + (z - cam.z) ** 2 < near * near) continue
        const q = n * 4
        P[q] = x - ax
        P[q + 1] = d[i + 2]
        P[q + 2] = z - az
        P[q + 3] = d[i + 4]
        T[q] = d[i + 6]
        T[q + 1] = d[i + 7]
        T[q + 2] = d[i + 8]
        T[q + 3] = TREE_SLOT[d[i]] * 4 + (Math.floor(d[i + 5] * 7.3) & 3) + Math.min(0.97, Math.max(0.01, d[i + 9]))
        n++
      }
    }
    for (const c of this.clumps.values()) {
      const d = c.data
      if (!d) continue
      const ox = c.x * CLUMP_CELL
      const oz = c.z * CLUMP_CELL
      if (Math.hypot(ox + 128 - cam.x, oz + 128 - cam.z) < this.range * 0.8 - 220) continue
      for (let i = 0; i < d.length && n < FAR_CAP; i += CLUMP_STRIDE) {
        const q = n * 4
        P[q] = d[i] + ox - ax
        P[q + 1] = d[i + 1]
        P[q + 2] = d[i + 2] + oz - az
        P[q + 3] = d[i + 3]
        T[q] = d[i + 5]
        T[q + 1] = d[i + 6]
        T[q + 2] = d[i + 7]
        T[q + 3] = 200 + d[i + 4] * 2 + ((i / CLUMP_STRIDE) & 1) + 0.5
        n++
      }
    }
    const g = this.far.geometry as THREE.InstancedBufferGeometry
    g.instanceCount = n
    for (const a of [this.farPos, this.farTint]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, n * 4)
      a.needsUpdate = true
    }
  }

  private fillNear(camera: THREE.PerspectiveCamera, cam: THREE.Vector3) {
    this.tmpM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.tmpM)
    const treeR = U.uTreeNear.value + 8
    const smallR = this.smallFade.value + 8
    const R = Math.max(treeR, smallR)
    const sh = this.shadowRange
    const lists: number[][][] = this.near.map(() => [[], []])
    for (const c of this.cells.values()) {
      const d = c.data
      if (!d) continue
      const ox = c.x * VEG_CELL
      const oz = c.z * VEG_CELL
      if (Math.hypot(ox + 32 - cam.x, oz + 32 - cam.z) > R + 46) continue
      for (let i = 0; i < d.length; i += VEG_STRIDE) {
        const k = d[i]
        const x = d[i + 1] + ox
        const z = d[i + 3] + oz
        const dist = Math.hypot(x - cam.x, z - cam.z)
        if (dist > (IS_TREE[k] ? treeR : smallR)) continue
        const shadow = this.castShadows && dist < sh
        if (!shadow) {
          const rad = IS_TREE[k] ? (k === KIND.sugi || k === KIND.bamboo ? 16 : 11) * d[i + 4] : 3 * d[i + 4]
          this.sphere.center.set(x, d[i + 2] + rad * 0.6, z)
          this.sphere.radius = rad + 5
          if (!this.frustum.intersectsSphere(this.sphere)) continue
        }
        lists[k][shadow ? 0 : 1].push(dist, x - this.anchor.x, d[i + 2], z - this.anchor.z, d[i + 4], d[i + 5], d[i + 6], d[i + 7], d[i + 8])
      }
    }
    for (let k = 0; k < KINDS; k++) {
      const nr = this.near[k]
      const M = nr.mesh.instanceMatrix.array as Float32Array
      const T = nr.tint.array as Float32Array
      let n = 0
      for (let pass = 0; pass < 2; pass++) {
        const L = lists[k][pass]
        for (let i = 0; i < L.length && n < NEAR_CAP[k]; i += 9, n++) {
          const s = L[i + 4]
          const c = Math.cos(L[i + 5]) * s
          const q = Math.sin(L[i + 5]) * s
          const o = n * 16
          M[o] = c
          M[o + 1] = 0
          M[o + 2] = -q
          M[o + 3] = 0
          M[o + 4] = 0
          M[o + 5] = s * (0.92 + 0.16 * Math.abs(Math.sin(L[i + 5] * 3)))
          M[o + 6] = 0
          M[o + 7] = 0
          M[o + 8] = q
          M[o + 9] = 0
          M[o + 10] = c
          M[o + 11] = 0
          M[o + 12] = L[i + 1]
          M[o + 13] = L[i + 2]
          M[o + 14] = L[i + 3]
          M[o + 15] = 1
          T[n * 3] = L[i + 6]
          T[n * 3 + 1] = L[i + 7]
          T[n * 3 + 2] = L[i + 8]
        }
        if (pass === 0) nr.shadow = n
      }
      nr.mesh.count = n
      nr.mesh.visible = n > 0
      for (const [a, w] of [[nr.mesh.instanceMatrix, 16], [nr.tint, 3]] as const) {
        a.clearUpdateRanges()
        a.addUpdateRange(0, n * w)
        a.needsUpdate = true
      }
    }
  }

  update(camera: THREE.PerspectiveCamera, dt: number) {
    const cam = camera.position
    if (Math.hypot(cam.x - this.anchor.x, cam.z - this.anchor.z) > 2048) {
      this.anchor.set(Math.round(cam.x), 0, Math.round(cam.z))
      for (const n of this.near) n.mesh.position.copy(this.anchor)
      this.far.position.copy(this.anchor)
      this.farDirty = this.nearDirty = true
    }
    const ck = `${Math.floor(cam.x / 32)}:${Math.floor(cam.z / 32)}:${this.range}`
    if (ck !== this.cellAt) {
      this.cellAt = ck
      this.stream(this.cells, 'veg', VEG_CELL, this.range, cam)
    }
    const qk = `${Math.floor(cam.x / 128)}:${Math.floor(cam.z / 128)}:${U.uFogEnd.value}`
    if (qk !== this.clumpAt) {
      this.clumpAt = qk
      this.stream(this.clumps, 'clump', CLUMP_CELL, Math.min(3400, U.uFogEnd.value * 0.9), cam)
    }
    this.farTimer -= dt
    if ((this.farDirty && this.farTimer <= 0) || this.farAt.distanceToSquared(cam) > 24 * 24) {
      this.farDirty = false
      this.farTimer = 0.4
      this.farAt.copy(cam)
      this.fillFar(cam)
    }
    const e = camera.matrixWorld.elements
    const turned = this.nearDir.x * -e[8] + this.nearDir.y * -e[9] + this.nearDir.z * -e[10] < 0.9985
    if (this.nearDirty || turned || this.nearAt.distanceToSquared(cam) > 9) {
      this.nearDirty = false
      this.nearAt.copy(cam)
      this.nearDir.set(-e[8], -e[9], -e[10])
      this.fillNear(camera, cam)
    }
  }

  /** A new world: drop every cell and take requests to the new worker. */
  rebind(worker: WorldWorker) {
    for (const k of this.cells.keys()) this.worker.cancel(k)
    for (const k of this.clumps.keys()) this.worker.cancel(k)
    this.cells.clear()
    this.clumps.clear()
    this.worker = worker
    this.cellAt = this.clumpAt = ''
    this.farDirty = this.nearDirty = true
    for (const n of this.near) {
      n.mesh.count = 0
      n.mesh.visible = false
    }
    ;(this.far.geometry as THREE.InstancedBufferGeometry).instanceCount = 0
  }

  setQuality(treeNear: number, range: number, shadowRange: number) {
    U.uTreeNear.value = treeNear
    U.uFarEnd.value = range
    this.smallFade.value = Math.min(230, treeNear * 1.5)
    this.range = range
    this.shadowRange = shadowRange
    this.castShadows = shadowRange > 0
    this.cellAt = ''
    this.farDirty = this.nearDirty = true
  }

  /** Tree trunks and boulders near a point, for collisions. */
  obstacles(x: number, z: number, r: number, hit: (x: number, z: number, radius: number) => void) {
    for (let cz = Math.floor((z - r) / VEG_CELL); cz <= Math.floor((z + r) / VEG_CELL); cz++)
      for (let cx = Math.floor((x - r) / VEG_CELL); cx <= Math.floor((x + r) / VEG_CELL); cx++) {
        const d = this.cells.get(`veg${cx}:${cz}`)?.data
        if (!d) continue
        for (let i = 0; i < d.length; i += VEG_STRIDE) {
          const k = d[i]
          const solid = IS_TREE[k] ? (k === KIND.bamboo ? 0.7 : 0.42) : k === KIND.cactus ? 0.3 : (k === KIND.rock || k === KIND.slab) && d[i + 4] > 0.75 ? 0.85 : 0
          if (!solid) continue
          const px = d[i + 1] + cx * VEG_CELL
          const pz = d[i + 3] + cz * VEG_CELL
          if (Math.hypot(px - x, pz - z) < r + solid * d[i + 4]) hit(px, pz, solid * d[i + 4])
        }
      }
  }

  /** Share of nearby cells that have arrived, 0..1 */
  get readiness() {
    let have = 0
    let all = 0
    for (const c of this.cells.values()) {
      all++
      if (c.data) have++
    }
    return all ? have / all : 0
  }

  get stats() {
    return { near: this.near.reduce((s, n) => s + n.mesh.count, 0), far: (this.far.geometry as THREE.InstancedBufferGeometry).instanceCount, cells: this.cells.size }
  }

  dispose() {
    for (const n of this.near) {
      n.mesh.geometry.dispose()
      n.mesh.dispose()
    }
    this.far.geometry.dispose()
    ;(this.far.material as THREE.Material).dispose()
    this.atlas.dispose()
    for (const m of this.mats) m.dispose()
  }
}
