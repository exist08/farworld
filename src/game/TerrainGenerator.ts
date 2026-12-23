import * as THREE from 'three'
import { patch } from '../core/shaders'
import { U } from '../core/uniforms'
import { TILE_BASE, TILE_VERTS, tileIndex, type TileData } from './landscape'
import type { WorldWorker } from './WorldWorker'

const TOP = 6
const SPLIT = 1.3

interface Tile {
  key: string
  level: number
  x: number
  z: number
  mesh: THREE.Mesh | null
  used: number
}

function terrainMaterial() {
  const m = new THREE.MeshLambertMaterial()
  return patch(m, 'terrain', {
    uniforms: { uGround: U.uGround },
    vdecl: `attribute vec3 aCol; attribute vec4 aSpl; varying vec3 vCol; varying vec4 vSpl; varying vec2 vLoc;`,
    vert: [['#include <begin_vertex>', `#include <begin_vertex>\n vCol = aCol; vSpl = aSpl; vLoc = position.xz;`]],
    fdecl: `uniform sampler2D uGround; varying vec3 vCol; varying vec4 vSpl; varying vec2 vLoc;`,
    frag: [
      [
        '#include <map_fragment>',
        /* glsl */ `
        {
          vec3 nW = normalize((vec4(normalize(vNormal), 0.) * viewMatrix).xyz);
          float dist = length(vViewPosition);
          float kN = 1. - smoothstep(25., 150., dist);
          float kM = 1. - smoothstep(350., 1500., dist);
          vec4 d1 = texture2D(uGround, vLoc / 3.2);
          vec4 d2 = texture2D(uGround, vLoc.yx / 21.3333 + .37);
          vec4 d3 = texture2D(uGround, vLoc / 128. + .11);
          vec3 base = vCol * vCol;
          float macro = (1. + (d2.r - .5) * .95 * kM) * (1. + (d3.r - .5) * .45);
          float grass = (1. + (d1.r - .5) * 1.5 * kN) * macro;
          // rock is projected from the side so cliffs do not smear
          float rx = texture2D(uGround, vec2(vLoc.y, vWP.y) / 10.6667).g;
          float rz = texture2D(uGround, vec2(vLoc.x, vWP.y) / 10.6667).g;
          float rs = mix(rz, rx, smoothstep(.35, .65, abs(nW.x) / (abs(nW.x) + abs(nW.z) + .001)));
          rs = mix(rs, d1.g, smoothstep(.6, .9, nW.y) * kN);
          float rock = (1. + (rs - .5) * 2.1) * (1. + (d2.g - .5) * .7 * kM);
          float sand = (1. + (d1.b - .5) * .42 * kN) * (1. + (d2.b - .5) * .3 * kM);
          float lit = clamp(vSpl.z * 1.5 - (d2.a - .5) * 1.1 - .25, 0., 1.);
          vec3 litter = mix(vec3(.20, .085, .03), vec3(.33, .17, .05), d2.a) * (.35 + 1.35 * mix(.5, d1.a, kN));
          vec3 c = base * grass;
          c = mix(c, litter, lit * .85);
          c = mix(c, base * sand, vSpl.y);
          c = mix(c, base * rock, vSpl.x);
          // where trees stop being drawn the ground carries the colour of the canopy
          c = mix(c, base * vec3(.42, .52, .42) * (.75 + .5 * d2.a), vSpl.w * .85 * smoothstep(500., 1400., dist));
          c *= 1. - .34 * uWet * (1. - .4 * vSpl.y);
          float sn = uSnow * smoothstep(.42, .8, nW.y + (d2.a - .5) * .5 + (d1.r - .5) * .35 * kN);
          c = mix(c, vec3(.80, .85, .93) * (.88 + .22 * d1.b * kN + .12 * d2.b), sn * .97);
          diffuseColor.rgb = c;
        }`,
      ],
    ],
  })
}

/**
 * Quadtree of terrain tiles, 64 m squares under the car up to 4 km squares at the horizon. All tiles have the
 * same vertex count, so their geometry is recycled rather than recreated.
 */
export class TerrainGenerator {
  readonly group = new THREE.Group()
  readonly material = terrainMaterial()
  private tiles = new Map<string, Tile>()
  private pool: THREE.Mesh[] = []
  private index = new THREE.BufferAttribute(tileIndex(), 1)
  private frame = 0
  private visible: Tile[] = []
  private lastX = 1e9
  private lastZ = 1e9
  private dirty = true
  viewDistance = 4500
  ready = false

  constructor(private worker: WorldWorker) {
    this.group.name = 'terrain'
  }

  private geometry() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TILE_VERTS * 3), 3))
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(TILE_VERTS * 4), 4, true))
    g.setAttribute('aCol', new THREE.BufferAttribute(new Uint8Array(TILE_VERTS * 4), 4, true))
    g.setAttribute('aSpl', new THREE.BufferAttribute(new Uint8Array(TILE_VERTS * 4), 4, true))
    g.setIndex(this.index)
    g.boundingSphere = new THREE.Sphere()
    return g
  }

  private attach(t: Tile, d: TileData) {
    const size = TILE_BASE << t.level
    const mesh = this.pool.pop() ?? new THREE.Mesh(this.geometry(), this.material)
    const g = mesh.geometry
    const put = (n: string, a: ArrayLike<number>) => {
      const at = g.getAttribute(n) as THREE.BufferAttribute
      ;(at.array as Float32Array).set(a)
      at.needsUpdate = true
    }
    put('position', d.pos)
    put('normal', d.nor)
    put('aCol', d.col)
    put('aSpl', d.spl)
    g.boundingSphere!.center.set(size / 2, (d.min + d.max) / 2, size / 2)
    g.boundingSphere!.radius = Math.hypot(size * 0.7072, (d.max - d.min) / 2)
    mesh.position.set(t.x * size, 0, t.z * size)
    mesh.matrixAutoUpdate = false
    mesh.updateMatrix()
    mesh.updateMatrixWorld(true)
    mesh.receiveShadow = t.level < 2
    mesh.visible = false
    t.mesh = mesh
    this.group.add(mesh)
    this.dirty = true
  }

  private get(level: number, x: number, z: number, priority: number): Tile {
    const key = `t${level}:${x}:${z}`
    let t = this.tiles.get(key)
    if (!t) {
      t = { key, level, x, z, mesh: null, used: 0 }
      this.tiles.set(key, t)
    }
    t.used = this.frame
    if (!t.mesh && !this.worker.has(key)) {
      const tile = t
      this.worker.request<TileData>(key, { type: 'tile', level, x, z }, priority, (d) => {
        if (this.tiles.get(key) === tile) this.attach(tile, d)
      })
    }
    return t
  }

  private pick(level: number, x: number, z: number, cx: number, cz: number, out: Tile[]): boolean {
    const size = TILE_BASE << level
    const dx = Math.max(x * size - cx, 0, cx - (x + 1) * size)
    const dz = Math.max(z * size - cz, 0, cz - (z + 1) * size)
    const d = Math.hypot(dx, dz)
    if (d > this.viewDistance) return true
    if (level > 0 && d < size * SPLIT) {
      const mark = out.length
      let ok = true
      for (let k = 0; k < 4; k++) if (!this.pick(level - 1, x * 2 + (k & 1), z * 2 + (k >> 1), cx, cz, out)) ok = false
      if (ok) return true
      // children still on their way: keep showing the parent
      const parent = this.tiles.get(`t${level}:${x}:${z}`)
      if (parent?.mesh) {
        parent.used = this.frame
        out.length = mark
        out.push(parent)
        return true
      }
      return false
    }
    const t = this.get(level, x, z, d + level * 12)
    if (t.mesh) {
      out.push(t)
      return true
    }
    // zooming out: the finer tiles may still be around
    if (level > 0 && this.frame > 2) {
      const kids: Tile[] = []
      for (let k = 0; k < 4; k++) {
        const c = this.tiles.get(`t${level - 1}:${x * 2 + (k & 1)}:${z * 2 + (k >> 1)}`)
        if (!c?.mesh) return false
        kids.push(c)
      }
      for (const c of kids) {
        c.used = this.frame
        out.push(c)
      }
      return true
    }
    return false
  }

  update(cx: number, cz: number) {
    if (!this.dirty && Math.hypot(cx - this.lastX, cz - this.lastZ) < 8) return
    this.dirty = false
    this.lastX = cx
    this.lastZ = cz
    this.frame++
    const size = TILE_BASE << TOP
    const r = Math.ceil(this.viewDistance / size)
    const ix = Math.floor(cx / size)
    const iz = Math.floor(cz / size)
    const out: Tile[] = []
    let ok = true
    for (let z = iz - r; z <= iz + r; z++)
      for (let x = ix - r; x <= ix + r; x++) if (!this.pick(TOP, x, z, cx, cz, out)) ok = false
    this.ready = ok
    for (const t of this.visible) if (t.mesh) t.mesh.visible = false
    for (const t of out) t.mesh!.visible = true
    this.visible = out
    if (this.tiles.size > 420) this.evict()
  }

  private evict() {
    const old = [...this.tiles.values()].filter((t) => t.used < this.frame - 3 && !t.mesh?.visible).sort((a, b) => a.used - b.used)
    for (const t of old.slice(0, this.tiles.size - 320)) {
      this.tiles.delete(t.key)
      this.worker.cancel(t.key)
      if (t.mesh) {
        this.group.remove(t.mesh)
        this.pool.push(t.mesh)
        t.mesh = null
      }
    }
  }

  /** A new world: drop every tile and take requests to the new worker. */
  rebind(worker: WorldWorker) {
    for (const t of this.tiles.values()) {
      this.worker.cancel(t.key)
      if (t.mesh) {
        this.group.remove(t.mesh)
        t.mesh.visible = false
        this.pool.push(t.mesh)
      }
    }
    this.tiles.clear()
    this.visible = []
    this.worker = worker
    this.reset()
  }

  /** Forget the old place entirely (used when travelling to another biome). */
  reset() {
    this.dirty = true
    this.ready = false
  }

  get tileCount() {
    return this.visible.length
  }

  dispose() {
    for (const t of this.tiles.values()) t.mesh?.geometry.dispose()
    for (const m of this.pool) m.geometry.dispose()
    this.material.dispose()
    this.tiles.clear()
  }
}
