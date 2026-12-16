import { clamp, hash2, lerp, sstep } from '../core/noise'
import { DS } from './RoadPath'
import { TerrainField, type Surface } from './TerrainField'

/* Everything the worker turns into buffers: tile meshes, plant placement, grass. Pure functions of the seed. */

export const TILE_CELLS = 32
export const TILE_BASE = 64
export const TILE_VERTS = (TILE_CELLS + 1) ** 2 + (TILE_CELLS + 1) * 4
export const VEG_CELL = 64
export const VEG_STRIDE = 10
export const CLUMP_CELL = 256
export const CLUMP_STRIDE = 8
export const GRASS_CELL = 12
export const GRASS_STRIDE = 8
export const GRASS_MAX = 340

export const KIND = { oak: 0, maple: 1, birch: 2, spruce: 3, pine: 4, cactus: 5, bush: 6, fern: 7, dry: 8, rock: 9, slab: 10 } as const
export const TREE_KINDS = 5

type RGB = [number, number, number]
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const hex = (h: number): RGB => [lin(((h >> 16) & 255) / 255), lin(((h >> 8) & 255) / 255), lin((h & 255) / 255)]
const mix3 = (a: RGB, b: RGB, t: number, o: RGB) => {
  o[0] = a[0] + (b[0] - a[0]) * t
  o[1] = a[1] + (b[1] - a[1]) * t
  o[2] = a[2] + (b[2] - a[2]) * t
  return o
}

const GROUND: { a: RGB; b: RGB; c: RGB; rock: RGB }[] = [
  { a: hex(0x6b803a), b: hex(0x969c53), c: hex(0x50703a), rock: hex(0x7d786c) },
  { a: hex(0x59692f), b: hex(0x77673a), c: hex(0x4a5c2c), rock: hex(0x6b675d) },
  { a: hex(0x64763b), b: hex(0x86804b), c: hex(0x4d6234), rock: hex(0x77736d) },
  { a: hex(0xa39650), b: hex(0xc0ab62), c: hex(0x838b40), rock: hex(0x857c6a) },
  { a: hex(0xcf9f69), b: hex(0xdcb683), c: hex(0xb9814f), rock: hex(0xa65f3e) },
]
const FIELDS: RGB[] = [hex(0x61803a), hex(0x7f9147), hex(0x52753a), hex(0xa8a15c), hex(0x6f8a46), hex(0x8a9b52), hex(0x5f7636)]
const SAND = hex(0xb99a6b)
const GRAVEL = hex(0x7a7062)
const SNOWCAP = hex(0xe9eef4)
const CANOPY = [hex(0x3f5a22), hex(0x55592a), hex(0x2f4426), hex(0x5d6a2c), hex(0xb9814f)]

/** Tree cover in trees per square metre */
export function treeDensity(f: TerrainField, x: number, z: number, h: number, slope: number): number {
  const w = f.w
  const n = f.noise
  let d = 0
  if (w[0] > 0.01) d += w[0] * (0.00045 + 0.015 * sstep(0.3, 0.5, n.fbm(x / 430, z / 430, 2)))
  if (w[1] > 0.01) d += w[1] * 0.018 * sstep(-0.75, -0.2, n.fbm(x / 240 + 9, z / 240, 2))
  if (w[2] > 0.01) d += w[2] * (0.0015 + 0.017 * sstep(-0.12, 0.3, n.fbm(x / 330 + 4, z / 330, 3))) * (1 - sstep(120, 185, h))
  if (w[3] > 0.01) d += w[3] * (0.00022 + 0.009 * sstep(0.52, 0.66, n.fbm(x / 480, z / 480, 2)))
  return d * (1 - sstep(0.55, 0.85, slope)) * sstep(1.2, 2.6, h)
}

const VOR = 215
const vor = { e: 0, id: 0 }
function fieldCell(f: TerrainField, x: number, z: number) {
  const qx = x / VOR + 0.22 * f.noise.s2(x / 420, z / 420)
  const qz = z / VOR + 0.22 * f.noise.s2(x / 420 + 50, z / 420)
  const ix = Math.floor(qx)
  const iz = Math.floor(qz)
  let f1 = 9
  let f2 = 9
  for (let a = -1; a <= 1; a++)
    for (let b = -1; b <= 1; b++) {
      const dx = ix + a + 0.15 + 0.7 * hash2(ix + a, iz + b, 91) - qx
      const dz = iz + b + 0.15 + 0.7 * hash2(ix + a, iz + b, 92) - qz
      const d = Math.sqrt(dx * dx + dz * dz)
      if (d < f1) {
        f2 = f1
        f1 = d
        vor.id = hash2(ix + a, iz + b, 93)
      } else if (d < f2) f2 = d
    }
  vor.e = (f2 - f1) * VOR * 0.5
  return vor
}

const ca: RGB = [0, 0, 0]
const col: RGB = [0, 0, 0]
const splat = [0, 0, 0, 0]

/** Ground colour (linear) and material weights: rock, sand/dirt, leaf litter, tree canopy */
function shade(f: TerrainField, x: number, z: number, h: number, slope: number, dist: number, detail: boolean) {
  const n = f.noise
  const w = f.biomeAt(x, z)
  const n1 = n.s2(x / 150, z / 150)
  const n2 = n.s2(x / 37 + 8, z / 37)
  const n3 = detail ? n.s2(x / 9, z / 9 + 3) : 0
  const t1 = clamp(0.5 + 0.55 * n1 + 0.2 * n2, 0, 1)
  const t2 = clamp(0.35 + 0.5 * n2 + 0.3 * n3, 0, 1)
  const r: RGB = [0, 0, 0]
  let rockC0 = 0
  let rockC1 = 0
  let rockC2 = 0
  let rock = 0
  let sand = 0
  let litter = 0
  for (let b = 0; b < 5; b++) {
    const wb = w[b]
    if (wb < 0.01) continue
    const g = GROUND[b]
    mix3(g.a, g.b, t1, ca)
    mix3(ca, g.c, t2 * 0.6, ca)
    if (b === 0 || b === 3) {
      const v = fieldCell(f, x, z)
      const open = sstep(22, 48, dist) * (1 - sstep(0.3, 0.5, slope)) * (b === 0 ? 0.78 : 0.25)
      mix3(ca, FIELDS[Math.floor(v.id * FIELDS.length)], open, ca)
      if (b === 0) mix3(ca, CANOPY[0], open * (1 - sstep(2, 5, v.e)), ca)
    }
    r[0] += ca[0] * wb
    r[1] += ca[1] * wb
    r[2] += ca[2] * wb
    rockC0 += g.rock[0] * wb
    rockC1 += g.rock[1] * wb
    rockC2 += g.rock[2] * wb
    const lo = b === 2 ? 0.52 : b === 4 ? 0.36 : 0.74
    rock += wb * sstep(lo, lo + 0.22, slope + 0.12 * n2 + 0.06 * n3)
    if (b === 2) rock = Math.max(rock, wb * 0.8 * sstep(0.45, 0.75, n.s2(x / 46, z / 46 + 9)) * sstep(9, 16, dist))
    if (b === 4) sand += wb
    if (b === 1) litter += wb * clamp(0.62 + 0.45 * n2, 0, 1)
  }
  // strata on red desert cliffs
  if (w[4] > 0.05 && rock > 0.05) {
    const band = 0.5 + 0.5 * Math.sin(h * 0.75 + 1.6 * n1) * Math.sin(h * 0.23)
    const k = 1 + w[4] * (band - 0.5) * 0.55
    rockC0 *= k
    rockC1 *= k * 0.98
    rockC2 *= k * 0.95
  }
  // beaches
  const beach = (1 - sstep(0.9, 2.6, h + 0.5 * n2)) * (1 - w[4])
  mix3(r, SAND, beach, r)
  sand = Math.max(sand, beach)
  // gravel at the road edge
  const edge = (1 - sstep(4.7, 5.7 + 0.9 * n3, dist)) * (1 - w[4] * 0.6)
  mix3(r, GRAVEL, edge * 0.8, r)
  sand = Math.max(sand, edge * 0.75)
  litter *= 1 - edge
  // snow line
  const cap = w[2] * sstep(190, 240, h + 22 * n1) * (1 - sstep(0.8, 1.15, slope))
  mix3([rockC0, rockC1, rockC2], SNOWCAP, cap, ca)
  if (cap > 0) {
    mix3(r, SNOWCAP, cap, r)
    rock *= 1 - cap * 0.85
  }
  mix3(r, ca, rock, r)
  col[0] = r[0]
  col[1] = r[1]
  col[2] = r[2]
  const dens = dist > 14 ? treeDensity(f, x, z, h, slope) : 0
  const can = clamp(dens / 0.012, 0, 1)
  splat[0] = clamp(rock, 0, 1)
  splat[1] = clamp(sand, 0, 1) * (1 - splat[0])
  splat[2] = clamp(litter, 0, 1) * (1 - splat[0])
  splat[3] = can
}

const enc = (v: number) => clamp(Math.round(Math.sqrt(clamp(v, 0, 1)) * 255), 0, 255)

export interface TileData {
  pos: Float32Array
  nor: Int8Array
  col: Uint8Array
  spl: Uint8Array
  min: number
  max: number
}

export function buildTile(f: TerrainField, level: number, ix: number, iz: number): TileData {
  const size = TILE_BASE << level
  const C = TILE_CELLS
  const cell = size / C
  const W = C + 3
  const ox = ix * size
  const oz = iz * size
  const hs = new Float32Array(W * W)
  const ds = new Float32Array(W * W)
  const s: Surface = { h: 0, dist: 0, natural: 0 }
  for (let j = 0; j < W; j++)
    for (let i = 0; i < W; i++) {
      f.surface(ox + (i - 1) * cell, oz + (j - 1) * cell, cell, s)
      hs[j * W + i] = s.h
      ds[j * W + i] = s.dist
    }
  const pos = new Float32Array(TILE_VERTS * 3)
  const nor = new Int8Array(TILE_VERTS * 4)
  const cols = new Uint8Array(TILE_VERTS * 4)
  const spl = new Uint8Array(TILE_VERTS * 4)
  let min = 1e9
  let max = -1e9
  let v = 0
  for (let j = 0; j <= C; j++)
    for (let i = 0; i <= C; i++, v++) {
      const q = (j + 1) * W + i + 1
      const h = hs[q]
      const gx = (hs[q + 1] - hs[q - 1]) / (2 * cell)
      const gz = (hs[q + W] - hs[q - W]) / (2 * cell)
      const il = 1 / Math.sqrt(1 + gx * gx + gz * gz)
      pos[v * 3] = i * cell
      pos[v * 3 + 1] = h
      pos[v * 3 + 2] = j * cell
      nor[v * 4] = -gx * il * 127
      nor[v * 4 + 1] = il * 127
      nor[v * 4 + 2] = -gz * il * 127
      shade(f, ox + i * cell, oz + j * cell, h, Math.sqrt(gx * gx + gz * gz), ds[q], level < 2)
      // curvature darkening: hollows read as shaded, ridges catch light
      const ao = clamp(1 - (hs[q + 1] + hs[q - 1] + hs[q + W] + hs[q - W] - 4 * h) / (cell * 2.2), 0.72, 1.14)
      cols[v * 4] = enc(col[0] * ao)
      cols[v * 4 + 1] = enc(col[1] * ao)
      cols[v * 4 + 2] = enc(col[2] * ao)
      cols[v * 4 + 3] = 255
      for (let k = 0; k < 4; k++) spl[v * 4 + k] = Math.round(splat[k] * 255)
      if (h < min) min = h
      if (h > max) max = h
    }
  // skirts hide the hairline cracks between levels of detail
  const drop = cell * 1.4 + 1.5
  const R = C + 1
  const copy = (src: number) => {
    pos[v * 3] = pos[src * 3]
    pos[v * 3 + 1] = pos[src * 3 + 1] - drop
    pos[v * 3 + 2] = pos[src * 3 + 2]
    for (let k = 0; k < 4; k++) {
      nor[v * 4 + k] = nor[src * 4 + k]
      cols[v * 4 + k] = cols[src * 4 + k]
      spl[v * 4 + k] = spl[src * 4 + k]
    }
    v++
  }
  for (let i = 0; i < R; i++) copy(i)
  for (let i = 0; i < R; i++) copy(C * R + i)
  for (let j = 0; j < R; j++) copy(j * R)
  for (let j = 0; j < R; j++) copy(j * R + C)
  return { pos, nor, col: cols, spl, min: min - drop, max }
}

export function tileIndex(): Uint16Array {
  const C = TILE_CELLS
  const R = C + 1
  const idx: number[] = []
  for (let j = 0; j < C; j++)
    for (let i = 0; i < C; i++) {
      const a = j * R + i
      const b = a + 1
      const c = a + R
      const d = c + 1
      if ((i + j) & 1) idx.push(a, c, b, b, c, d)
      else idx.push(a, c, d, a, d, b)
    }
  const base = R * R
  const strip = (off: number, src: (k: number) => number, flip: boolean) => {
    for (let k = 0; k < C; k++) {
      const a = src(k)
      const b = src(k + 1)
      const c = base + off + k
      const d = c + 1
      if (flip) idx.push(a, c, b, b, c, d)
      else idx.push(a, b, c, b, d, c)
    }
  }
  strip(0, (k) => k, false)
  strip(R, (k) => C * R + k, true)
  strip(R * 2, (k) => k * R, true)
  strip(R * 3, (k) => k * R + C, false)
  return new Uint16Array(idx)
}

/* ------------------------------------------------------------------ plants */

const GREENS = [hex(0x5c7833), hex(0x6b8338), hex(0x4c6a2f), hex(0x76893f), hex(0x47622b)]
const BIRCH = [hex(0x7a9440), hex(0x879842), hex(0x6a8839)]
const CONIFER = [hex(0x4f7342), hex(0x46683e), hex(0x5b7a4a), hex(0x52703a)]
const AUTUMN = [hex(0xc65a1f), hex(0xb63d1c), hex(0xd98a26), hex(0xd9a63a), hex(0x9c3a1c)]
const FERN_A = [hex(0xa9622a), hex(0x8f7a34), hex(0x7a8a3a)]

function slopeAt(f: TerrainField, x: number, z: number, h: number) {
  const a = f.natural(x + 3, z) - f.natural(x - 3, z)
  const b = f.natural(x, z + 3) - f.natural(x, z - 3)
  void h
  return Math.sqrt(a * a + b * b) / 6
}

/** Records: kind, x, y, z (x/z relative to the cell corner), scale, rotation, r, g, b, priority */
export function buildVegetation(f: TerrainField, cx: number, cz: number): Float32Array {
  const out: number[] = []
  const ox = cx * VEG_CELL
  const oz = cz * VEG_CELL
  const n = f.noise
  const s: Surface = { h: 0, dist: 0, natural: 0 }
  const tint: RGB = [0, 0, 0]
  const put = (kind: number, x: number, y: number, z: number, scale: number, rot: number, c: RGB, v: number, prio: number) =>
    out.push(kind, x - ox, y, z - oz, scale, rot, c[0] * v, c[1] * v, c[2] * v, prio)
  // quick reject: the whole cell is lake
  const G = 10
  const g = VEG_CELL / G
  for (let j = 0; j < G; j++)
    for (let i = 0; i < G; i++) {
      const gi = cx * G + i
      const gj = cz * G + j
      const x = ox + (i + 0.12 + 0.76 * hash2(gi, gj, 1)) * g
      const z = oz + (j + 0.12 + 0.76 * hash2(gi, gj, 2)) * g
      const r = hash2(gi, gj, 3)
      const hit = f.path.locate(x, z, f.hit)
      const dist = Math.abs(hit.lat)
      if (dist < 8.4) continue
      const nat = f.natural(x, z)
      if (nat < 1.2 && dist > 60) continue
      const w = f.w
      const wc = w[0]
      const wf = w[1]
      const wm = w[2]
      const wg = w[3]
      const wd = w[4]
      let d = treeDensity(f, x, z, nat, dist < 30 ? 0.1 : slopeAt(f, x, z, nat))
      f.biomeAt(x, z)
      let lone = false
      // avenues along the road
      if (dist < 14.5 && dist > 8.4) {
        const run = Math.floor((hit.i * DS) / 170)
        const a = hash2(run, hit.lat > 0 ? 1 : 2, f.seed + 77)
        if (a < 0.42 * (wc + wf) + 0.12 * (wg + wm)) {
          d = Math.max(d, 0.013)
          lone = true
        }
      }
      // hedgerows between fields
      if (wc > 0.4 && dist > 26) {
        const v = fieldCell(f, x, z)
        if (v.e < 3.4) d = Math.max(d, 0.008 + 0.02 * sstep(0.35, 0.8, hash2(Math.floor(x / 60), Math.floor(z / 60), 8)))
      }
      if (r < d * g * g) {
        const r2 = hash2(gi, gj, 4)
        const r3 = hash2(gi, gj, 5)
        const r4 = hash2(gi, gj, 6)
        f.surface(x, z, 2, s)
        if (s.h < 1.4) continue
        const patch = n.s2(x / 170, z / 170)
        let kind: number
        let pal: RGB[]
        let scale = 0.78 + 0.5 * r3
        if (wm > 0.5 || (wf > 0.3 && patch > 0.28 && !lone)) {
          kind = r2 < (wm > 0.5 ? 0.78 : 0.6) ? KIND.spruce : KIND.pine
          pal = CONIFER
        } else if (wc > 0.4 && patch > 0.5 && !lone) {
          kind = KIND.spruce
          pal = CONIFER
        } else {
          kind = r2 < 0.42 ? KIND.oak : r2 < 0.72 ? KIND.maple : KIND.birch
          pal = kind === KIND.birch ? BIRCH : GREENS
          if (lone && hash2(Math.floor((hit.i * DS) / 170), 3, f.seed) < 0.3) {
            kind = KIND.birch
            pal = BIRCH
          }
          if (wf > 0.35) {
            const season = n.s2(x / 620 + 3, z / 620) + 0.34
            if (hash2(gi, gj, 7) < season * 1.3) pal = AUTUMN
          }
        }
        const c = pal[Math.floor(r4 * pal.length)]
        mix3(c, pal[0], 0.35, tint)
        if (lone) scale *= 1.1
        put(kind, x, s.h - 0.15, z, scale, r4 * 6.283, tint, 0.82 + 0.36 * hash2(gi, gj, 9), r3 * 0.5 + r2 * 0.5)
      } else if (wd > 0.3 && r > 0.965 && dist > 10) {
        f.surface(x, z, 2, s)
        put(KIND.cactus, x, s.h - 0.1, z, 0.7 + 0.7 * hash2(gi, gj, 5), r * 900, [1, 1, 1], 0.85 + 0.3 * hash2(gi, gj, 9), 0.1)
      }
    }
  const H = 13
  const q = VEG_CELL / H
  for (let j = 0; j < H; j++)
    for (let i = 0; i < H; i++) {
      const gi = cx * H + i
      const gj = cz * H + j
      const x = ox + (i + hash2(gi, gj, 31)) * q
      const z = oz + (j + hash2(gi, gj, 32)) * q
      const r = hash2(gi, gj, 33)
      const hit = f.path.locate(x, z, f.hit)
      const dist = Math.abs(hit.lat)
      if (dist < 6.6) continue
      const w = f.biomeAt(x, z)
      const verge = 1 - sstep(8, 24, dist)
      const pBush = w[0] * (0.035 + 0.1 * verge) + w[1] * (0.07 + 0.12 * verge) + w[2] * 0.035 + w[3] * 0.022
      const pFern = w[1] * 0.2 + w[0] * 0.05 * verge + w[2] * 0.03
      const pDry = w[4] * 0.2 + w[3] * 0.012
      const pRock = w[2] * 0.075 + w[4] * 0.05 + w[0] * 0.006 + w[1] * 0.02 + w[3] * 0.006
      let hedge = 0
      if (w[0] > 0.4 && dist > 24) hedge = fieldCell(f, x, z).e < 2.6 ? 0.9 : 0
      const total = pBush + pFern + pDry + pRock + hedge
      if (r > total) continue
      f.surface(x, z, 2, s)
      if (s.h < 1.0) continue
      const r2 = hash2(gi, gj, 34)
      const r3 = hash2(gi, gj, 35)
      const v = 0.8 + 0.4 * hash2(gi, gj, 36)
      let a = r
      if (a < pRock) {
        const big = r2 * r2 * r2
        const t = w[4] > 0.5 ? hex(0xb06a45) : hex(0x8b867b)
        put(r3 < 0.6 ? KIND.rock : KIND.slab, x, s.h - 0.12, z, 0.35 + 2.1 * big * sstep(8, 18, dist) + 0.3 * r3, r3 * 40, t, v, big > 0.4 ? 0 : 0.6)
        continue
      }
      a -= pRock
      if (a < pDry) {
        put(KIND.dry, x, s.h - 0.05, z, 0.6 + 0.8 * r2, r3 * 40, hex(0xa98e5c), v, 0.6)
        continue
      }
      a -= pDry
      if (a < pFern) {
        const c = w[1] > 0.4 && n.s2(x / 620 + 3, z / 620) > -0.15 ? FERN_A[Math.floor(r3 * 3)] : GREENS[Math.floor(r3 * 5)]
        put(KIND.fern, x, s.h - 0.05, z, 0.7 + 0.6 * r2, r3 * 40, c, v, 0.7)
        continue
      }
      const c = w[1] > 0.5 && r3 < 0.4 ? AUTUMN[Math.floor(r2 * 5)] : GREENS[Math.floor(r3 * 5)]
      put(KIND.bush, x, s.h - 0.1, z, 0.6 + 0.8 * r2, r3 * 40, c, v * 0.9, 0.5)
    }
  return new Float32Array(out)
}

/** Whole groups of trees for the far distance: x, y, z, size, cell (0 broadleaf, 1 conifer), r, g, b */
export function buildClumps(f: TerrainField, cx: number, cz: number): Float32Array {
  const out: number[] = []
  const G = 8
  const g = CLUMP_CELL / G
  const ox = cx * CLUMP_CELL
  const oz = cz * CLUMP_CELL
  for (let j = 0; j < G; j++)
    for (let i = 0; i < G; i++) {
      const gi = cx * G + i
      const gj = cz * G + j
      const x = ox + (i + hash2(gi, gj, 61)) * g
      const z = oz + (j + hash2(gi, gj, 62)) * g
      const h = f.natural(x, z)
      if (h < 2 || Math.abs(x - f.path.centre(-z)) < 60) continue
      const w = f.w
      const conifer = w[2] > 0.5 || (w[1] > 0.3 && f.noise.s2(x / 170, z / 170) > 0.28)
      const wa = w[1]
      const d = treeDensity(f, x, z, h, slopeAt(f, x, z, h))
      const r = hash2(gi, gj, 63)
      if (r > d * 85) continue
      const r2 = hash2(gi, gj, 64)
      const autumn = wa > 0.35 && !conifer && r2 < (f.noise.s2(x / 620 + 3, z / 620) + 0.34) * 1.3
      const pal = conifer ? CONIFER : autumn ? AUTUMN : GREENS
      const c = pal[Math.floor(r2 * pal.length * 0.999)]
      const v = 0.8 + 0.3 * hash2(gi, gj, 65)
      out.push(x - ox, h - 1, z - oz, 0.8 + 0.5 * r, conifer ? 1 : 0, c[0] * v, c[1] * v, c[2] * v)
    }
  return new Float32Array(out)
}

/** Records: x, y, z (x/z relative to the cell corner), rotation, r, g, b, size + 10 * atlas cell. Densest first. */
export function buildGrass(f: TerrainField, cx: number, cz: number): Float32Array {
  const ox = cx * GRASS_CELL
  const oz = cz * GRASS_CELL
  const S = 6
  const K = S + 1
  const c = GRASS_CELL / S
  const hs: number[] = []
  const ds: number[] = []
  const cs: number[] = []
  const gs: number[] = []
  const s: Surface = { h: 0, dist: 0, natural: 0 }
  let any = false
  for (let j = 0; j < K; j++)
    for (let i = 0; i < K; i++) {
      const x = ox + i * c
      const z = oz + j * c
      f.surface(x, z, 2, s)
      hs.push(s.h)
      ds.push(s.dist)
      const nat = s.natural
      shade(f, x, z, s.h, 0.2, Math.max(s.dist, 9), true)
      void nat
      cs.push(col[0], col[1], col[2])
      const w = f.w
      const lush = w[0] + 0.5 * w[1] + 0.9 * w[2] + 1.15 * w[3] + 0.05 * w[4]
      const k = lush * (1 - 0.9 * splat[0]) * sstep(1.2, 2.4, s.h)
      gs.push(k)
      if (k > 0.02 && s.dist > 4.6) any = true
    }
  if (!any) return new Float32Array(0)
  const w = f.biomeAt(ox + 6, oz + 6)
  const tall = w[0] * 1 + w[1] * 0.75 + w[2] * 0.85 + w[3] * 1.35 + w[4] * 0.6
  const seedy = w[3] * 0.65 + w[0] * 0.22 + w[2] * 0.25
  const flower = w[0] * 0.05 + w[1] * 0.012 + w[2] * 0.02 + w[3] * 0.012
  const out: number[] = []
  for (let k = 0; k < GRASS_MAX; k++) {
    const a = hash2(cx * 5 + 1, k, cz * 3 + 11)
    const b = hash2(cz * 5 + 2, k, cx * 3 + 12)
    const fx = a * S
    const fz = b * S
    const i = Math.min(S - 1, Math.floor(fx))
    const j = Math.min(S - 1, Math.floor(fz))
    const u = fx - i
    const v = fz - j
    const q = j * K + i
    const bl = (A: number[], m = 1, o = 0) =>
      lerp(lerp(A[q * m + o], A[(q + 1) * m + o], u), lerp(A[(q + K) * m + o], A[(q + K + 1) * m + o], u), v)
    const dist = bl(ds)
    const r1 = hash2(cx, k, cz + 21)
    const r2 = hash2(cz, k, cx + 22)
    if (dist < 4.62 + r1 * 0.7) continue
    const verge = 1 - sstep(5.5, 10, dist)
    if (r2 > bl(gs) * (0.86 + 0.4 * verge)) continue
    const nn = 0.75 + 0.5 * r1
    let cell = r1 < seedy ? 1 : 0
    const fl = hash2(k, cx * 31 + cz, 23)
    if (fl < flower * (1 + 2.2 * verge)) cell = hash2(Math.floor(ox / 48), Math.floor(oz / 48), 24) < 0.6 ? 2 : 3
    const size = tall * nn * (0.5 + 0.58 * sstep(4.8, 9, dist)) * (cell >= 2 ? 1.0 : 1)
    const lum = 0.86 + 0.34 * hash2(k, cz * 17 + cx, 25)
    out.push(a * GRASS_CELL, bl(hs) - 0.04, b * GRASS_CELL, r2 * 41, bl(cs, 3, 0) * lum, bl(cs, 3, 1) * lum, bl(cs, 3, 2) * lum, clamp(size, 0.2, 2) + 10 * cell)
  }
  return new Float32Array(out)
}
