import * as THREE from 'three'
import { hash2, sstep } from '../core/noise'
import { SNOW_TOP, patch } from '../core/shaders'
import type { GameTextures } from '../core/textures'
import { BARRIER_LAT, BARRIER_RUN, J, type BarrierKind, type TerrainField } from './TerrainField'
import { cityStreetAt, crossingOffset } from './plan'
import { DS } from './RoadPath'

/** Samples per road chunk. 32 x 3 m = 96 m. */
export const CHUNK = 32
const LATS = [-5.7, -4.45, -3.85, -1.92, 0, 1.92, 3.85, 4.45, 5.7]
const LIFT = [-0.62, -0.03, 0, 0.037, 0.05, 0.037, 0, -0.03, -0.62]

interface Chunk {
  n: number
  road: THREE.Mesh
  extras: THREE.Mesh[]
}

function roadMaterial(t: GameTextures) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, normalMap: t.roadNormal })
  patch(m, 'road', {
    uniforms: { uRoad: { value: t.roadAlbedo } },
    vdecl: 'attribute vec4 aRoad; attribute vec4 aRoadJ; varying vec4 vR; varying vec4 vJ;',
    vert: [['#include <begin_vertex>', '#include <begin_vertex>\n vR = aRoad; vJ = aRoadJ;']],
    fdecl: /* glsl */ `
      uniform sampler2D uRoad; uniform float uSnowRoad; varying vec4 vR; varying vec4 vJ;
      float gWet; float gSnowR; float gShoulder;
      float band(float x, float c, float w, float fw){ return (1. - smoothstep(w - fw * .5, w + fw, abs(x - c))) * min(1., 2. * w / fw + .15); }
      vec2 ripple(vec2 p, float t){
        vec2 c = floor(p); vec2 f = fract(p) - .5;
        vec4 h = texture2D(uNoise, (c + .5) / 256.);
        float ph = fract(t * (1.1 + h.r) + h.a * 7.);
        vec2 o = (vec2(h.a, fract(h.a * 91.7)) - .5) * .5;
        vec2 d = f - o; float r = length(d);
        float w = sin((r - ph * .42) * 62.) * smoothstep(.09, 0., abs(r - ph * .42)) * (1. - ph);
        return d / max(r, .001) * w;
      }`,
    frag: [
      [
        '#include <map_fragment>',
        /* glsl */ `
        {
          float lat = vR.x, v = vR.y, al = abs(lat);
          vec2 uv = vec2(lat, v);
          float a1 = texture2D(uRoad, uv / 3.).r;
          float a2 = texture2D(uRoad, uv.yx / 24. + .31).r;
          float a3 = texture2D(uNoise, uv / 48.).r;
          vec3 c = vec3(.100, .095, .089) * (.42 + 1.12 * a1) * (.72 + .56 * a3);
          // two worn tracks in each lane
          float wt = exp(-pow((abs(al - 1.78) - .80) / .36, 2.));
          c *= 1. - .17 * wt;
          // resurfaced patches
          float patchy = step(.72, texture2D(uNoise, vec2(floor(v / 12.) * .37 + floor(lat / 3.9) * .21, .5)).g);
          c *= 1. - .22 * patchy * smoothstep(3.9, 3.7, al);
          float fw = fwidth(lat);
          float fv = fwidth(v);
          float wear = smoothstep(.16, .40, a1 + .22 * a3 + .10);
          float paint = band(al, 3.40, .055, fw);
          float dash = smoothstep(-fv * .5, fv * .5, 1.75 - abs(mod(v, 8.) - 4.));
          paint = max(paint, band(lat, 0., .062, fw) * dash * (1. - vR.z));
          paint = max(paint, band(abs(lat), .115, .052, fw) * vR.z);
          if (vJ.x > .5) {
            // Japan: one yellow centre line where you may not overtake, white dashes where you may
            float solidJ = band(lat, 0., .075, fw) * vR.z;
            paint = max(band(al, 3.40, .06, fw), band(lat, 0., .062, fw) * dash * (1. - vR.z));
            if (vJ.w > .5) {
              // Korea: a double yellow line down the middle all the way
              solidJ = band(al, .14, .06, fw);
              paint = band(al, 3.40, .06, fw);
            }
            c = mix(c, vec3(.62, .44, .06) * (.8 + .35 * a1), solidJ * wear * .95);
            if (vJ.x > 1.5 && vJ.x < 2.5) {
              // Kyoto: granite setts, no paint
              vec2 q = vec2(lat / .62, v / .34);
              float row = floor(q.y);
              q.x += mod(row, 2.) * .5;
              vec2 id = floor(q);
              vec2 fq = fract(q);
              float joint = smoothstep(.0, .07, fq.x) * smoothstep(1., .93, fq.x) * smoothstep(.0, .12, fq.y) * smoothstep(1., .88, fq.y);
              float tone = texture2D(uNoise, (id + .5) * .0273).r;
              vec3 stone = mix(vec3(.15, .145, .137), vec3(.27, .26, .24), tone) * (.72 + .5 * a1);
              c = mix(stone * .4, stone, joint);
              paint = 0.;
            } else if (vJ.x > 2.5) {
              // Tokyo: darker tarmac, zebra crossings at the junctions and stop lines before them
              c *= .8;
              float zd = abs(vJ.z);
              float zebra = step(zd, 2.1) * step(.5, fract((lat + .225) / .9)) * step(al, 3.3);
              float stopLine = band(zd, 3.6, .16, fv) * step(al, 3.3) * step(0., (vJ.w > .5 ? lat : -lat) * sign(vJ.z));
              paint = max(paint * step(2.5, zd), max(zebra, stopLine));
            }
          }
          c = mix(c, vec3(.66, .655, .62) * (.8 + .35 * a1), paint * wear * .94);
          if (vJ.y > .01) {
            // cherry petals: thick along the edges, a scatter across the lanes
            float edgeP = smoothstep(1.4, 3.9, al);
            float sp = texture2D(uNoise, uv * 7.3 + .3).a;
            float sp2 = texture2D(uNoise, uv.yx * 11.1 + 4.1).a;
            float k = vJ.y * (.15 + .85 * edgeP);
            float petal = max(smoothstep(.93 - .2 * k, .97 - .2 * k, sp), smoothstep(.95 - .12 * k, .98 - .12 * k, sp2));
            c = mix(c, vec3(.80, .58, .64) * (.85 + .3 * a1), clamp(petal * k * 1.4, 0., .95));
            c = mix(c, vec3(.5, .37, .4), .06 * vJ.y * edgeP);
          }
          // gravel shoulder with a ragged tarmac edge
          float e = al - 3.80 - (a2 - .5) * .42 - (a1 - .5) * .22;
          gShoulder = smoothstep(-.03, .07, e);
          vec3 gravel = mix(vec3(.105, .088, .055), vec3(.17, .145, .10), a3) * (.35 + 1.3 * a1);
          gravel = mix(gravel, vec3(.50, .31, .155) * (.6 + .75 * a1), vR.w * .9);
          // sand drifts onto the edges in the desert
          c = mix(c, vec3(.50, .31, .155), vR.w * .5 * smoothstep(2.6, 4., al + (a3 - .5) * 2.2));
          c = mix(c, gravel, gShoulder);
          float pud = smoothstep(.50, .72, texture2D(uNoise, uv / 30. + .2).g * .7 + wt * .22 + .12);
          gWet = uWet * (1. - .75 * gShoulder) * mix(.72, 1., pud);
          c *= 1. - .52 * gWet;
          float sn = smoothstep(.0, .5, uSnowRoad * 1.5 - .5 + (a2 - .5) * .7 - wt * .78 * (1. - gShoulder) + (a3 - .5) * .4 + .18 * gShoulder);
          gSnowR = sn * smoothstep(0., .12, uSnowRoad);
          c = mix(c, vec3(.78, .83, .90) * (.82 + .3 * a1), gSnowR * .93);
          c *= 1. - .12 * uSnowRoad * wt * gSnowR;
          diffuseColor.rgb = c;
        }`,
      ],
      ['#include <roughnessmap_fragment>', `float roughnessFactor = mix(mix(roughness, .085 + .1 * (1. - gWet), smoothstep(.1, 1., gWet)), .85, gSnowR);`],
      [
        '#include <normal_fragment_maps>',
        /* glsl */ `
        vec3 flatN = normal;
        #include <normal_fragment_maps>
        normal = normalize(mix(normal, flatN, clamp(gWet * .9 + gSnowR * .6, 0., .97)));
        if (uRain > .01) {
          float rd = length(vViewPosition);
          if (rd < 45.) {
            vec2 q = ripple(vWP.xz * 2.3, uTime) + ripple(vWP.xz * 3.1 + 7.7, uTime * 1.13 + .4);
            normal = normalize(normal + (viewMatrix * vec4(q.x, 0., q.y, 0.)).xyz * .34 * uRain * gWet * (1. - rd / 45.));
          }
        }`,
      ],
    ],
  })
  return m
}

/** Sweeps a closed cross-section along the road. */
class Sweep {
  pos: number[] = []
  nor: number[] = []
  uv: number[] = []
  col: number[] = []
  idx: number[] = []

  /** points: [lateral, height] pairs, walked so the outside is on the left of the direction of travel */
  add(rings: { x: number; y: number; z: number; rx: number; rz: number; v: number }[], prof: [number, number][], uScale: number, rgb: [number, number, number] = [1, 1, 1], jitter?: (r: number, k: number) => number) {
    let u = 0
    for (let k = 0; k < prof.length - 1; k++) {
      const [a0, b0] = prof[k]
      const [a1, b1] = prof[k + 1]
      const L = Math.hypot(a1 - a0, b1 - b0)
      const nl = (b1 - b0) / L
      const nh = -(a1 - a0) / L
      const base = this.pos.length / 3
      rings.forEach((r, i) => {
        const j0 = jitter ? jitter(i, k) : 0
        const j1 = jitter ? jitter(i, k + 1) : 0
        for (const [a, b, uu, j] of [[a0, b0, u, j0], [a1, b1, u + L, j1]]) {
          this.pos.push(r.x + r.rx * a, r.y + b + j, r.z + r.rz * a)
          this.nor.push(r.rx * nl, nh, r.rz * nl)
          this.uv.push(r.v * uScale, uu * uScale)
          this.col.push(...rgb)
        }
      })
      for (let i = 0; i < rings.length - 1; i++) {
        const a = base + i * 2
        this.idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
      }
      u += L
    }
  }

  box(cx: number, cy: number, cz: number, rx: number, rz: number, w: number, h: number, d: number, rgb: [number, number, number]) {
    // rx, rz: unit vector along the box's width
    const fx = -rz
    const fz = rx
    const P = (a: number, b: number, c: number) => [cx + rx * a * w * 0.5 + fx * c * d * 0.5, cy + b * h * 0.5, cz + rz * a * w * 0.5 + fz * c * d * 0.5]
    const faces: [number[], number[][]][] = [
      [[rx, 0, rz], [[1, -1, -1], [1, -1, 1], [1, 1, 1], [1, 1, -1]]],
      [[-rx, 0, -rz], [[-1, -1, 1], [-1, -1, -1], [-1, 1, -1], [-1, 1, 1]]],
      [[0, 1, 0], [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]]],
      [[fx, 0, fz], [[1, -1, 1], [-1, -1, 1], [-1, 1, 1], [1, 1, 1]]],
      [[-fx, 0, -fz], [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1]]],
    ]
    for (const [n, q] of faces) {
      const b = this.pos.length / 3
      // orient each face outward whatever the handedness of the basis
      const p = q.map((v) => P(v[0], v[1], v[2]))
      const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]]
      const e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]]
      const c = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
      const flip = c[0] * n[0] + c[1] * n[1] + c[2] * n[2] < 0
      p.forEach((v, i) => {
        this.pos.push(...v)
        this.nor.push(...n)
        this.uv.push(i === 1 || i === 2 ? w : 0, i > 1 ? h : 0)
        this.col.push(...rgb)
      })
      if (flip) this.idx.push(b, b + 2, b + 1, b, b + 3, b + 2)
      else this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3)
    }
  }

  build(): THREE.BufferGeometry | null {
    if (!this.idx.length) return null
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setIndex(this.idx)
    g.computeBoundingSphere()
    return g
  }
}

const WALL_H = 1.05

/** Streams the road mesh, its markings and everything that lines it. */
export class RoadGenerator {
  readonly group = new THREE.Group()
  readonly roadMaterial: THREE.MeshStandardMaterial
  readonly metalMaterial: THREE.MeshStandardMaterial
  private wallMaterial: THREE.MeshLambertMaterial
  private woodMaterial: THREE.MeshLambertMaterial
  private paveMaterial: THREE.MeshLambertMaterial
  private chunks = new Map<number, Chunk>()
  private pool: THREE.Mesh[] = []
  private index: THREE.BufferAttribute
  ahead = 2600
  behind = 700
  /** Roadside furniture is only built this far out. */
  detail = 620

  constructor(public field: TerrainField, t: GameTextures) {
    this.group.name = 'road'
    this.roadMaterial = roadMaterial(t)
    const top: [string, string][] = [['#include <color_fragment>', '#include <color_fragment>'], ['#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${SNOW_TOP}`]]
    this.wallMaterial = patch(new THREE.MeshLambertMaterial({ map: t.wallAlbedo, normalMap: t.wallNormal }), 'wall', { frag: top })
    this.woodMaterial = patch(new THREE.MeshLambertMaterial({ vertexColors: true }), 'wood', {
      uniforms: { uGround: { value: t.bark } },
      fdecl: 'uniform sampler2D uGround; varying vec2 vUv2;',
      vdecl: 'varying vec2 vUv2;',
      vert: [['#include <begin_vertex>', '#include <begin_vertex>\n vUv2 = uv;']],
      frag: [['#include <map_fragment>', 'diffuseColor.rgb *= .55 + 1.1 * texture2D(uGround, vec2(fract(vUv2.y * 1.3) * .45, vUv2.x * .35)).r;'], top[1]],
    })
    this.metalMaterial = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.55 }), 'metal', { frag: [top[1]] })
    this.paveMaterial = patch(new THREE.MeshLambertMaterial({ vertexColors: true }), 'pave', {
      frag: [
        [
          '#include <color_fragment>',
          /* glsl */ `#include <color_fragment>
          {
            vec2 q = vWP.xz / .3;
            vec2 id = floor(q);
            float joint = step(.06, fract(q.x)) * step(.06, fract(q.y));
            diffuseColor.rgb *= (.8 + .32 * texture2D(uNoise, (id + .5) * .0311).r) * (.72 + .28 * joint);
            diffuseColor.rgb *= 1. - .3 * uWet;
          }`,
        ],
        top[1],
      ],
    })
    const W = LATS.length
    const idx: number[] = []
    for (let r = 0; r < CHUNK; r++)
      for (let c = 0; c < W - 1; c++) {
        const a = r * W + c
        // +row is forward (-z), +column is right
        idx.push(a, a + 1, a + W, a + 1, a + W + 1, a + W)
      }
    this.index = new THREE.BufferAttribute(new Uint16Array(idx), 1)
  }

  private roadMesh(n: number): THREE.Mesh {
    const W = LATS.length
    const rows = CHUNK + 1
    let mesh = this.pool.pop()
    if (!mesh) {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(rows * W * 3), 3))
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(rows * W * 3), 3))
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(rows * W * 2), 2))
      g.setAttribute('aRoad', new THREE.BufferAttribute(new Float32Array(rows * W * 4), 4))
      g.setAttribute('aRoadJ', new THREE.BufferAttribute(new Float32Array(rows * W * 4), 4))
      g.setIndex(this.index)
      mesh = new THREE.Mesh(g, this.roadMaterial)
      mesh.receiveShadow = true
      mesh.matrixAutoUpdate = false
    }
    const { path } = this.field
    const i0 = n * CHUNK
    path.ensure(i0 + CHUNK + 4)
    const X0 = path.x[i0]
    const Z0 = path.z[i0]
    const g = mesh.geometry
    const P = g.attributes.position.array as Float32Array
    const N = g.attributes.normal.array as Float32Array
    const T = g.attributes.uv.array as Float32Array
    const R = g.attributes.aRoad.array as Float32Array
    const RJ = g.attributes.aRoadJ.array as Float32Array
    const abroad = this.field.abroad
    const spring = this.field.season === 'spring'
    let v = 0
    for (let r = 0; r < rows; r++) {
      const i = i0 + r
      const th = path.heading[i]
      const cx = Math.cos(th)
      const cz = Math.sin(th)
      const bank = path.bankAt(i)
      const a = Math.max(0, i - 1)
      const grade = (path.y[i + 1] - path.y[a]) / ((i + 1 - a) * DS)
      // solid centre lines where you cannot see far enough to overtake
      let k = 0
      for (let q = -8; q <= 16; q += 4) k = Math.max(k, Math.abs(path.curvature[Math.max(0, i + q)] ?? 0))
      const solid = sstep(0.0062, 0.0068, k)
      const bw = this.field.biomeAt(path.x[i], path.z[i])
      const dry = bw[4]
      let style = 0
      const korea = this.field.korea ? 1 : 0
      let petals = 0
      let cross = 99
      if (abroad) {
        style = bw[J.tokyo] > 0.5 ? 3 : bw[J.kyoto] > 0.5 ? 2 : 1
        petals = spring ? Math.min(1, bw[J.sakura] * 1.1 + bw[J.kyoto] * 0.25 + bw[J.fuji] * 0.15) : 0
        if (style === 3) cross = Math.max(-99, Math.min(99, crossingOffset(this.field, (i + 0) * DS) + 0))
      }
      for (let c = 0; c < W; c++, v++) {
        const lat = LATS[c]
        P[v * 3] = path.x[i] - X0 + cx * lat
        P[v * 3 + 1] = path.y[i] - bank * lat + LIFT[c]
        P[v * 3 + 2] = path.z[i] - Z0 + cz * lat
        // up = right x forward
        const slope = -bank - (Math.abs(lat) <= 3.85 ? (0.1 * lat) / 14.8 : 0)
        let nx = -cx * slope - Math.sin(th) * grade
        let ny = 1
        let nz = -cz * slope + Math.cos(th) * grade
        const l = 1 / Math.hypot(nx, ny, nz)
        nx *= l
        ny *= l
        nz *= l
        N[v * 3] = nx
        N[v * 3 + 1] = ny
        N[v * 3 + 2] = nz
        T[v * 2] = lat / 3
        T[v * 2 + 1] = (r * DS) / 3
        R[v * 4] = lat
        R[v * 4 + 1] = r * DS
        R[v * 4 + 2] = solid
        R[v * 4 + 3] = dry
        RJ[v * 4] = style
        RJ[v * 4 + 1] = petals
        RJ[v * 4 + 2] = cross
        RJ[v * 4 + 3] = korea
      }
    }
    for (const a of Object.values(g.attributes)) (a as THREE.BufferAttribute).needsUpdate = true
    g.computeBoundingSphere()
    mesh.position.set(X0, 0, Z0)
    mesh.updateMatrix()
    mesh.updateMatrixWorld(true)
    mesh.name = `road-${n}`
    return mesh
  }

  private ring(i: number, lat: number, X0: number, Z0: number) {
    const { path } = this.field
    const th = path.heading[i]
    const rx = Math.cos(th)
    const rz = Math.sin(th)
    const x = path.x[i] + rx * lat
    const z = path.z[i] + rz * lat
    return { x: x - X0, y: this.field.ground(x, z), z: z - Z0, rx, rz, v: (i % (CHUNK * 64)) * DS }
  }

  private furniture(n: number): THREE.Mesh[] {
    const { field } = this
    const { path } = field
    const i0 = n * CHUNK
    const X0 = path.x[i0]
    const Z0 = path.z[i0]
    const wall = new Sweep()
    const wood = new Sweep()
    const metal = new Sweep()
    const pave = new Sweep()
    const abroad = field.abroad
    for (const side of [-1, 1] as const) {
      const kind: BarrierKind = field.barrier(i0, side)
      const first = i0 % BARRIER_RUN === 0 && field.barrier(i0 - 1, side) !== kind
      const last = (i0 + CHUNK) % BARRIER_RUN === 0 && field.barrier(i0 + CHUNK, side) !== kind
      const a = i0 + (first ? 2 : 0)
      const b = i0 + CHUNK - (last ? 2 : 0)
      const lat = BARRIER_LAT[kind] * side
      if (kind === 'wall') {
        const rings = []
        for (let i = a; i <= b; i++) rings.push(this.ring(i, lat + side * 0.25, X0, Z0))
        const h = WALL_H
        const jag = (r: number, k: number) => (k === 0 || k === 5 ? 0 : (hash2(a + r, k > 2 ? 2 : 1, 7) - 0.5) * 0.12)
        wall.add(rings, [[0.27, -0.5], [0.22, h - 0.14], [0.27, h - 0.14], [0.24, h + 0.06], [-0.24, h + 0.06], [-0.27, h - 0.14], [-0.22, h - 0.14], [-0.27, -0.5]], 0.5, [1, 1, 1], jag)
      } else if (kind === 'fence') {
        const c: [number, number, number] = [0.27, 0.205, 0.15]
        const rings = []
        for (let i = a; i <= b; i++) {
          const r = this.ring(i, lat + side * 0.12, X0, Z0)
          rings.push(r)
          if ((i - i0) % 1 === 0 && i < b + (last ? 1 : 0)) {
            const t = 0.85 + 0.3 * hash2(i, side, 3)
            wood.box(r.x + r.rx * side * 0.07, r.y + 0.5, r.z + r.rz * side * 0.07, r.rx, r.rz, 0.13, 1.36, 0.13, [c[0] * t, c[1] * t, c[2] * t])
          }
        }
        for (const h of [0.45, 0.95]) wood.add(rings, [[0.025, h - 0.075], [0.025, h + 0.075], [-0.025, h + 0.075], [-0.025, h - 0.075], [0.025, h - 0.075]], 1, c, (r, k) => (k >= 0 ? (hash2(a + r, Math.round(h * 10), 5) - 0.5) * 0.035 : 0))
      } else if (kind === 'bamboo') {
        // a panel of split bamboo tied to round poles with black cord
        const rings = []
        for (let i = a; i <= b; i++) rings.push(this.ring(i, lat + side * 0.05, X0, Z0))
        const cane: [number, number, number] = [0.44, 0.4, 0.22]
        wood.add(rings, [[0.03, -0.3], [0.03, 1.55], [-0.03, 1.55], [-0.03, -0.3]], 0.5, cane, (r, k) => (k === 1 || k === 2 ? (hash2(a + r, side, 9) - 0.5) * 0.04 : 0))
        // cords on the road side; the loop runs so its faces point outwards
        const x0 = Math.min(-0.05 * side, -0.085 * side)
        const x1 = Math.max(-0.05 * side, -0.085 * side)
        for (const h of [0.35, 0.8, 1.25]) wood.add(rings, [[x0, h - 0.025], [x1, h - 0.025], [x1, h + 0.025], [x0, h + 0.025], [x0, h - 0.025]], 1, [0.03, 0.03, 0.03])
        for (let i = a; i < b + (last ? 1 : 0); i++) {
          const r = rings[i - a]
          if ((i & 1) === 0) wood.box(r.x - r.rx * side * 0.1, r.y + 0.62, r.z - r.rz * side * 0.1, r.rx, r.rz, 0.1, 1.85, 0.1, [0.4, 0.42, 0.2])
        }
      } else if (kind === 'curb') {
        // a raised pavement of concrete or stone setts, broken where a side street joins
        const w = 3.3
        const prof: [number, number][] = side > 0 ? [[w, -0.35], [w, 0.18], [0, 0.16], [0, -0.35]] : [[0, -0.35], [0, 0.16], [-w, 0.18], [-w, -0.35]]
        const tone: [number, number, number] = field.biomeAt(path.x[i0], path.z[i0])[J.kyoto] > 0.5 ? [0.34, 0.32, 0.29] : [0.42, 0.41, 0.39]
        let rings: ReturnType<RoadGenerator['ring']>[] = []
        for (let i = a; i <= b + 1; i++) {
          const open = i <= b && !cityStreetAt(field, i, side) && !cityStreetAt(field, i + 1, side)
          if (open) rings.push(this.ring(i, 4.45 * side, X0, Z0))
          if ((!open || i === b + 1) && rings.length > 1) {
            pave.add(rings, prof, 1, tone)
            rings = []
          } else if (!open) rings = []
        }
      } else if (kind === 'rail') {
        const rings = []
        const s = -side
        const post: [number, number, number] = abroad ? [0.74, 0.75, 0.74] : [0.3, 0.31, 0.32]
        for (let i = a; i <= b; i++) {
          const r = this.ring(i, lat, X0, Z0)
          rings.push(r)
          if ((i - a) % 1 === 0) metal.box(r.x - r.rx * s * 0.1, r.y + 0.2, r.z - r.rz * s * 0.1, r.rx, r.rz, 0.11, 1.0, 0.07, post)
        }
        const p: [number, number][] = [[0, 0.40], [0.06, 0.46], [0.06, 0.52], [0, 0.575], [0.06, 0.63], [0.06, 0.69], [0, 0.75]]
        const front = p.map(([l, h]) => [l * s, h] as [number, number])
        const back = p.map(([l, h]) => [(l - 0.012) * s, h] as [number, number]).reverse()
        const loop = side > 0 ? [...front].reverse().concat([...back].reverse()) : front.concat(back)
        metal.add(rings, [...loop, loop[0]], 1, abroad ? [0.86, 0.86, 0.84] : [0.52, 0.54, 0.56])
      }
      // reflector posts
      for (let i = i0; i < i0 + CHUNK; i += 16) {
        if (kind === 'rail' || kind === 'fence' || kind === 'curb' || kind === 'bamboo') continue
        const r = this.ring(i, side * 4.75, X0, Z0)
        metal.box(r.x, r.y + 0.42, r.z, r.rx, r.rz, 0.11, 1.0, 0.05, [0.72, 0.72, 0.7])
        metal.box(r.x, r.y + 0.74, r.z, r.rx, r.rz, 0.116, 0.13, 0.056, side < 0 ? [0.55, 0.03, 0.02] : [0.8, 0.78, 0.72])
      }
      // chevron boards on the outside of tight bends
      for (let i = i0; i < i0 + CHUNK; i += 8) {
        if (kind === 'curb') break
        const k = path.curvature[i]
        if (Math.abs(k) < 0.0095 || Math.sign(k) === side) continue
        const r = this.ring(i, side * 6.7, X0, Z0)
        const s = Math.sign(k)
        metal.box(r.x, r.y + 0.55, r.z, r.rx, r.rz, 0.07, 1.3, 0.07, [0.2, 0.2, 0.2])
        metal.box(r.x, r.y + 1.45, r.z, r.rx, r.rz, 0.86, 0.7, 0.04, [0.015, 0.015, 0.018])
        // the arrow: two slanted white bars made of thin steps
        for (let q = 0; q < 8; q++) {
          const f = (q + 0.5) / 8
          const off = s * (0.2 - Math.abs(f - 0.5) * 0.62)
          const y = r.y + 1.12 + f * 0.66
          metal.box(r.x + r.rx * off - Math.sin(path.heading[i]) * 0.022, y, r.z + r.rz * off + Math.cos(path.heading[i]) * 0.022, r.rx, r.rz, 0.24, 0.084, 0.012, [0.85, 0.85, 0.8])
        }
      }
    }
    const out: THREE.Mesh[] = []
    for (const [s, m] of [[wall, this.wallMaterial], [wood, this.woodMaterial], [metal, this.metalMaterial], [pave, this.paveMaterial]] as const) {
      const g = s.build()
      if (!g) continue
      const mesh = new THREE.Mesh(g, m)
      mesh.position.set(X0, 0, Z0)
      mesh.matrixAutoUpdate = false
      mesh.updateMatrix()
      mesh.updateMatrixWorld(true)
      mesh.castShadow = mesh.receiveShadow = true
      out.push(mesh)
    }
    return out
  }

  /** A new world: drop every chunk; the next update rebuilds from the new field. */
  rebind(field: TerrainField) {
    for (const c of this.chunks.values()) {
      this.group.remove(c.road)
      this.pool.push(c.road)
      this.strip(c)
    }
    this.chunks.clear()
    this.field = field
    this.ready = false
  }

  /** i: the car's position as a road sample index */
  update(i: number, budget = 2) {
    const a = Math.max(0, Math.floor((i * DS - this.behind) / (CHUNK * DS)))
    const b = Math.floor((i * DS + this.ahead) / (CHUNK * DS))
    for (const [n, c] of this.chunks) {
      if (n >= a && n <= b) continue
      this.chunks.delete(n)
      this.group.remove(c.road)
      this.pool.push(c.road)
      this.strip(c)
    }
    const here = Math.floor(i / CHUNK)
    for (let d = 0; d <= b - a && budget > 0; d++)
      for (const n of d ? [here + d, here - d] : [here]) {
        if (n < a || n > b || this.chunks.has(n) || budget <= 0) continue
        const road = this.roadMesh(n)
        this.group.add(road)
        this.chunks.set(n, { n, road, extras: [] })
        budget--
      }
    for (const c of this.chunks.values()) {
      const near = Math.abs((c.n + 0.5) * CHUNK - i) * DS < this.detail
      if (near && !c.extras.length && budget > 0) {
        c.extras = this.furniture(c.n)
        if (!c.extras.length) c.extras = [new THREE.Mesh()]
        this.group.add(...c.extras)
        budget--
      } else if (!near && c.extras.length && Math.abs((c.n + 0.5) * CHUNK - i) * DS > this.detail + 120) this.strip(c)
    }
    this.ready = this.chunks.has(here) && this.chunks.has(b)
  }
  ready = false

  private strip(c: Chunk) {
    for (const m of c.extras) {
      this.group.remove(m)
      m.geometry.dispose()
    }
    c.extras = []
  }

  get chunkCount() {
    return this.chunks.size
  }

  setWetness(wet: number, snow: number) {
    this.roadMaterial.normalScale.setScalar(0.95 * (1 - 0.6 * wet) * (1 - 0.5 * snow))
    // dry tarmac barely mirrors the sky, wet tarmac does little else
    this.roadMaterial.userData.env = 0.26 + 1.2 * wet + 0.3 * snow
  }

  dispose() {
    for (const c of this.chunks.values()) {
      this.strip(c)
      c.road.geometry.dispose()
    }
    for (const m of this.pool) m.geometry.dispose()
    this.chunks.clear()
    for (const m of [this.roadMaterial, this.wallMaterial, this.woodMaterial, this.metalMaterial, this.paveMaterial]) m.dispose()
  }
}
