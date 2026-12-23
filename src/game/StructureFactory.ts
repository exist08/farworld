import * as THREE from 'three'
import { PROP, PROPS } from './kinds'

/*
 * Buildings and roadside objects, modelled in code. Every model faces -z (towards the road) with its origin on
 * the ground at its middle. Each vertex carries a colour and a material id the shader turns into wood, roof
 * tiles, lit windows, neon and so on. Unit-sized models (city blocks, wires, side streets) are stretched by
 * their instance scale; the shader works in metres so patterns never stretch with them.
 */

export const M = {
  plain: 0, wood: 1, tiles: 2, thatch: 3, facade: 4, shopfront: 5, sign: 6, lamp: 7, lattice: 8, plaster: 9,
  screen: 10, vend: 11, shoji: 12, asphalt: 13, glass: 14, flats: 15, metal: 16, stone: 17,
} as const

type C = [number, number, number]
const col = (r: number, g: number, b: number): C => [r, g, b]
const RED = col(0.72, 0.1, 0.03)
const BLACK = col(0.03, 0.03, 0.03)
const WOOD = col(0.17, 0.1, 0.055)
const DARKWOOD = col(0.08, 0.05, 0.03)
const PLASTER = col(0.78, 0.74, 0.64)
const TILE = col(0.13, 0.14, 0.15)
const STONE = col(0.42, 0.41, 0.38)
const CONCRETE = col(0.5, 0.49, 0.46)
const METAL = col(0.45, 0.46, 0.47)
const WHITE = col(0.85, 0.85, 0.83)
const PAPER = col(0.85, 0.8, 0.66)

class G {
  pos: number[] = []
  nor: number[] = []
  col: number[] = []
  uv: number[] = []
  mat: number[] = []
  bend: number[] = []
  idx: number[] = []
  /** material id and whether the instance tint applies */
  m = 0
  tint = 0
  bendOn = 0

  set(m: number, tint = 0) {
    this.m = m
    this.tint = tint
    return this
  }

  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: C, u: number, w: number) {
    this.pos.push(x, y, z)
    this.nor.push(nx, ny, nz)
    this.col.push(c[0], c[1], c[2])
    this.uv.push(u, w)
    this.mat.push(this.m, this.tint)
    this.bend.push(this.bendOn)
    return this.pos.length / 3 - 1
  }

  /** quad from four corners, counter-clockwise seen from outside; uv in metres unless given */
  quad(p: number[][], c: C, uvs?: number[][]) {
    const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]]
    const e2 = [p[3][0] - p[0][0], p[3][1] - p[0][1], p[3][2] - p[0][2]]
    let nx = e1[1] * e2[2] - e1[2] * e2[1]
    let ny = e1[2] * e2[0] - e1[0] * e2[2]
    let nz = e1[0] * e2[1] - e1[1] * e2[0]
    const l = Math.hypot(nx, ny, nz) || 1
    nx /= l
    ny /= l
    nz /= l
    const lu = Math.hypot(...e1)
    const lv = Math.hypot(...e2)
    const t = uvs ?? [[0, 0], [lu, 0], [lu, lv], [0, lv]]
    const b = p.map((q, i) => this.v(q[0], q[1], q[2], nx, ny, nz, c, t[i][0], t[i][1]))
    this.idx.push(b[0], b[1], b[2], b[0], b[2], b[3])
  }

  /** axis-aligned box. faces: skip the bottom by default */
  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, c: C, opts: { bottom?: boolean; top?: boolean } = {}) {
    const x0 = cx - w / 2
    const x1 = cx + w / 2
    const z0 = cz - d / 2
    const z1 = cz + d / 2
    const y1 = y0 + h
    this.quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], c) // front (-z)
    this.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], c) // back (+z)
    this.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], c) // left (-x)
    this.quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], c) // right (+x)
    if (opts.top !== false) this.quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], c)
    if (opts.bottom) this.quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], c)
  }

  /** upright cylinder, optionally tapered */
  cyl(x: number, y0: number, z: number, r0: number, r1: number, h: number, sides: number, c: C, cap = true) {
    const base = this.pos.length / 3
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2
      const cx = Math.cos(a)
      const sz = Math.sin(a)
      const u = (i / sides) * Math.PI * 2 * r0
      this.v(x + cx * r0, y0, z + sz * r0, cx, 0, sz, c, u, 0)
      this.v(x + cx * r1, y0 + h, z + sz * r1, cx, 0, sz, c, u, h)
    }
    for (let i = 0; i < sides; i++) {
      const a = base + i * 2
      this.idx.push(a, a + 1, a + 3, a, a + 3, a + 2)
    }
    if (cap) {
      const ctr = this.v(x, y0 + h, z, 0, 1, 0, c, 0, 0)
      const ring: number[] = []
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2
        ring.push(this.v(x + Math.cos(a) * r1, y0 + h, z + Math.sin(a) * r1, 0, 1, 0, c, 0, 0))
      }
      for (let i = 0; i < sides; i++) this.idx.push(ctr, ring[i + 1], ring[i])
    }
  }

  /** a beam between two points with a square section */
  beam(a: number[], b: number[], s: number, c: C) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const L = Math.hypot(...d)
    const t = d.map((q) => q / L)
    const up = Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]
    const r = [t[1] * up[2] - t[2] * up[1], t[2] * up[0] - t[0] * up[2], t[0] * up[1] - t[1] * up[0]]
    const rl = Math.hypot(...r)
    const R = r.map((q) => (q / rl) * s * 0.5)
    const U = [t[1] * R[2] - t[2] * R[1], t[2] * R[0] - t[0] * R[2], t[0] * R[1] - t[1] * R[0]]
    const corner = (p: number[], i: number, j: number) => [p[0] + R[0] * i + U[0] * j, p[1] + R[1] * i + U[1] * j, p[2] + R[2] * i + U[2] * j]
    const cs: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    for (let k = 0; k < 4; k++) {
      const [i0, j0] = cs[k]
      const [i1, j1] = cs[(k + 1) % 4]
      this.quad([corner(a, i0, j0), corner(a, i1, j1), corner(b, i1, j1), corner(b, i0, j0)], c)
    }
  }

  /**
   * Japanese hipped roof: rings from the eaves to the ridge with a concave sweep and corners that lift.
   * w, d: footprint at the eaves; h: height; lift: how far the corners turn up.
   */
  hip(cx: number, y: number, cz: number, w: number, d: number, h: number, lift: number, c: C, ridge = 0.25) {
    const rings = 5
    const R: number[][][] = []
    for (let k = 0; k <= rings; k++) {
      const t = k / rings
      // concave: falls fast near the ridge and flattens out towards the eaves
      const s = 1 - t
      const sx = (w / 2) * (ridge + (1 - ridge) * s) * (k === rings ? 1 : 1)
      const sz = (d / 2) * (ridge * (d < w ? 0.08 : 1) + (1 - ridge * (d < w ? 0.08 : 1)) * s)
      const yy = y + h * (1 - Math.pow(s, 1.7))
      const up = lift * Math.pow(s, 4)
      R.push([[cx - sx, yy + up, cz - sz], [cx + sx, yy + up, cz - sz], [cx + sx, yy + up, cz + sz], [cx - sx, yy + up, cz + sz]])
    }
    for (let k = 0; k < rings; k++)
      for (let e = 0; e < 4; e++) {
        const a = R[k][e]
        const b = R[k][(e + 1) % 4]
        const c2 = R[k + 1][(e + 1) % 4]
        const d2 = R[k + 1][e]
        const along = Math.hypot(b[0] - a[0], b[2] - a[2])
        const down = Math.hypot(d2[0] - a[0], d2[1] - a[1], d2[2] - a[2])
        this.quad([b, a, d2, c2], c, [[along, k * down], [0, k * down], [0, (k + 1) * down], [along, (k + 1) * down]])
      }
    // soffit under the eaves
    const r0 = R[0]
    this.quad([r0[0], r0[1], r0[2], r0[3]], [c[0] * 0.5, c[1] * 0.5, c[2] * 0.5])
    // ridge cap
    const top = R[rings]
    this.box((top[0][0] + top[1][0]) / 2, top[0][1] - 0.05, (top[0][2] + top[2][2]) / 2, Math.abs(top[1][0] - top[0][0]) + 0.3, 0.3, Math.max(0.3, Math.abs(top[2][2] - top[0][2]) + 0.1), [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8])
  }

  /** gabled roof with the ridge along x */
  gable(cx: number, y: number, cz: number, w: number, d: number, h: number, c: C, ends: C) {
    const x0 = cx - w / 2
    const x1 = cx + w / 2
    const z0 = cz - d / 2
    const z1 = cz + d / 2
    const s = Math.hypot(d / 2, h)
    this.quad([[x1, y, z0], [x0, y, z0], [x0, y + h, cz], [x1, y + h, cz]], c, [[0, 0], [w, 0], [w, s], [0, s]])
    this.quad([[x0, y, z1], [x1, y, z1], [x1, y + h, cz], [x0, y + h, cz]], c, [[0, 0], [w, 0], [w, s], [0, s]])
    this.quad([[x0, y, z1], [x0, y + h, cz], [x0, y + h, cz], [x0, y, z0]], ends)
    this.quad([[x1, y, z0], [x1, y + h, cz], [x1, y + h, cz], [x1, y, z1]], ends)
    this.box(cx, y + h - 0.12, cz, w + 0.1, 0.24, 0.3, [c[0] * 0.7, c[1] * 0.7, c[2] * 0.7])
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setAttribute('aUv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.mat, 2))
    g.setAttribute('aBend', new THREE.Float32BufferAttribute(this.bend, 1))
    g.setIndex(this.idx)
    g.computeBoundingBox()
    g.computeBoundingSphere()
    return g
  }
}

function torii(span: number, height: number, thick: number) {
  const g = new G()
  const x = span / 2
  const r = thick
  g.set(M.plain)
  for (const s of [-1, 1]) {
    g.cyl(s * x, -0.3, 0, r * 1.15, r * 1.15, 0.9, 12, BLACK, true)
    g.cyl(s * x, 0.6, 0, r, r * 0.9, height - 0.6, 12, RED, false)
  }
  // nuki: the tie beam through the pillars
  g.box(0, height * 0.72, 0, span + r * 5, r * 1.1, r * 0.8, RED)
  // gakuzuka: the post between the beams
  g.box(0, height * 0.72 + r * 0.5, 0, r * 1.2, height * 0.2, r * 0.6, RED)
  // kasagi: the top beam, lifting at the ends, black on top
  const L = span / 2 + r * 4.5
  const seg = 8
  for (let i = 0; i < seg; i++) {
    const a = -L + (2 * L * i) / seg
    const b = -L + (2 * L * (i + 1)) / seg
    const ya = height + 0.35 * r * 4 * Math.pow(Math.abs(a) / L, 2.2)
    const yb = height + 0.35 * r * 4 * Math.pow(Math.abs(b) / L, 2.2)
    g.quad([[b, yb, -r * 0.7], [a, ya, -r * 0.7], [a, ya + r * 1.0, -r * 0.7], [b, yb + r * 1.0, -r * 0.7]], RED)
    g.quad([[a, ya, r * 0.7], [b, yb, r * 0.7], [b, yb + r * 1.0, r * 0.7], [a, ya + r * 1.0, r * 0.7]], RED)
    g.quad([[a, ya, -r * 0.7], [b, yb, -r * 0.7], [b, yb, r * 0.7], [a, ya, r * 0.7]], RED)
    g.quad([[a, ya + r, r * 0.85], [b, yb + r, r * 0.85], [b, yb + r * 1.45, r * 0.85], [a, ya + r * 1.45, r * 0.85]], BLACK)
    g.quad([[b, yb + r, -r * 0.85], [a, ya + r, -r * 0.85], [a, ya + r * 1.45, -r * 0.85], [b, yb + r * 1.45, -r * 0.85]], BLACK)
    g.quad([[a, ya + r * 1.45, -r * 0.85], [a, ya + r * 1.45, r * 0.85], [b, yb + r * 1.45, r * 0.85], [b, yb + r * 1.45, -r * 0.85]], BLACK)
  }
  g.box(0, height - r * 0.2, 0, span + r * 3, r * 0.5, r * 1.3, RED)
  return g.build()
}

function toro() {
  const g = new G()
  g.set(M.stone)
  g.box(0, -0.2, 0, 0.75, 0.38, 0.75, STONE)
  g.cyl(0, 0.18, 0, 0.22, 0.18, 0.75, 10, STONE)
  g.box(0, 0.93, 0, 0.62, 0.16, 0.62, STONE)
  // the light box with its windows
  g.box(0, 1.09, 0, 0.42, 0.34, 0.42, STONE)
  g.set(M.lamp)
  for (const [x, z, w, d] of [[0, -0.215, 0.22, 0.01], [0, 0.215, 0.22, 0.01]]) g.box(x, 1.14, z, w, 0.2, d + 0.005, PAPER)
  g.set(M.stone)
  g.hip(0, 1.43, 0, 0.95, 0.95, 0.24, 0.1, STONE, 0.12)
  g.cyl(0, 1.66, 0, 0.07, 0.03, 0.2, 8, STONE)
  return g.build()
}

function hokora() {
  const g = new G()
  g.set(M.stone)
  g.box(0, -0.3, 0, 1.1, 0.7, 0.9, STONE)
  g.set(M.wood)
  g.box(0, 0.4, 0, 0.75, 0.65, 0.6, WOOD)
  g.set(M.plain)
  g.box(0, 0.5, -0.31, 0.5, 0.45, 0.02, DARKWOOD)
  g.set(M.wood)
  g.gable(0, 1.05, 0, 0.95, 0.9, 0.38, col(0.2, 0.12, 0.07), WOOD)
  g.set(M.plain)
  g.box(0, 0.98, -0.33, 0.8, 0.05, 0.05, WHITE)
  return g.build()
}

function shrine() {
  const g = new G()
  g.set(M.stone)
  g.box(0, -1, 0, 11.5, 1.6, 9.5, STONE)
  g.set(M.wood)
  // posts and walls on a raised floor
  g.box(0, 0.6, 0, 10.6, 0.35, 8.6, WOOD)
  for (const x of [-4.8, -2.4, 0, 2.4, 4.8]) for (const z of [-3.8, 3.8]) g.cyl(x, 0.95, z, 0.17, 0.17, 3.4, 8, RED, false)
  g.set(M.plaster)
  g.box(0, 0.95, 0.4, 9.4, 3.2, 7, PLASTER)
  g.set(M.lattice)
  g.box(0, 1.1, -3.1, 6, 2.5, 0.08, WOOD)
  g.set(M.wood)
  g.box(0, 4.3, 0, 10.4, 0.4, 8.4, RED)
  // steps up to the front
  g.set(M.stone)
  for (let k = 0; k < 4; k++) g.box(0, -0.3 + k * 0.25, -4.8 - (3 - k) * 0.35, 3.6, 0.25, 0.6, STONE)
  // the roof, the colour of old copper or cypress bark
  g.set(M.tiles, 1)
  g.hip(0, 4.6, 0, 14.5, 12, 3.4, 0.7, col(0.6, 0.62, 0.6), 0.34)
  // straw rope with paper streamers across the front
  g.set(M.plain)
  g.cyl(-2.6, 3.65, -3.95, 0.12, 0.12, 0.01, 6, col(0.6, 0.5, 0.3), false)
  g.box(0, 3.6, -3.95, 5.6, 0.22, 0.22, col(0.6, 0.5, 0.3))
  for (const x of [-1.8, -0.6, 0.6, 1.8]) g.box(x, 3.1, -3.98, 0.16, 0.48, 0.02, WHITE)
  return g.build()
}

function pagoda() {
  const g = new G()
  g.set(M.stone)
  g.box(0, -1.2, 0, 9, 2.1, 9, STONE)
  let y = 0.9
  for (let k = 0; k < 5; k++) {
    const s = 6.2 - k * 0.55
    const hh = k === 0 ? 3.4 : 2.6
    g.set(M.plaster)
    g.box(0, y, 0, s - 0.6, hh, s - 0.6, PLASTER)
    g.set(M.plain)
    for (const x of [-1, 1]) for (const z of [-1, 1]) g.box((x * (s - 0.6)) / 2, y, (z * (s - 0.6)) / 2, 0.32, hh, 0.32, RED)
    g.box(0, y, -(s - 0.6) / 2 - 0.02, (s - 0.6) * 0.34, hh * 0.78, 0.05, RED)
    g.box(0, y + hh - 0.5, 0, s - 0.2, 0.5, s - 0.2, RED)
    g.set(M.tiles, 1)
    g.hip(0, y + hh, 0, s + 3.4, s + 3.4, 1.2, 0.55, col(0.6, 0.62, 0.6), 0.55)
    y += hh + 1.15
  }
  // the spire: rings on a mast
  g.set(M.metal)
  g.cyl(0, y - 0.4, 0, 0.18, 0.12, 8.5, 8, col(0.25, 0.2, 0.12), true)
  for (let k = 0; k < 9; k++) g.cyl(0, y + 1 + k * 0.62, 0, 0.62 - k * 0.025, 0.62 - k * 0.025, 0.12, 12, col(0.3, 0.24, 0.14), true)
  g.cyl(0, y + 7.2, 0, 0.32, 0.1, 0.9, 8, col(0.35, 0.28, 0.16), true)
  return g.build()
}

function gate() {
  const g = new G()
  g.set(M.stone)
  g.box(0, -0.8, 0, 13, 1.1, 7, STONE)
  g.set(M.plain, 1)
  for (const x of [-5.2, -1.8, 1.8, 5.2]) for (const z of [-2.2, 2.2]) g.cyl(x, 0.3, z, 0.3, 0.3, 5.4, 10, RED, false)
  g.set(M.plaster)
  g.box(-3.5, 0.3, 0, 3.2, 4.2, 4.2, PLASTER)
  g.box(3.5, 0.3, 0, 3.2, 4.2, 4.2, PLASTER)
  g.set(M.plain, 1)
  g.box(0, 5.4, 0, 12, 0.6, 5.2, RED)
  g.set(M.tiles)
  g.hip(0, 6, 0, 13, 6.5, 1.3, 0.35, TILE, 0.5)
  g.set(M.plaster)
  g.box(0, 6.8, 0, 9, 2.3, 3.6, PLASTER)
  g.set(M.lattice)
  g.box(0, 7.1, -1.82, 7, 1.6, 0.06, WOOD)
  g.set(M.tiles)
  g.hip(0, 9.1, 0, 14.5, 9, 2.9, 0.65, TILE, 0.38)
  return g.build()
}

/** Kyoto townhouse, 6 m wide, 10 m deep. Lattice below, plaster and slatted windows above. */
function machiya() {
  const g = new G()
  g.set(M.stone)
  g.box(0, -1, 0, 6, 1.25, 10, col(0.3, 0.29, 0.27))
  g.set(M.lattice)
  g.box(0, 0.25, -4.9, 6, 2.75, 0.12, WOOD)
  g.set(M.wood)
  g.box(0, 0.25, 0.2, 5.9, 2.75, 9.6, WOOD)
  // entrance with an indigo curtain
  g.set(M.plain)
  g.box(-1.5, 2.1, -5.02, 1.3, 0.75, 0.03, col(0.04, 0.06, 0.16))
  g.set(M.tiles)
  // the little roof between the floors
  g.quad([[3.05, 3.0, -5.7], [-3.05, 3.0, -5.7], [-3.05, 3.4, -4.9], [3.05, 3.4, -4.9]], TILE, [[0, 0], [6.1, 0], [6.1, 0.9], [0, 0.9]])
  g.set(M.plaster, 1)
  g.box(0, 3.0, 0.15, 6, 3.0, 9.7, PLASTER)
  g.set(M.lattice)
  g.box(0, 3.7, -4.78, 3.6, 0.95, 0.1, DARKWOOD)
  g.set(M.wood)
  g.box(0, 5.85, 0.15, 6.05, 0.18, 9.75, DARKWOOD)
  g.set(M.tiles)
  g.gable(0, 6.0, 0, 6.3, 10.9, 1.7, TILE, PLASTER)
  return g.build()
}

/** Two-storey house with a hipped tile roof */
function house() {
  const g = new G()
  g.set(M.stone)
  g.box(0, -1, 0, 9.4, 1.4, 8.4, CONCRETE)
  g.set(M.plaster, 1)
  g.box(0, 0.4, 0, 9, 5.6, 8, PLASTER)
  g.set(M.shoji)
  for (const x of [-2.6, 0, 2.6]) g.box(x, 1.0, -4.03, 1.7, 1.7, 0.06, PAPER)
  for (const x of [-2.6, 2.6]) g.box(x, 3.6, -4.03, 1.5, 1.2, 0.06, PAPER)
  g.set(M.wood)
  g.box(0, 0.4, -4.05, 1.1, 2.1, 0.08, WOOD)
  g.set(M.tiles, 1)
  g.quad([[4.8, 2.8, -4.9], [-4.8, 2.8, -4.9], [-4.8, 3.2, -4.0], [4.8, 3.2, -4.0]], TILE, [[0, 0], [9.6, 0], [9.6, 1], [0, 1]])
  g.hip(0, 6.0, 0, 10.6, 9.6, 2.3, 0.18, col(0.8, 0.8, 0.8), 0.3)
  return g.build()
}

/** Old farmhouse with a steep thatched roof */
function farmhouse() {
  const g = new G()
  g.set(M.stone)
  g.box(0, -1, 0, 12.5, 1.4, 9.5, STONE)
  g.set(M.wood)
  g.box(0, 0.4, 0, 12, 3.3, 9, WOOD)
  g.set(M.plaster)
  for (const x of [-4, 4]) g.box(x, 1.2, -4.53, 2.6, 2, 0.06, PLASTER)
  g.set(M.shoji)
  g.box(0, 0.6, -4.53, 4.4, 2.2, 0.06, PAPER)
  g.set(M.wood)
  g.box(0, 0.4, -5.1, 12.4, 0.35, 1.2, DARKWOOD)
  g.set(M.thatch)
  g.hip(0, 3.4, 0, 14.6, 11.5, 6.6, 0.1, col(0.42, 0.34, 0.2), 0.42)
  g.set(M.tiles)
  g.box(0, 9.7, 0, 6.5, 0.5, 0.7, TILE)
  return g.build()
}

/** Storehouse: thick white walls, a black base, a tiled roof */
function kura() {
  const g = new G()
  g.set(M.stone)
  g.box(0, -1, 0, 6.6, 1.4, 5.6, STONE)
  g.set(M.plain)
  g.box(0, 0.4, 0, 6.2, 1.4, 5.2, col(0.06, 0.06, 0.07))
  g.set(M.plaster)
  g.box(0, 1.8, 0, 6.2, 3.6, 5.2, col(0.86, 0.85, 0.8))
  g.set(M.plain)
  g.box(0, 0.4, -2.65, 1.5, 2.4, 0.12, col(0.25, 0.2, 0.15))
  g.box(0, 4.0, -2.65, 1, 0.8, 0.12, col(0.08, 0.08, 0.08))
  g.set(M.tiles)
  g.gable(0, 5.4, 0, 7.4, 6.6, 1.8, TILE, col(0.86, 0.85, 0.8))
  return g.build()
}

function vending() {
  const g = new G()
  g.set(M.plain, 1)
  g.box(0, 0, 0.05, 1.0, 1.85, 0.7, WHITE)
  g.set(M.vend)
  g.quad([[0.45, 0.25, -0.31], [-0.45, 0.25, -0.31], [-0.45, 1.78, -0.31], [0.45, 1.78, -0.31]], WHITE, [[0, 0], [1, 0], [1, 1], [0, 1]])
  g.set(M.plain)
  g.box(0, 0.08, -0.32, 0.9, 0.12, 0.04, BLACK)
  return g.build()
}

function pole(transformer: boolean) {
  const g = new G()
  g.set(M.plain)
  g.cyl(0, -0.5, 0, 0.17, 0.12, 11.5, 10, CONCRETE, true)
  g.set(M.metal)
  for (const y of [9.6, 10.6]) {
    g.box(0, y, 0, 0.12, 0.1, 1.7, col(0.3, 0.3, 0.3))
    for (const z of [-0.75, 0, 0.75]) g.cyl(0, y + 0.1, z, 0.05, 0.04, 0.16, 6, WHITE, true)
  }
  if (transformer) g.cyl(0.38, 7.6, 0, 0.26, 0.26, 0.9, 10, col(0.5, 0.52, 0.5), true)
  g.set(M.plain)
  g.box(0, 2.4, 0, 0.36, 1.1, 0.36, col(0.7, 0.62, 0.12))
  return g.build()
}

/** three wires one unit long along +z, sagging; the shader lifts the far end by the instance variant */
function wire() {
  const g = new G()
  g.set(M.plain)
  g.bendOn = 1
  const n = 8
  for (const [y, z] of [[9.76, -0.75], [9.76, 0.75], [10.76, 0]] as [number, number][]) {
    for (let i = 0; i < n; i++) {
      const a = i / n
      const b = (i + 1) / n
      const sa = -0.45 * 4 * a * (1 - a)
      const sb = -0.45 * 4 * b * (1 - b)
      const w = 0.025
      g.quad([[z - w, y + sa, a], [z + w, y + sa, a], [z + w, y + sb, b], [z - w, y + sb, b]], BLACK)
      g.quad([[z - w, y + sa + 0.03, a], [z - w, y + sb + 0.03, b], [z + w, y + sb + 0.03, b], [z + w, y + sa + 0.03, a]], BLACK)
    }
  }
  return g.build()
}

function lamp() {
  const g = new G()
  g.set(M.metal)
  g.cyl(0, -0.3, 0, 0.1, 0.07, 7.3, 8, METAL, true)
  g.beam([0, 6.9, 0], [0, 7.2, -1.6], 0.09, METAL)
  g.box(0, 6.95, -1.7, 0.36, 0.18, 0.7, METAL)
  g.set(M.lamp)
  g.box(0, 6.92, -1.7, 0.3, 0.04, 0.6, col(1, 0.95, 0.85))
  return g.build()
}

function kyotoLamp() {
  const g = new G()
  g.set(M.wood)
  g.box(0, -0.2, 0, 0.16, 3.3, 0.16, DARKWOOD)
  g.box(0, 2.9, -0.2, 0.08, 0.08, 0.5, DARKWOOD)
  g.set(M.lamp)
  g.box(0, 2.35, -0.38, 0.34, 0.5, 0.34, PAPER)
  g.set(M.wood)
  g.hip(0, 2.85, -0.38, 0.5, 0.5, 0.15, 0.03, DARKWOOD, 0.1)
  return g.build()
}

function chochin() {
  const g = new G()
  g.set(M.lamp, 1)
  const n = 10
  for (let k = 0; k < 6; k++) {
    const a = k / 6
    const b = (k + 1) / 6
    const ra = 0.06 + 0.24 * Math.sin(Math.PI * (0.1 + 0.8 * a))
    const rb = 0.06 + 0.24 * Math.sin(Math.PI * (0.1 + 0.8 * b))
    g.cyl(0, -0.4 + a * 0.8, -0.3, ra, rb, 0.8 / 6, n, WHITE, false)
  }
  g.set(M.plain)
  g.cyl(0, 0.38, -0.3, 0.09, 0.09, 0.08, 8, BLACK, true)
  g.cyl(0, -0.46, -0.3, 0.09, 0.09, 0.08, 8, BLACK, true)
  g.box(0, 0.45, -0.15, 0.04, 0.04, 0.35, BLACK)
  return g.build()
}

/** blue direction sign on two posts, readable from -z */
function guide() {
  const g = new G()
  g.set(M.metal)
  for (const x of [-1.6, 1.6]) g.cyl(x, -0.3, 0.05, 0.08, 0.08, 4.6, 8, METAL, true)
  g.set(M.plain)
  g.box(0, 2.5, 0.06, 4.0, 2.0, 0.05, col(0.6, 0.6, 0.6))
  g.set(M.sign)
  g.quad([[2.0, 2.5, 0.03], [-2.0, 2.5, 0.03], [-2.0, 4.5, 0.03], [2.0, 4.5, 0.03]], WHITE, [[0, 0], [1, 0], [1, 1], [0, 1]])
  return g.build()
}

/** a small round or triangular sign on a post; the picture fills a quarter cell */
function smallSign() {
  const g = new G()
  g.set(M.metal)
  g.cyl(0, -0.3, 0.04, 0.04, 0.04, 2.9, 6, METAL, true)
  g.set(M.sign)
  g.quad([[0.33, 2.0, 0.0], [-0.33, 2.0, 0.0], [-0.33, 2.66, 0.0], [0.33, 2.66, 0.0]], WHITE, [[0, 0], [1, 0], [1, 1], [0, 1]])
  return g.build()
}

/** 6 m of railway: ballast, sleepers, two rails */
function track() {
  const g = new G()
  g.set(M.stone)
  g.quad([[-1.8, -1.0, -3.0], [-1.8, -1.0, 3.0], [-1.2, 0.25, 3.0], [-1.2, 0.25, -3.0]], col(0.33, 0.31, 0.28))
  g.quad([[1.8, -1.0, 3.0], [1.8, -1.0, -3.0], [1.2, 0.25, -3.0], [1.2, 0.25, 3.0]], col(0.33, 0.31, 0.28))
  g.quad([[-1.2, 0.25, -3.0], [-1.2, 0.25, 3.0], [1.2, 0.25, 3.0], [1.2, 0.25, -3.0]], col(0.36, 0.34, 0.31))
  g.set(M.wood)
  for (let k = 0; k < 10; k++) g.box(0, 0.25, -2.7 + k * 0.6, 2.0, 0.14, 0.22, col(0.18, 0.14, 0.1))
  g.set(M.metal)
  for (const x of [-0.53, 0.53]) g.box(x, 0.39, 0, 0.07, 0.14, 6.02, col(0.38, 0.34, 0.3))
  return g.build()
}

/** where the railway crosses the road: rails set in rubber panels, following the road's camber */
function deck() {
  const g = new G()
  const LATS = [-5.7, -4.45, -3.85, -1.92, 0, 1.92, 3.85, 4.45, 5.7]
  const LIFT = [-0.62, -0.03, 0, 0.037, 0.05, 0.037, 0, -0.03, -0.62]
  g.set(M.plain)
  for (let i = 0; i < LATS.length - 1; i++) {
    const a = LATS[i]
    const b = LATS[i + 1]
    const ya = LIFT[i] + 0.035
    const yb = LIFT[i + 1] + 0.035
    g.quad([[-1.5, ya, a], [-1.5, yb, b], [1.5, yb, b], [1.5, ya, a]], col(0.07, 0.07, 0.075))
    g.set(M.metal)
    for (const x of [-0.53, 0.53]) g.quad([[x - 0.035, ya + 0.008, a], [x - 0.035, yb + 0.008, b], [x + 0.035, yb + 0.008, b], [x + 0.035, ya + 0.008, a]], col(0.55, 0.52, 0.48))
    g.set(M.plain)
  }
  return g.build()
}

/** crossing signal: striped post, the X board, two red lamps, the barrier arm raised */
function signal() {
  const g = new G()
  for (let k = 0; k < 8; k++) {
    g.set(M.plain)
    g.cyl(0, -0.3 + k * 0.4, 0, 0.09, 0.09, 0.4, 8, k % 2 ? BLACK : col(0.75, 0.6, 0.02), false)
  }
  g.set(M.metal)
  g.cyl(0, 2.9, 0, 0.08, 0.08, 1.3, 8, METAL, true)
  g.set(M.sign)
  g.quad([[0.5, 3.1, -0.1], [-0.5, 3.1, -0.1], [-0.5, 3.75, -0.1], [0.5, 3.75, -0.1]], WHITE, [[0, 0], [1, 0], [1, 1], [0, 1]])
  g.set(M.plain)
  g.box(0, 2.55, -0.05, 0.9, 0.12, 0.12, BLACK)
  for (const x of [-0.42, 0.42]) {
    g.cyl(x, 2.32, -0.13, 0.16, 0.16, 0.36, 10, BLACK, true)
    g.set(M.lamp)
    g.box(x, 2.38, -0.31, 0.2, 0.2, 0.02, col(0.5, 0.03, 0.02))
    g.set(M.plain)
  }
  g.box(0.35, 0.6, 0.3, 0.5, 0.9, 0.4, col(0.7, 0.7, 0.68))
  for (let k = 0; k < 8; k++) g.box(0.6, 1.2 + k * 0.55, 0.3, 0.08, 0.55, 0.08, k % 2 ? BLACK : col(0.75, 0.6, 0.02))
  return g.build()
}

/** unit box city block, base at y 0: the shader paints shop fronts and windows in metres */
function block(mat: number) {
  const g = new G()
  g.set(mat, 1)
  g.box(0, 0, 0, 1, 1, 1, WHITE)
  return g.build()
}

function konbini() {
  const g = new G()
  g.set(M.plain)
  g.box(0, -0.4, 0, 12, 0.6, 15, CONCRETE)
  g.set(M.plaster)
  g.box(0, 0.2, 0.4, 12, 4.2, 14.2, col(0.78, 0.78, 0.76))
  g.set(M.shopfront)
  g.quad([[5.6, 0.25, -6.75], [-5.6, 0.25, -6.75], [-5.6, 2.9, -6.75], [5.6, 2.9, -6.75]], WHITE)
  // the stripes along the front take the chain's colour
  g.set(M.plain, 1)
  g.box(0, 3.0, -6.85, 12.1, 0.38, 0.12, WHITE)
  g.set(M.plain)
  g.box(0, 3.38, -6.85, 12.1, 0.2, 0.12, WHITE)
  g.set(M.sign)
  g.quad([[2.6, 3.62, -6.92], [-2.6, 3.62, -6.92], [-2.6, 4.32, -6.92], [2.6, 4.32, -6.92]], WHITE, [[0, 0], [1, 0], [1, 1], [0, 1]])
  g.set(M.plain)
  g.box(0, 4.4, 0.4, 12.2, 0.3, 14.4, CONCRETE)
  return g.build()
}

/** a vertical sign board, readable from both ends of the street; centred on its origin */
function neonV() {
  const g = new G()
  g.set(M.plain, 1)
  g.box(0, -2.3, 0, 0.98, 4.6, 0.22, WHITE)
  g.set(M.sign)
  g.quad([[0.45, -2.2, -0.115], [-0.45, -2.2, -0.115], [-0.45, 2.2, -0.115], [0.45, 2.2, -0.115]], WHITE, [[0, 0], [1, 0], [1, 1], [0, 1]])
  g.quad([[-0.45, -2.2, 0.115], [0.45, -2.2, 0.115], [0.45, 2.2, 0.115], [-0.45, 2.2, 0.115]], WHITE, [[0, 0], [1, 0], [1, 1], [0, 1]])
  g.set(M.metal)
  g.box(0.62, 1.6, 0, 0.3, 0.08, 0.08, METAL)
  g.box(0.62, -1.8, 0, 0.3, 0.08, 0.08, METAL)
  return g.build()
}

/** a board over a shop front, 4.2 m wide, base at its origin */
function neonH() {
  const g = new G()
  g.set(M.plain, 1)
  g.box(0, -0.05, 0.08, 4.3, 1.1, 0.16, WHITE)
  g.set(M.sign)
  g.quad([[2.08, 0.0, -0.005], [-2.08, 0.0, -0.005], [-2.08, 1.0, -0.005], [2.08, 1.0, -0.005]], WHITE, [[0, 0], [1, 0], [1, 1], [0, 1]])
  return g.build()
}

/** a big video screen on a frame, base at its origin */
function screen() {
  const g = new G()
  g.set(M.metal)
  g.box(0, 0, 0.3, 8.4, 5.4, 0.4, col(0.12, 0.12, 0.13))
  g.set(M.screen)
  g.quad([[4, 0.2, 0.08], [-4, 0.2, 0.08], [-4, 5.2, 0.08], [4, 5.2, 0.08]], WHITE, [[0, 0], [1, 0], [1, 1], [0, 1]])
  return g.build()
}

/** a side street running away from the road: unit wide along x, unit long along -z */
function street() {
  const g = new G()
  g.set(M.asphalt)
  g.quad([[-0.5, 0, 0], [0.5, 0, 0], [0.5, 0, -1], [-0.5, 0, -1]], WHITE, [[0, 0], [1, 0], [1, 1], [0, 1]])
  return g.build()
}

/** a plastered temple wall with a tiled coping, 10 m long */
function wall() {
  const g = new G()
  g.set(M.stone)
  g.box(0, -0.6, 0, 10, 1.0, 1.3, STONE)
  g.set(M.plaster, 1)
  g.box(0, 0.4, 0, 10, 2.4, 1.1, WHITE)
  g.set(M.plain)
  for (const y of [1.6, 1.85, 2.1, 2.35, 2.6].slice(0, 5)) g.box(0, y, -0.56, 10, 0.05, 0.02, col(0.9, 0.9, 0.88))
  g.set(M.tiles)
  g.gable(0, 2.8, 0, 10.2, 1.9, 0.5, TILE, TILE)
  return g.build()
}


/* ---- South Korea ---- */

const GIWA = col(0.15, 0.155, 0.16)
const HANJI = col(0.86, 0.82, 0.7)
const DANCHEONG_GREEN = col(0.1, 0.34, 0.28)
const DANCHEONG_RED = col(0.5, 0.1, 0.06)
const GRANITE = col(0.56, 0.54, 0.5)
const ONGGI = col(0.17, 0.09, 0.05)

/**
 * Hanok: a stone plinth, timber posts with white walls between, paper-screened doors, and a heavy tiled roof
 * whose eaves sweep up at the corners. Variant 1 is a temple hall, its eaves painted in dancheong colours.
 */
function hanok(temple: boolean) {
  const g = new G()
  const w = 12
  const d = 6.4
  g.set(M.stone)
  g.box(0, -1, 0, w + 1.2, 1.55, d + 1.2, GRANITE)
  g.set(M.plaster)
  g.box(0, 0.55, 0.2, w - 0.4, 2.75, d - 0.8, col(0.9, 0.89, 0.84))
  // posts and beams, the timber frame showing through the walls; the instance colour is the timber's
  g.set(M.wood, 1)
  const TIMBER = col(1, 1, 1)
  const posts = 5
  for (let i = 0; i < posts; i++) {
    const x = -w / 2 + 0.2 + (i * (w - 0.4)) / (posts - 1)
    g.box(x, 0.55, -d / 2 + 0.4, 0.26, 2.85, 0.26, TIMBER)
    g.box(x, 0.55, d / 2 - 0.1, 0.26, 2.85, 0.26, TIMBER)
  }
  g.box(0, 3.25, -d / 2 + 0.4, w, 0.3, 0.3, TIMBER)
  g.box(0, 1.05, -d / 2 + 0.36, w - 0.4, 0.14, 0.12, TIMBER)
  // paper doors between the posts, and a wooden veranda in front
  g.set(M.shoji)
  for (let i = 0; i < posts - 1; i++) {
    const x = -w / 2 + 0.2 + ((i + 0.5) * (w - 0.4)) / (posts - 1)
    if (i === 0 && !temple) continue
    g.box(x, 1.2, -d / 2 + 0.36, 2.3, 1.95, 0.06, HANJI)
  }
  g.set(M.wood)
  g.box(0, 0.4, -d / 2 - 0.25, w - 0.6, 0.16, 1.1, col(0.3, 0.2, 0.12))
  if (temple) {
    // painted brackets under the eaves
    g.set(M.plain)
    g.box(0, 3.55, -d / 2 + 0.3, w + 0.4, 0.5, 0.6, DANCHEONG_GREEN)
    g.box(0, 3.4, -d / 2 + 0.05, w + 0.2, 0.16, 0.1, DANCHEONG_RED)
  }
  g.set(M.tiles)
  g.hip(0, 3.6, 0, w + 3.4, d + 3.2, temple ? 3.4 : 2.8, temple ? 0.9 : 0.75, GIWA, 0.42)
  // the ridge, raised and curving up at both ends
  g.set(M.plain)
  g.box(0, 3.6 + (temple ? 3.4 : 2.8) - 0.05, 0, w * 0.6, 0.5, 0.5, col(0.1, 0.1, 0.11))
  for (const e of [-1, 1]) g.box((e * w * 0.6) / 2, 3.6 + (temple ? 3.4 : 2.8) + 0.25, 0, 0.5, 0.45, 0.45, col(0.1, 0.1, 0.11))
  return g.build()
}

/** a dry-stone wall topped with a strip of roof tiles, 10 m long */
function dolwall() {
  const g = new G()
  g.set(M.stone)
  g.box(0, -0.6, 0, 10, 2.35, 0.8, col(0.34, 0.3, 0.25))
  g.set(M.tiles)
  g.gable(0, 1.75, 0, 10.2, 1.3, 0.38, GIWA, GIWA)
  return g.build()
}

/** jeongja: an open pavilion on a stone base, four painted posts and a sweeping hipped roof */
function pavilion() {
  const g = new G()
  g.set(M.stone)
  g.box(0, -0.8, 0, 6.4, 1.4, 6.4, GRANITE)
  g.set(M.wood)
  g.box(0, 0.6, 0, 5.4, 0.25, 5.4, col(0.3, 0.2, 0.12))
  g.set(M.wood, 1)
  for (const x of [-2.4, 2.4]) for (const z of [-2.4, 2.4]) g.cyl(x, 0.6, z, 0.17, 0.15, 3.0, 8, col(1, 1, 1), false)
  g.set(M.plain)
  g.box(0, 3.3, 0, 5.6, 0.45, 5.6, DANCHEONG_GREEN, { top: false })
  g.box(0, 3.2, -2.82, 5.6, 0.12, 0.06, DANCHEONG_RED)
  g.set(M.tiles)
  g.hip(0, 3.7, 0, 8.6, 8.6, 2.6, 0.95, GIWA, 0.12)
  g.set(M.plain)
  g.cyl(0, 6.2, 0, 0.12, 0.05, 0.6, 6, col(0.1, 0.1, 0.11))
  return g.build()
}

/** iljumun: a temple's first gate, posts in one line under a deep, heavily bracketed roof */
function iljumun() {
  const g = new G()
  g.set(M.stone)
  for (const x of [-2.6, 2.6]) g.cyl(x, -0.4, 0, 0.55, 0.5, 0.8, 10, GRANITE)
  g.set(M.wood, 1)
  for (const x of [-2.6, 2.6]) g.cyl(x, 0.4, 0, 0.3, 0.28, 4.6, 12, col(0.5, 0.12, 0.08), false)
  g.box(0, 4.6, 0, 6.6, 0.45, 0.45, col(0.5, 0.12, 0.08))
  g.set(M.plain)
  g.box(0, 5.0, 0, 7.4, 0.9, 1.6, DANCHEONG_GREEN)
  g.box(0, 4.95, -0.82, 7.4, 0.16, 0.04, DANCHEONG_RED)
  // the name board
  g.box(0, 3.55, -0.3, 1.4, 0.9, 0.1, col(0.07, 0.07, 0.06))
  g.set(M.tiles)
  g.hip(0, 5.9, 0, 10.4, 4.6, 2.3, 0.9, GIWA, 0.5)
  return g.build()
}

/** a three-storey granite pagoda on a two-step base */
function stupa() {
  const g = new G()
  g.set(M.stone)
  g.box(0, -0.6, 0, 4.4, 1.2, 4.4, GRANITE)
  g.box(0, 0.6, 0, 3.4, 1.0, 3.4, GRANITE)
  g.box(0, 1.6, 0, 3.7, 0.18, 3.7, GRANITE)
  let y = 1.78
  let s = 1.5
  for (let k = 0; k < 3; k++) {
    const h = k === 0 ? 1.5 : 0.7
    g.box(0, y, 0, s, h, s, GRANITE)
    y += h
    g.box(0, y, 0, s * 2.05, 0.12, s * 2.05, GRANITE)
    g.box(0, y + 0.12, 0, s * 1.75, 0.16, s * 1.75, GRANITE)
    g.box(0, y + 0.28, 0, s * 1.3, 0.12, s * 1.3, GRANITE)
    y += 0.4
    s *= 0.86
  }
  g.cyl(0, y, 0, 0.14, 0.1, 1.5, 8, col(0.4, 0.39, 0.36))
  return g.build()
}

/** a country house: plain walls, a porch, and a painted metal roof (the instance colour) */
function tinHouse() {
  const g = new G()
  g.set(M.stone)
  g.box(0, -1, 0, 11.2, 1.4, 7.6, CONCRETE)
  g.set(M.plaster)
  g.box(0, 0.4, 0, 10.6, 2.9, 7, col(0.86, 0.84, 0.78))
  g.set(M.plain)
  for (const x of [-3.2, 0.6, 3.6]) g.box(x, 1.2, -3.53, 1.8, 1.3, 0.06, col(0.16, 0.2, 0.22))
  g.box(-1.4, 0.4, -3.53, 1.0, 2.1, 0.06, col(0.3, 0.26, 0.2))
  g.set(M.metal)
  g.box(-0.4, 3.0, -4.3, 4.8, 0.1, 1.7, col(0.6, 0.62, 0.62))
  g.set(M.metal, 1)
  g.gable(0, 3.3, 0, 11.8, 8.4, 1.9, col(0.9, 0.9, 0.9), col(0.86, 0.84, 0.78))
  return g.build()
}

/** a plastic greenhouse tunnel, 30 m long */
function vinyl() {
  const g = new G()
  const L = 30
  const R = 2.9
  const n = 9
  const film = col(0.82, 0.85, 0.83)
  g.set(M.plain)
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI
    const a1 = ((i + 1) / n) * Math.PI
    const p0 = [Math.cos(a0) * R, Math.sin(a0) * R * 1.05]
    const p1 = [Math.cos(a1) * R, Math.sin(a1) * R * 1.05]
    g.quad([[p0[0], p0[1], L / 2], [p1[0], p1[1], L / 2], [p1[0], p1[1], -L / 2], [p0[0], p0[1], -L / 2]], film)
  }
  // ends
  for (const e of [-1, 1]) {
    const z = (e * L) / 2
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI
      const a1 = ((i + 1) / n) * Math.PI
      const q0 = [Math.cos(a0) * R, z, Math.sin(a0) * R * 1.05]
      const q1 = [Math.cos(a1) * R, z, Math.sin(a1) * R * 1.05]
      if (e < 0) g.quad([[q0[0], q0[2], z], [q0[0], 0, z], [q1[0], 0, z], [q1[0], q1[2], z]], col(0.74, 0.77, 0.76))
      else g.quad([[q1[0], q1[2], z], [q1[0], 0, z], [q0[0], 0, z], [q0[0], q0[2], z]], col(0.74, 0.77, 0.76))
    }
  }
  // hoops
  g.set(M.metal)
  for (let k = 0; k <= 10; k++) {
    const z = -L / 2 + (k * L) / 10
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI
      const a1 = ((i + 1) / n) * Math.PI
      g.beam([Math.cos(a0) * (R + 0.03), Math.sin(a0) * (R + 0.03) * 1.05, z], [Math.cos(a1) * (R + 0.03), Math.sin(a1) * (R + 0.03) * 1.05, z], 0.06, col(0.5, 0.52, 0.52))
    }
  }
  return g.build()
}

/** jangdokdae: a stone platform crowded with glazed crocks of soy sauce, chilli paste and kimchi */
function pots() {
  const g = new G()
  g.set(M.stone)
  g.box(0, -0.5, 0, 4.2, 0.85, 2.6, GRANITE)
  let k = 0
  for (const z of [-0.75, 0.45]) for (let i = 0; i < 4; i++) {
    const x = -1.5 + i + (z > 0 ? 0.35 : 0)
    const s = 0.75 + 0.25 * ((k * 37) % 7) / 7
    k++
    g.set(M.plain, 1)
    const n = 10
    const prof = [[0.22, 0], [0.38, 0.18], [0.44, 0.42], [0.4, 0.66], [0.26, 0.8]]
    for (let j = 0; j < prof.length - 1; j++) g.cyl(x, 0.35 + prof[j][1] * s, z, prof[j][0] * s, prof[j + 1][0] * s, (prof[j + 1][1] - prof[j][1]) * s, n, ONGGI, false)
    g.cyl(x, 0.35 + 0.8 * s, z, 0.3 * s, 0.08 * s, 0.1 * s, n, ONGGI, true)
  }
  return g.build()
}

/** the big painted block number high on the end of an apartment tower, a 1 m square scaled by the instance */
function aptNo() {
  const g = new G()
  g.set(M.sign)
  g.quad([[0.5, -0.5, 0], [-0.5, -0.5, 0], [-0.5, 0.5, 0], [0.5, 0.5, 0]], WHITE, [[0, 0], [1, 0], [1, 1], [0, 1]])
  return g.build()
}

export function buildProps(): THREE.BufferGeometry[] {
  const g: THREE.BufferGeometry[] = new Array(PROPS)
  g[PROP.toriiS] = torii(3.4, 3.8, 0.2)
  g[PROP.toriiL] = torii(10.8, 5.6, 0.24)
  g[PROP.toro] = toro()
  g[PROP.hokora] = hokora()
  g[PROP.shrine] = shrine()
  g[PROP.pagoda] = pagoda()
  g[PROP.gate] = gate()
  g[PROP.machiya] = machiya()
  g[PROP.house] = house()
  g[PROP.farmhouse] = farmhouse()
  g[PROP.vending] = vending()
  g[PROP.pole] = pole(true)
  g[PROP.wire] = wire()
  g[PROP.lamp] = lamp()
  g[PROP.guide] = guide()
  g[PROP.sign] = smallSign()
  g[PROP.track] = track()
  g[PROP.signal] = signal()
  g[PROP.deck] = deck()
  g[PROP.shop] = block(M.facade)
  g[PROP.tower] = block(M.glass)
  g[PROP.flats] = block(M.flats)
  g[PROP.konbini] = konbini()
  g[PROP.neonV] = neonV()
  g[PROP.neonH] = neonH()
  g[PROP.screen] = screen()
  g[PROP.chochin] = chochin()
  g[PROP.street] = street()
  g[PROP.wall] = wall()
  g[PROP.kura] = kura()
  g[PROP.kyotoLamp] = kyotoLamp()
  g[PROP.hanok] = hanok(false)
  g[PROP.hall] = hanok(true)
  g[PROP.dolwall] = dolwall()
  g[PROP.pavilion] = pavilion()
  g[PROP.iljumun] = iljumun()
  g[PROP.stupa] = stupa()
  g[PROP.tinHouse] = tinHouse()
  g[PROP.vinyl] = vinyl()
  g[PROP.pots] = pots()
  g[PROP.apt] = block(M.flats)
  g[PROP.aptNo] = aptNo()
  return g
}

/**
 * Lights that glow at night, in each model's own space: x, y, z, size, r, g, b. A colour of -1 takes the
 * instance's tint instead.
 */
export const GLOWS: Partial<Record<number, number[][]>> = {
  [PROP.toro]: [[0, 1.24, 0, 0.9, 1, 0.72, 0.4]],
  [PROP.lamp]: [[0, 6.85, -1.7, 3, 1, 0.93, 0.8]],
  [PROP.kyotoLamp]: [[0, 2.6, -0.38, 1.6, 1, 0.75, 0.45]],
  [PROP.chochin]: [[0, 0, -0.3, 1.3, -1, -1, -1]],
  [PROP.neonV]: [[0, 1.2, 0, 1.8, -1, -1, -1], [0, -1.2, 0, 1.8, -1, -1, -1]],
  [PROP.neonH]: [[-1.2, 0.5, -0.1, 1.6, -1, -1, -1], [1.2, 0.5, -0.1, 1.6, -1, -1, -1]],
  [PROP.konbini]: [[-3, 1.6, -7.5, 4, 0.95, 0.97, 1], [3, 1.6, -7.5, 4, 0.95, 0.97, 1]],
  [PROP.vending]: [[0, 1.1, -0.5, 1.4, 0.9, 0.95, 1]],
  [PROP.screen]: [[0, 2.7, -0.4, 5, 0.7, 0.75, 1]],
}

/** Circles the car can hit, in model space: x, z, radius */
export const SOLID: Partial<Record<number, number[][]>> = {
  [PROP.toriiS]: [[-1.7, 0, 0.3], [1.7, 0, 0.3]],
  [PROP.toriiL]: [[-5.4, 0, 0.35], [5.4, 0, 0.35]],
  [PROP.toro]: [[0, 0, 0.45]],
  [PROP.hokora]: [[0, 0, 0.7]],
  [PROP.pole]: [[0, 0, 0.25]],
  [PROP.lamp]: [[0, 0, 0.18]],
  [PROP.kyotoLamp]: [[0, 0, 0.18]],
  [PROP.vending]: [[0, 0, 0.6]],
  [PROP.guide]: [[-1.6, 0, 0.15], [1.6, 0, 0.15]],
  [PROP.sign]: [[0, 0, 0.1]],
  [PROP.signal]: [[0, 0, 0.3]],
  [PROP.house]: [[-2.5, 0, 3.6], [2.5, 0, 3.6]],
  [PROP.farmhouse]: [[-3, 0, 4.2], [3, 0, 4.2]],
  [PROP.kura]: [[0, 0, 3]],
  [PROP.machiya]: [[0, -1.5, 3.4], [0, 2.5, 3.4]],
  [PROP.shrine]: [[-2.5, 0, 4.8], [2.5, 0, 4.8]],
  [PROP.pagoda]: [[0, 0, 4.4]],
  [PROP.gate]: [[-4, 0, 3], [4, 0, 3], [0, 0, 2]],
  [PROP.wall]: [[-3.5, 0, 0.8], [0, 0, 0.8], [3.5, 0, 0.8]],
  [PROP.hanok]: [[-3.5, 0, 4], [3.5, 0, 4]],
  [PROP.hall]: [[-3.5, 0, 4], [3.5, 0, 4]],
  [PROP.dolwall]: [[-3.5, 0, 0.6], [0, 0, 0.6], [3.5, 0, 0.6]],
  [PROP.pavilion]: [[0, 0, 3.4]],
  [PROP.iljumun]: [[-2.6, 0, 0.6], [2.6, 0, 0.6]],
  [PROP.stupa]: [[0, 0, 2.4]],
  [PROP.tinHouse]: [[-2.8, 0, 3.8], [2.8, 0, 3.8]],
  [PROP.vinyl]: [[0, -12, 3], [0, -6, 3], [0, 0, 3], [0, 6, 3], [0, 12, 3]],
  [PROP.pots]: [[0, 0, 2]],
}
