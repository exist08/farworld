import * as THREE from 'three'
import { WRAP_LAMBERT, patch } from '../core/shaders'
import type { GameTextures } from '../core/textures'
import { GRASS_CELL, GRASS_MAX, GRASS_STRIDE } from './landscape'
import type { WorldWorker } from './WorldWorker'

const SLOTS = 400

interface Slot {
  key: string
  slot: number
  filled: number
}

/**
 * Grass around the camera. Every 12 m cell owns a fixed slice of one instance buffer, so driving forward only
 * uploads the cells that just came into range.
 */
export class Grass {
  readonly mesh: THREE.Mesh
  private a: THREE.InstancedBufferAttribute
  private b: THREE.InstancedBufferAttribute
  private cells = new Map<string, Slot>()
  private free: number[] = Array.from({ length: SLOTS }, (_, i) => SLOTS - 1 - i)
  private anchor = new THREE.Vector3(1e9, 0, 0)
  private at = ''
  private reach = { value: 70 }
  private per = 200
  private material: THREE.MeshLambertMaterial

  constructor(private worker: WorldWorker, t: GameTextures) {
    const g = new THREE.InstancedBufferGeometry()
    const pos: number[] = []
    const uv: number[] = []
    const idx: number[] = []
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI + 0.2
      const c = Math.cos(a) * 0.62
      const s = Math.sin(a) * 0.62
      const lx = -Math.sin(a) * 0.16
      const lz = Math.cos(a) * 0.16
      const k = i * 4
      pos.push(-c, 0, -s, c, 0, s, c + lx, 1, s + lz, -c + lx, 1, -s + lz)
      uv.push(0, 0, 1, 0, 1, 1, 0, 1)
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3)
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(12).fill([0, 1, 0]).flat(), 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(idx)
    const n = SLOTS * GRASS_MAX
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)
    this.a.setUsage(THREE.DynamicDrawUsage)
    this.b.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('iA', this.a)
    g.setAttribute('iB', this.b)
    g.instanceCount = 0
    const m = new THREE.MeshLambertMaterial({ map: t.grass, alphaTest: 0.36, side: THREE.DoubleSide })
    m.alphaToCoverage = true
    this.material = patch(m, 'grass', {
      uniforms: { uReach: this.reach },
      vdecl: 'attribute vec4 iA; attribute vec4 iB; varying vec3 vTint; varying float vH; varying float vCell; uniform float uReach;',
      vert: [
        [
          '#include <uv_vertex>',
          `#include <uv_vertex>\n vCell = floor(iB.w * .1 + .001); vMapUv = vec2(((vCell > 3.5 ? 2. : vCell) + uv.x * .985 + .0075) * .25, uv.y);`,
        ],
        [
          '#include <begin_vertex>',
          /* glsl */ `
          float size = iB.w - vCell * 10.;
          vec3 wo = iA.xyz + modelMatrix[3].xyz;
          float gd = distance(wo.xz, cameraPosition.xz);
          float gr = 1. - smoothstep(uReach * .62, uReach, gd + fract(iA.w * 7.7) * uReach * .25);
          float cs = cos(iA.w), sn = sin(iA.w);
          vec3 p = position * vec3(size * .95 + .12, size * .72 * (1. - .45 * uSnow), size * .95 + .12) * gr;
          p.xz = mat2(cs, sn, -sn, cs) * p.xz;
          float gust = texture2D(uNoiseV, wo.xz / 60. + uTime * vec2(.05, .035) * uWind).r;
          float bend = position.y * position.y * size * (.08 + .42 * (gust - .35)) * uWind;
          p.x += bend * .8 + sin(uTime * 3.4 + wo.x * 1.9 + wo.z) * .018 * position.y * uWind;
          p.z += bend * .5 + cos(uTime * 2.9 + wo.z * 2.1) * .018 * position.y * uWind;
          vec3 transformed = iA.xyz + p;
          vTint = iB.rgb; vH = position.y;`,
        ],
      ],
      fdecl: 'varying vec3 vTint; varying float vH; varying float vCell;',
      frag: [
        [
          '#include <map_fragment>',
          /* glsl */ `
          {
            vec4 t = texture2D(map, vMapUv);
            vec2 tx = vMapUv * vec2(2048., 512.);
            float mip = max(0., .5 * log2(max(dot(dFdx(tx), dFdx(tx)), dot(dFdy(tx), dFdy(tx)))));
            float l = t.r;
            vec3 c = vTint * (.28 + 1.55 * l) * mix(.5, 1.12, vH);
            // petals are painted pure white in the atlas
            float petal = step(1.5, vCell) * smoothstep(.86, .97, min(t.r, t.g));
            c = mix(c, vCell < 2.5 ? vec3(.86, .87, .84) : vCell < 3.5 ? vec3(.92, .62, .05) : vec3(.86, .6, .68), petal);
            c = mix(c * (1. - .25 * uWet), vec3(.80, .85, .92) * (.45 + .6 * l), uSnow * smoothstep(.15, .75, vH + l * .3) * .92);
            diffuseColor = vec4(c, t.a * (1. + mip * .3));
          }`,
        ],
        ['#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'],
        ['#include <lights_lambert_pars_fragment>', WRAP_LAMBERT(0.1, 0.3)],
      ],
    })
    // the vertex stage reads the shared noise texture for gusts
    const before = this.material.onBeforeCompile
    this.material.onBeforeCompile = (s, r) => {
      before(s, r)
      s.uniforms.uNoiseV = s.uniforms.uNoise
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform sampler2D uNoiseV;')
    }
    this.mesh = new THREE.Mesh(g, this.material)
    this.mesh.name = 'grass'
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
  }

  setQuality(reach: number, per: number) {
    this.reach.value = reach
    this.per = Math.min(GRASS_MAX, per)
    this.mesh.visible = reach > 0
    this.clear()
  }

  /** Start over with a new world from a new worker. */
  rebind(worker: WorldWorker) {
    this.clear()
    this.worker = worker
  }

  private clear() {
    for (const s of this.cells.values()) {
      this.worker.cancel(s.key)
      this.release(s)
    }
    this.cells.clear()
    this.at = ''
  }

  private range(slot: number) {
    for (const at of [this.a, this.b]) {
      at.addUpdateRange(slot * this.per * 4, this.per * 4)
      at.needsUpdate = true
    }
  }

  private release(s: Slot) {
    if (s.filled) {
      ;(this.b.array as Float32Array).fill(0, s.slot * this.per * 4, (s.slot + 1) * this.per * 4)
      this.range(s.slot)
    }
    this.free.push(s.slot)
  }

  update(cam: THREE.Vector3) {
    const R = this.reach.value
    if (R <= 0) return
    if (Math.hypot(cam.x - this.anchor.x, cam.z - this.anchor.z) > 2048) {
      const nx = Math.round(cam.x)
      const nz = Math.round(cam.z)
      if (this.anchor.x < 1e8) {
        const A = this.a.array as Float32Array
        for (let i = 0; i < A.length; i += 4) {
          A[i] += this.anchor.x - nx
          A[i + 2] += this.anchor.z - nz
        }
        this.a.clearUpdateRanges()
        this.a.needsUpdate = true
      }
      this.anchor.set(nx, 0, nz)
      this.mesh.position.copy(this.anchor)
    }
    const cx = Math.floor(cam.x / GRASS_CELL)
    const cz = Math.floor(cam.z / GRASS_CELL)
    const at = `${cx}:${cz}`
    if (at === this.at) return
    this.at = at
    const r = Math.ceil(R / GRASS_CELL)
    const want = new Map<string, [number, number, number]>()
    for (let z = cz - r; z <= cz + r; z++)
      for (let x = cx - r; x <= cx + r; x++) {
        const d = Math.hypot((x + 0.5) * GRASS_CELL - cam.x, (z + 0.5) * GRASS_CELL - cam.z)
        if (d < R + 4) want.set(`g${x}:${z}`, [x, z, d])
      }
    for (const [k, s] of this.cells)
      if (!want.has(k)) {
        this.worker.cancel(k)
        this.cells.delete(k)
        this.release(s)
      }
    for (const [k, [x, z, d]] of want) {
      if (this.cells.has(k) || !this.free.length) continue
      const s: Slot = { key: k, slot: this.free.pop()!, filled: 0 }
      this.cells.set(k, s)
      this.worker.request<Float32Array>(k, { type: 'grass', x, z }, d * 0.6, (data) => {
        if (this.cells.get(k) !== s || !data.length) return
        const A = this.a.array as Float32Array
        const B = this.b.array as Float32Array
        const n = Math.min(this.per, data.length / GRASS_STRIDE)
        const ox = x * GRASS_CELL - this.anchor.x
        const oz = z * GRASS_CELL - this.anchor.z
        const o = s.slot * this.per * 4
        for (let i = 0; i < n; i++) {
          const q = i * GRASS_STRIDE
          const w = o + i * 4
          A[w] = data[q] + ox
          A[w + 1] = data[q + 1]
          A[w + 2] = data[q + 2] + oz
          A[w + 3] = data[q + 3]
          B[w] = data[q + 4]
          B[w + 1] = data[q + 5]
          B[w + 2] = data[q + 6]
          B[w + 3] = data[q + 7]
        }
        B.fill(0, o + n * 4, o + this.per * 4)
        s.filled = n
        this.range(s.slot)
      })
    }
    let top = 0
    for (const s of this.cells.values()) top = Math.max(top, s.slot + 1)
    ;(this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = top * this.per
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}
