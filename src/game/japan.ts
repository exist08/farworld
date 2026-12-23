import type { Season } from '../config/biomes'
import { clamp, hash2, lerp, sstep } from '../core/noise'
import { J, KIND } from './kinds'
import { GRASS_CELL, GRASS_MAX, VEG_CELL, fieldCell, hex, mix3, slopeAt, type RGB } from './landshared'
import { RUN, cityStreetAt, crossingAt, townLots } from './plan'
import { DS } from './RoadPath'
import type { Surface, TerrainField } from './TerrainField'

/*
 * Japan's ground colours and plants. Same record formats as Farworld's landscape, different rules:
 * the seasons change the palette, and the planner decides what lines the road.
 */

const SEASON_IX: Record<Season, number> = { spring: 0, summer: 1, autumn: 2, winter: 3 }
const SHIFT: [RGB, number][] = [[hex(0x9cbf48), 0.28], [hex(0x4c7a2a), 0.18], [hex(0xa38a48), 0.42], [hex(0x8f7f62), 0.72]]

interface Ground {
  a: RGB
  b: RGB
  c: RGB
  rock: RGB
}
const BASE: [number, number, number, number][] = [
  [0x6e8a3c, 0x8fa04e, 0x587a38, 0x7b776c], // sakura
  [0x657f3a, 0x86934c, 0x4f6c34, 0x55504c], // fuji, dark volcanic rock
  [0x5b6e30, 0x77703a, 0x4a5e2c, 0x6d6a60], // bamboo
  [0x76834a, 0x958d62, 0x627442, 0x86827a], // kyoto
  [0x6f7854, 0x8a8a6c, 0x5f6a46, 0x8a8884], // tokyo
  [0x6a8a3a, 0x8ea252, 0x557a36, 0x7a7568], // satoyama
]
/** Korea's mountains are granite, not volcanic */
const BASE_K = BASE.map((g, i) => (i === 1 ? ([0x5f7a36, 0x7f8c48, 0x4c6630, 0x9c978c] as [number, number, number, number]) : g))
const ground = (base: [number, number, number, number][]): Ground[][] => base.map((g) =>
  [0, 1, 2, 3].map((s) => {
    const [t, k] = SHIFT[s]
    const sh = (h: number) => mix3(hex(h), t, k, [0, 0, 0])
    return { a: sh(g[0]), b: sh(g[1]), c: sh(g[2]), rock: hex(g[3]) }
  }),
)
const GROUND = ground(BASE)
const GROUND_K = ground(BASE_K)
const PADDY: RGB[][] = [
  [hex(0x8b9ea3), hex(0x93ad57), hex(0x7a6a50)],
  [hex(0x5b972c), hex(0x67a133), hex(0x4f8a28)],
  [hex(0xc9a43c), hex(0xb7983f), hex(0x9a8a50)],
  [hex(0x8b7b5a), hex(0x7d6e52), hex(0x96886a)],
]
const LEVEE: RGB[] = [hex(0x7f9a44), hex(0x5f8634), hex(0x96874c), hex(0x8a7c60)]
const URBAN: RGB[] = [hex(0x7d7b77), hex(0x6a6966), hex(0x8f8a80), hex(0x5d5c5b), hex(0x9a958c)]
const ROOFS: RGB[] = [hex(0x4e5054), hex(0x5d5a56), hex(0x464849), hex(0x6a6258)]
const GRAVEL_J = hex(0x8a8274)
const TOWN_EARTH = hex(0xa09378)
const SAND = hex(0xb99a6b)
const SNOWCAP = hex(0xe9eef4)
const PETALS = hex(0xe9c6d1)

const ca: RGB = [0, 0, 0]

/** Natural tree cover outside Farworld, trees per square metre */
export function treeDensityJ(f: TerrainField, x: number, z: number, h: number, slope: number, dist: number): number {
  const n = f.noise
  const w = f.biomeAt(x, z)
  let d = 0
  if (w[J.sakura] > 0.01) d += w[J.sakura] * (0.0025 + 0.013 * sstep(0.2, 0.5, n.fbm(x / 380, z / 380, 2)))
  // open meadows by the road so the mountain shows, woods further back
  if (w[J.fuji] > 0.01) {
    // Korea's mountains are wooded to the top, right down to the road
    if (f.korea) d += w[J.fuji] * (0.006 + 0.014 * sstep(-0.2, 0.3, n.fbm(x / 420 + 3, z / 420, 2)))
    else d += w[J.fuji] * (0.0006 + 0.013 * sstep(0.22, 0.5, n.fbm(x / 420 + 3, z / 420, 2))) * (1 - sstep(140, 200, h)) * (0.25 + 0.75 * sstep(50, 140, dist))
  }
  if (w[J.bamboo] > 0.01) d += w[J.bamboo] * 0.019 * (0.6 + 0.4 * sstep(-0.5, 0, n.fbm(x / 300, z / 300, 2)))
  if (w[J.kyoto] > 0.01) d += w[J.kyoto] * 0.014 * sstep(-0.1, 0.3, n.fbm(x / 300 + 5, z / 300, 2)) * sstep(110, 240, dist)
  if (w[J.tokyo] > 0.01) d += w[J.tokyo] * 0.008 * sstep(0.42, 0.58, n.fbm(x / 500, z / 500, 2)) * sstep(260, 520, dist)
  if (w[J.satoyama] > 0.01) d += w[J.satoyama] * (0.003 + 0.017 * sstep(0.1, 0.4, n.fbm(x / 350 + 7, z / 350, 2))) * (0.15 + 0.85 * sstep(110, 260, dist))
  return d * (1 - sstep(0.55, 0.85, slope)) * sstep(1.2, 2.6, h)
}

/** 0..1, how much of the ground near the road is paved over */
export function pavedJ(w: Float64Array, dist: number, wobble: number) {
  const city = w[J.tokyo] * (1 - sstep(70, 140, dist + 30 * wobble))
  const town = w[J.kyoto] * (1 - sstep(24, 40, dist + 8 * wobble))
  return clamp(city + town, 0, 1)
}

/** Ground colour and splat for Japan. Writes into the caller's col and splat. */
export function shadeJ(f: TerrainField, x: number, z: number, h: number, slope: number, dist: number, detail: boolean, col: RGB, splat: number[]) {
  const n = f.noise
  const w = f.biomeAt(x, z)
  const S = SEASON_IX[f.season]
  const n1 = n.s2(x / 150, z / 150)
  const n2 = n.s2(x / 37 + 8, z / 37)
  const n3 = detail ? n.s2(x / 9, z / 9 + 3) : 0
  const t1 = clamp(0.5 + 0.55 * n1 + 0.2 * n2, 0, 1)
  const t2 = clamp(0.35 + 0.5 * n2 + 0.3 * n3, 0, 1)
  const r: RGB = [0, 0, 0]
  let rc0 = 0
  let rc1 = 0
  let rc2 = 0
  let rock = 0
  let sand = 0
  let litter = 0
  for (let b: number = J.sakura; b <= J.satoyama; b++) {
    const wb = w[b]
    if (wb < 0.01) continue
    const g = (f.korea ? GROUND_K : GROUND)[b - J.sakura][S]
    mix3(g.a, g.b, t1, ca)
    mix3(ca, g.c, t2 * 0.6, ca)
    if (b === J.satoyama || b === J.fuji || b === J.sakura) {
      const v = fieldCell(f, x, z)
      const open = sstep(16, 34, dist) * (1 - sstep(0.28, 0.48, slope)) * (b === J.satoyama ? 0.96 : b === J.fuji ? 0.55 : 0.35)
      if (open > 0.01) {
        const pal = b === J.satoyama ? PADDY[S] : [GROUND[b - J.sakura][S].b, PADDY[S][1], GROUND[b - J.sakura][S].c]
        mix3(ca, pal[Math.min(2, Math.floor(v.id * 3))], open, ca)
        // raised paths between paddies
        if (b === J.satoyama) mix3(ca, LEVEE[S], open * (1 - sstep(0.7, 1.6, v.e)), ca)
      }
    }
    if (b === J.tokyo || b === J.kyoto) {
      const v = fieldCell(f, x * 2.6, z * 2.6)
      const pave = b === J.tokyo ? 1 - sstep(70, 140, dist + 30 * n2) : 1 - sstep(24, 40, dist + 8 * n2)
      const pal = b === J.tokyo ? URBAN : [TOWN_EARTH, GRAVEL_J, TOWN_EARTH]
      mix3(ca, pal[Math.floor(v.id * pal.length * 0.999)], pave, ca)
      // further out the valley floor reads as rooftops
      if (b === J.tokyo) mix3(ca, URBAN[Math.floor(v.id * 4.99)], (1 - pave) * 0.85 * (1 - sstep(0.4, 0.6, n.fbm(x / 500, z / 500, 2))), ca)
      if (b === J.kyoto) mix3(ca, ROOFS[Math.floor(v.id * 3.99)], (1 - pave) * sstep(30, 50, dist) * (1 - sstep(180, 320, dist + 60 * n1)) * 0.8, ca)
      sand += wb * pave
    }
    r[0] += ca[0] * wb
    r[1] += ca[1] * wb
    r[2] += ca[2] * wb
    rc0 += g.rock[0] * wb
    rc1 += g.rock[1] * wb
    rc2 += g.rock[2] * wb
    const lo = b === J.fuji ? 0.5 : b === J.bamboo ? 0.62 : 0.74
    rock += wb * sstep(lo, lo + 0.22, slope + 0.12 * n2 + 0.06 * n3)
    if (b === J.bamboo) litter += wb * clamp(0.55 + 0.45 * n2, 0, 1) * sstep(8, 14, dist)
    if (b === J.satoyama || b === J.kyoto) litter += wb * 0.25 * S * (S === 2 ? 1 : 0) * clamp(0.4 + n2, 0, 1)
  }
  if (S === 2) litter = Math.max(litter, (w[J.sakura] + w[J.fuji]) * 0.25 * clamp(0.3 + n2, 0, 1) * sstep(10, 20, dist))
  const beach = 1 - sstep(0.9, 2.6, h + 0.5 * n2)
  mix3(r, SAND, beach, r)
  sand = Math.max(sand, beach)
  const town = w[J.tokyo] + w[J.kyoto]
  const edge = (1 - sstep(4.7, 5.7 + 0.9 * n3, dist)) * (1 - town)
  mix3(r, GRAVEL_J, edge * 0.8, r)
  sand = Math.max(sand, edge * 0.75)
  litter *= 1 - edge
  // fallen petals along the cherry avenues in spring
  if (S === 0 && w[J.sakura] > 0.05) {
    const p = w[J.sakura] * sstep(4.9, 6.2, dist) * (1 - sstep(10, 19, dist + 4 * n2)) * clamp(0.55 + 0.7 * n3, 0, 1)
    mix3(r, PETALS, p * 0.55, r)
  }
  // snow high on Fuji's slopes; on Korea's mountains only in winter
  const cap = w[J.fuji] * sstep(165, 215, h + 22 * n1) * (1 - sstep(0.8, 1.15, slope)) * (f.korea ? (S === 3 ? 1 : 0) : 1)
  mix3([rc0, rc1, rc2], SNOWCAP, cap, ca)
  if (cap > 0) {
    mix3(r, SNOWCAP, cap, r)
    rock *= 1 - cap * 0.85
  }
  mix3(r, ca, rock, r)
  col[0] = r[0]
  col[1] = r[1]
  col[2] = r[2]
  const dens = dist > 14 ? treeDensityJ(f, x, z, h, slope, dist) : 0
  f.biomeAt(x, z)
  splat[0] = clamp(rock, 0, 1)
  splat[1] = clamp(sand, 0, 1) * (1 - splat[0])
  splat[2] = clamp(litter, 0, 1) * (1 - splat[0])
  splat[3] = clamp(dens / 0.012, 0, 1)
}

/* ------------------------------------------------------------------ plants */

const L = (r: number, g: number, b: number): RGB => [r, g, b]
const PINK = [L(1.0, 0.56, 0.64), L(1.04, 0.64, 0.7), L(0.96, 0.5, 0.6), L(1.08, 0.8, 0.82)]
const DEEP_PINK = [L(0.7, 0.36, 0.48), L(0.74, 0.42, 0.53), L(0.66, 0.33, 0.45)]
const FRESH = [L(0.16, 0.26, 0.05), L(0.19, 0.3, 0.07), L(0.14, 0.24, 0.05), L(0.21, 0.3, 0.08)]
const SUMMER = [L(0.09, 0.16, 0.035), L(0.11, 0.19, 0.045), L(0.08, 0.14, 0.03), L(0.12, 0.18, 0.05)]
const RED = [L(0.55, 0.05, 0.02), L(0.62, 0.11, 0.02), L(0.48, 0.03, 0.02), L(0.66, 0.24, 0.03)]
const RUSSET = [L(0.45, 0.14, 0.04), L(0.5, 0.24, 0.05), L(0.4, 0.19, 0.06), L(0.56, 0.32, 0.06)]
const YELLOW = [L(0.72, 0.48, 0.03), L(0.68, 0.44, 0.02), L(0.76, 0.55, 0.06)]
const BAMBOO = [L(0.16, 0.24, 0.06), L(0.14, 0.22, 0.05), L(0.19, 0.27, 0.08)]
const CEDAR = [L(0.06, 0.1, 0.04), L(0.07, 0.11, 0.045), L(0.055, 0.09, 0.04)]
const CEDAR_W = [L(0.11, 0.09, 0.045), L(0.1, 0.1, 0.05)]
const PINE = [L(0.05, 0.1, 0.04), L(0.06, 0.11, 0.05), L(0.045, 0.09, 0.035)]
const AZALEA = [L(0.6, 0.07, 0.24), L(0.55, 0.11, 0.32), L(0.64, 0.2, 0.3), L(0.72, 0.46, 0.52)]
const CLIPPED = [L(0.06, 0.12, 0.035), L(0.07, 0.13, 0.04), L(0.05, 0.1, 0.03)]
const FORSYTHIA = [L(0.75, 0.55, 0.02), L(0.7, 0.5, 0.03)]
const SASA = [L(0.1, 0.18, 0.05), L(0.12, 0.2, 0.06), L(0.09, 0.16, 0.045)]
const SASA_W = [L(0.2, 0.18, 0.09), L(0.17, 0.16, 0.08)]
const DRY = L(0.3, 0.24, 0.12)
const WHITE: RGB = [1, 1, 1]

type Species = 'sakura' | 'shidare' | 'bamboo' | 'pine' | 'cedar' | 'momiji' | 'ginkgo' | 'broad'

/** The kind and colours a species takes in a season */
function seasonal(sp: Species, S: number, r: number): { kind: number; pal: RGB[] } {
  switch (sp) {
    case 'sakura':
      return S === 0 ? { kind: KIND.sakura, pal: PINK } : S === 3 ? { kind: KIND.sakuraBare, pal: [WHITE] } : { kind: KIND.sakuraLeaf, pal: S === 1 ? SUMMER : RUSSET }
    case 'shidare':
      return S === 0 ? { kind: KIND.shidare, pal: DEEP_PINK } : S === 3 ? { kind: KIND.sakuraBare, pal: [WHITE] } : { kind: KIND.shidare, pal: S === 1 ? SUMMER : RUSSET }
    case 'bamboo':
      return { kind: KIND.bamboo, pal: BAMBOO }
    case 'pine':
      return { kind: KIND.kuromatsu, pal: PINE }
    case 'cedar':
      return { kind: KIND.sugi, pal: S === 3 ? CEDAR_W : CEDAR }
    case 'momiji':
      if (S === 3) return { kind: KIND.momijiBare, pal: [WHITE] }
      if (S === 2) return { kind: KIND.momiji, pal: r < 0.75 ? RED : YELLOW }
      return { kind: KIND.momiji, pal: r < 0.18 ? RED : S === 0 ? FRESH : SUMMER }
    case 'ginkgo':
      return S === 3 ? { kind: KIND.momijiBare, pal: [WHITE] } : { kind: KIND.ginkgo, pal: S === 2 ? YELLOW : S === 0 ? FRESH : SUMMER }
    case 'broad':
      if (S === 3) return { kind: r < 0.5 ? KIND.sakuraBare : KIND.momijiBare, pal: [WHITE] }
      return { kind: r < 0.55 ? KIND.oak : KIND.maple, pal: S === 2 ? (r < 0.3 ? RED : r < 0.6 ? YELLOW : RUSSET) : S === 0 ? FRESH : SUMMER }
  }
}

/** Which species grows wild at a point in a place */
function wild(place: number, r: number, patch: number, dist: number, korea = false): Species {
  if (korea)
    switch (place) {
      case J.sakura:
        return r < 0.5 ? 'sakura' : r < 0.72 ? 'pine' : r < 0.92 ? 'broad' : 'momiji'
      case J.fuji:
        // red pines on the ridges, oaks and maples in the valleys
        return r < 0.45 ? 'pine' : r < 0.72 ? 'broad' : r < 0.94 ? 'momiji' : 'cedar'
      case J.kyoto:
        return r < 0.35 ? 'pine' : r < 0.62 ? 'broad' : r < 0.82 ? 'momiji' : 'ginkgo'
      case J.tokyo:
        return r < 0.6 ? 'ginkgo' : r < 0.8 ? 'sakura' : 'broad'
      default:
        if (patch > 0.6) return 'bamboo'
        return r < 0.34 ? 'pine' : r < 0.72 ? 'broad' : r < 0.86 ? 'sakura' : 'momiji'
    }
  switch (place) {
    case J.sakura:
      return r < 0.5 ? 'sakura' : r < 0.72 ? 'cedar' : r < 0.9 ? 'broad' : 'pine'
    case J.fuji:
      return r < 0.3 ? 'pine' : r < 0.6 ? 'cedar' : r < 0.85 ? 'broad' : 'sakura'
    case J.bamboo:
      return r < (dist < 90 ? 0.9 : 0.62) ? 'bamboo' : r < 0.95 ? 'cedar' : 'momiji'
    case J.kyoto:
      return r < 0.3 ? 'momiji' : r < 0.45 ? 'sakura' : r < 0.72 ? 'cedar' : r < 0.86 ? 'pine' : 'broad'
    case J.tokyo:
      return r < 0.4 ? 'ginkgo' : r < 0.7 ? 'sakura' : 'broad'
    default:
      if (patch > 0.42) return 'bamboo'
      return r < 0.48 ? 'cedar' : r < 0.76 ? 'broad' : r < 0.9 ? 'sakura' : 'pine'
  }
}

function dominant(w: Float64Array) {
  let m: number = J.sakura
  for (let b: number = J.sakura; b <= J.satoyama; b++) if (w[b] > w[m]) m = b
  return m
}

const tint: RGB = [0, 0, 0]
const pos = { x: 0, y: 0, z: 0, heading: 0 }

/** Records: kind, x, y, z (relative to the cell corner), scale, rotation, r, g, b, priority. Same as Farworld's. */
export function buildVegetationJ(f: TerrainField, cx: number, cz: number): Float32Array {
  const out: number[] = []
  const ox = cx * VEG_CELL
  const oz = cz * VEG_CELL
  const n = f.noise
  const S = SEASON_IX[f.season]
  const s: Surface = { h: 0, dist: 0, natural: 0 }
  const put = (kind: number, x: number, y: number, z: number, scale: number, rot: number, c: RGB, v: number, prio: number) =>
    out.push(kind, x - ox, y, z - oz, scale, rot, c[0] * v, c[1] * v, c[2] * v, prio)
  const tree = (sp: Species, x: number, z: number, scale: number, rot: number, seed: number, prio: number) => {
    f.surface(x, z, 2, s)
    if (s.h < 1.4) return
    const q = seasonal(sp, S, hash2(seed, 3, 17))
    const c = q.pal[Math.floor(hash2(seed, 4, 17) * q.pal.length * 0.999)]
    mix3(c, q.pal[0], 0.3, tint)
    put(q.kind, x, s.h - 0.15, z, scale, rot, tint, 0.84 + 0.32 * hash2(seed, 5, 17), prio)
  }
  const inCell = (x: number, z: number) => x >= ox && x < ox + VEG_CELL && z >= oz && z < oz + VEG_CELL

  // 1 - rows along the road: cherry avenues, city street trees, hedges
  const mid = f.path.locate(ox + VEG_CELL / 2, oz + VEG_CELL / 2, f.hit)
  if (Math.abs(mid.lat) < 110) {
    const i0 = Math.max(0, Math.floor(mid.i) - 40)
    const i1 = Math.floor(mid.i) + 40
    for (const side of [-1, 1] as const) {
      // gardens between the Kyoto townhouses
      for (let k = Math.floor(i0 / RUN); k <= Math.floor(i1 / RUN); k++) {
        if (f.plan.at(k * RUN, side).use !== 'town') continue
        for (const lot of townLots(f, k, side)) {
          if (!lot.gap) continue
          f.path.at((lot.s + lot.w / 2) / DS, (11 + 2 * lot.seed) * side, pos)
          if (!inCell(pos.x, pos.z)) continue
          const sp: Species = f.korea
            ? lot.seed < 0.04 ? 'pine' : lot.seed < 0.075 ? 'broad' : 'momiji'
            : lot.seed < 0.045 ? 'pine' : lot.seed < 0.09 ? 'momiji' : 'shidare'
          tree(sp, pos.x, pos.z, 0.85 + 0.3 * lot.seed * 7, lot.seed * 90, Math.floor(lot.s * 7) + side, 0.02)
        }
      }
      for (let i = i0; i <= i1; i++) {
        const p = f.plan.at(i, side)
        // clipped azalea hedges along some avenues and in Kyoto's shrine and temple fronts
        if ((p.use === 'avenue' && hash2(Math.floor(i / RUN), side, 51) < 0.55) || p.use === 'temple') {
          for (let q = 0; q < 2; q++) {
            f.path.at(i + q * 0.5, (6.1 + 0.25 * hash2(i, q, 52)) * side, pos)
            if (!inCell(pos.x, pos.z)) continue
            f.surface(pos.x, pos.z, 2, s)
            // in Korea the spring hedges are forsythia, yellow under the cherries
            const pal = S === 0 && p.use === 'avenue' ? (f.korea ? FORSYTHIA : AZALEA) : CLIPPED
            const c = pal[Math.floor(hash2(Math.floor(i / 6), side, 53) * pal.length * 0.999)]
            put(KIND.tsutsuji, pos.x, s.h - 0.05, pos.z, 0.9 + 0.2 * hash2(i, q, 54), hash2(i, q, 55) * 6.28, S === 3 ? mix3(c, DRY, 0.3, [0, 0, 0]) : c, 0.9, 0.4)
          }
        }
        if (p.use === 'avenue' || p.use === 'tunnel') {
          const k = Math.floor(i / RUN)
          const spacing = p.use === 'tunnel' ? 3 : hash2(k, side, 41) < 0.5 ? 3 : 4
          if (i % spacing !== 0) continue
          const h = hash2(i, side, 43)
          if (p.use === 'avenue' && h < 0.08) continue
          const lat = p.use === 'tunnel' ? 6.9 + 0.5 * h : 7.4 + 1.3 * h
          f.path.at(i + (hash2(i, side, 44) - 0.5) * 0.5, lat * side, pos)
          if (!inCell(pos.x, pos.z)) continue
          const sc = (p.use === 'tunnel' ? 1.12 : 0.92) + 0.22 * hash2(i, side, 45)
          // rotate the wider half of the crown over the road
          const rot = pos.heading + (side > 0 ? Math.PI : 0) + (h - 0.5) * 0.9
          tree(p.place === J.sakura || p.use === 'tunnel' ? 'sakura' : p.place === J.fuji ? 'sakura' : 'broad', pos.x, pos.z, sc, rot, i * 2 + side, 0.05)
          continue
        }
        if (p.use === 'city' && i % 5 === 0 && hash2(i, side, 47) < 0.8) {
          f.path.at(i, 6.4 * side, pos)
          if (!inCell(pos.x, pos.z)) continue
          if (cityStreetAt(f, i, side)) continue
          // Seoul's streets are lined with ginkgo
          tree(hash2(Math.floor(i / RUN), side, 48) < (f.korea ? 0.85 : 0.55) ? 'ginkgo' : f.korea ? 'broad' : 'sakura', pos.x, pos.z, 0.6 + 0.12 * hash2(i, 1, 49), hash2(i, 2, 49) * 6.28, i * 2 + side, 0.05)
        }
      }
    }
  }

  // 2 - natural cover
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
      if (dist < 7.2) continue
      const side = hit.lat < 0 ? -1 : 1
      const hi = hit.i
      const p = f.plan.at(hi, side)
      const nat = f.natural(x, z)
      if (nat < 1.2 && dist > 60) continue
      let d = treeDensityJ(f, x, z, nat, dist < 30 ? 0.1 : slopeAt(f, x, z, nat), dist)
      if (dist < 36) {
        if (p.use === 'city' || p.use === 'town') continue
        if (p.use === 'avenue' || p.use === 'tunnel') {
          if (dist < 13) continue
        } else if (p.use === 'grove') d = Math.max(d, 0.032)
        else if (p.use === 'gates') d = Math.max(d, dist > 8 ? 0.04 : 0)
        else if (p.use === 'crossing') {
          if (crossingNear(f, hi, x, z) < 8) continue
        } else if (p.use !== 'open' && dist < 30) continue
      }
      if (p.use === 'city' && dist < 90) continue
      if (p.use === 'town' && dist < 26) continue
      // sacred groves of cedar behind the shrines
      if (p.use === 'shrine' && dist > 30 && dist < 75) d = Math.max(d, 0.02)
      if (p.use === 'crossing' && crossingNear(f, hi, x, z) < 8) continue
      if (r >= d * g * g) continue
      const w = f.biomeAt(x, z)
      const place = dominant(w)
      const patch = n.s2(x / 170, z / 170)
      let sp = wild(place, hash2(gi, gj, 4), patch, dist, f.korea)
      if (p.use === 'grove' && dist < 60) sp = hash2(gi, gj, 8) < 0.93 ? 'bamboo' : 'cedar'
      if (p.use === 'gates') sp = 'bamboo'
      if (p.use === 'shrine' && dist > 30) sp = hash2(gi, gj, 8) < 0.8 ? 'cedar' : 'broad'
      const scale = (sp === 'bamboo' ? 0.75 : 0.78) + 0.5 * hash2(gi, gj, 5)
      tree(sp, x, z, scale, hash2(gi, gj, 6) * 6.283, gi * 7919 + gj, hash2(gi, gj, 5) * 0.5 + hash2(gi, gj, 4) * 0.5)
    }

  // 3 - small plants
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
      const p = f.plan.at(hit.i, hit.lat < 0 ? -1 : 1)
      if (p.use === 'city' || (p.use === 'town' && dist < 26)) continue
      if (dist < 28 && p.use !== 'open' && p.use !== 'avenue' && p.use !== 'grove' && p.use !== 'tunnel' && p.use !== 'gates') continue
      const w = f.biomeAt(x, z)
      const verge = 1 - sstep(8, 24, dist)
      const forest = clamp(treeDensityJ(f, x, z, 10, 0.1, dist) / 0.012, 0, 1)
      const pBush = (w[J.sakura] + w[J.fuji]) * (0.02 + 0.08 * verge) + w[J.satoyama] * 0.02 + w[J.kyoto] * 0.03
      const pSasa = (w[J.bamboo] * 0.28 + (w[J.fuji] + w[J.satoyama] + w[J.sakura]) * 0.12) * forest
      const pFern = (w[J.bamboo] + w[J.fuji]) * 0.06 * forest
      const pRock = w[J.fuji] * 0.06 + w[J.bamboo] * 0.02 + w[J.kyoto] * 0.01 + w[J.satoyama] * 0.008
      const pDry = S === 3 ? 0.05 : S === 2 ? 0.02 : 0
      const total = pBush + pSasa + pFern + pRock + pDry
      if (r > total) continue
      f.surface(x, z, 2, s)
      if (s.h < 1.0) continue
      const r2 = hash2(gi, gj, 34)
      const r3 = hash2(gi, gj, 35)
      const v = 0.8 + 0.4 * hash2(gi, gj, 36)
      let a = r
      if (a < pRock) {
        const big = r2 * r2 * r2
        put(r3 < 0.6 ? KIND.rock : KIND.slab, x, s.h - 0.12, z, 0.35 + 2.1 * big * sstep(8, 18, dist) + 0.3 * r3, r3 * 40, w[J.fuji] > 0.5 ? hex(0x5a5550) : hex(0x8b867b), v, big > 0.4 ? 0 : 0.6)
        continue
      }
      a -= pRock
      if (a < pDry) {
        put(KIND.dry, x, s.h - 0.05, z, 0.6 + 0.8 * r2, r3 * 40, hex(0xa98e5c), v, 0.6)
        continue
      }
      a -= pDry
      if (a < pSasa) {
        put(KIND.sasa, x, s.h - 0.05, z, 0.7 + 0.6 * r2, r3 * 40, (S === 3 ? SASA_W : SASA)[Math.floor(r3 * 1.99)], v, 0.7)
        continue
      }
      a -= pSasa
      if (a < pFern) {
        put(KIND.fern, x, s.h - 0.05, z, 0.7 + 0.6 * r2, r3 * 40, S === 2 ? RUSSET[Math.floor(r3 * 3.99)] : SUMMER[Math.floor(r3 * 3.99)], v, 0.7)
        continue
      }
      // flowering shrubs: forsythia and azalea in spring, green the rest of the year
      const flower = S === 0 && r3 < 0.6
      const c = flower ? (r2 < 0.45 ? FORSYTHIA[Math.floor(r3 * 1.99)] : AZALEA[Math.floor(r2 * 3.99)]) : S === 2 && r3 < 0.4 ? RED[Math.floor(r2 * 3.99)] : CLIPPED[Math.floor(r3 * 2.99)]
      put(flower && r2 < 0.45 ? KIND.bush : KIND.tsutsuji, x, s.h - 0.08, z, 0.6 + 0.8 * r2, r3 * 40, S === 3 ? mix3(c, DRY, 0.45, [0, 0, 0]) : c, v * 0.92, 0.5)
    }
  return new Float32Array(out)
}

/** Distance from a point to the railway in the crossing run around sample i */
export function crossingNear(f: TerrainField, i: number, x: number, z: number) {
  const c = crossingAt(f, Math.floor(i / RUN))
  if (!c) return 1e9
  return Math.abs((x - c.x) * Math.sin(c.th) - (z - c.z) * Math.cos(c.th))
}

/** Whole groups of trees for the far distance: x, y, z, size, cell (0 broadleaf, 1 conifer), r, g, b */
export function buildClumpsJ(f: TerrainField, cx: number, cz: number): Float32Array {
  const out: number[] = []
  const G = 8
  const C = 256
  const g = C / G
  const ox = cx * C
  const oz = cz * C
  const S = SEASON_IX[f.season]
  for (let j = 0; j < G; j++)
    for (let i = 0; i < G; i++) {
      const gi = cx * G + i
      const gj = cz * G + j
      const x = ox + (i + hash2(gi, gj, 61)) * g
      const z = oz + (j + hash2(gi, gj, 62)) * g
      const h = f.natural(x, z)
      const dist = Math.abs(x - f.path.centre(-z))
      if (h < 2 || dist < 60) continue
      const d = treeDensityJ(f, x, z, h, slopeAt(f, x, z, h), dist)
      if (hash2(gi, gj, 63) > d * 85) continue
      const w = f.biomeAt(x, z)
      const sp = wild(dominant(w), hash2(gi, gj, 64), f.noise.s2(x / 170, z / 170), dist)
      const conifer = sp === 'cedar' || sp === 'pine' || sp === 'bamboo'
      const q = seasonal(sp, S, hash2(gi, gj, 66))
      let c = q.pal[Math.floor(hash2(gi, gj, 67) * q.pal.length * 0.999)]
      if (q.kind === KIND.sakuraBare || q.kind === KIND.momijiBare) c = L(0.1, 0.085, 0.07)
      if (sp === 'bamboo') c = BAMBOO[0]
      const v = 0.8 + 0.3 * hash2(gi, gj, 65)
      out.push(x - ox, h - 1, z - oz, 0.8 + 0.5 * hash2(gi, gj, 63), conifer ? 1 : 0, c[0] * v, c[1] * v, c[2] * v)
    }
  return new Float32Array(out)
}

type Shade = (f: TerrainField, x: number, z: number, h: number, slope: number, dist: number, detail: boolean) => void

/** Records: x, y, z, rotation, r, g, b, size + 10 * atlas cell. Cell 4 is cell 2's flowers painted as fallen petals. */
export function buildGrassJ(f: TerrainField, cx: number, cz: number, shade: Shade, col: RGB, splat: number[]): Float32Array {
  const ox = cx * GRASS_CELL
  const oz = cz * GRASS_CELL
  const S6 = 6
  const K = S6 + 1
  const c = GRASS_CELL / S6
  const S = SEASON_IX[f.season]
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
      shade(f, x, z, s.h, 0.2, Math.max(s.dist, 9), true)
      cs.push(col[0], col[1], col[2])
      const w = f.w
      const lush = w[J.sakura] + 1.05 * w[J.fuji] + 0.5 * w[J.bamboo] + 0.6 * w[J.kyoto] + 0.35 * w[J.tokyo] + 1.1 * w[J.satoyama]
      let k = lush * (1 - 0.9 * splat[0]) * (1 - splat[1]) * sstep(1.2, 2.4, s.h)
      // flooded paddies in spring have no grass
      if (S === 0 && w[J.satoyama] > 0.3 && s.dist > 18) {
        const v = fieldCell(f, x, z)
        if (v.id < 0.34 && v.e > 1.2) k *= 0.05
      }
      gs.push(k)
      if (k > 0.02 && s.dist > 4.6) any = true
    }
  if (!any) return new Float32Array(0)
  const w = f.biomeAt(ox + 6, oz + 6)
  const season = [0.85, 1.15, 1.2, 0.45][S]
  const tall = (w[J.sakura] * 0.95 + w[J.fuji] * 1.15 + w[J.bamboo] * 0.8 + w[J.kyoto] * 0.7 + w[J.tokyo] * 0.6 + w[J.satoyama] * 1.15) * season
  const seedy = [0.12, 0.2, 0.75, 0.3][S] * (0.6 + 0.6 * (w[J.fuji] + w[J.satoyama]))
  const flower = S === 0 ? 0.05 : S === 1 ? 0.015 : 0
  const petals = S === 0 ? w[J.sakura] * 0.55 + w[J.kyoto] * 0.15 : 0
  const out: number[] = []
  for (let k = 0; k < GRASS_MAX; k++) {
    const a = hash2(cx * 5 + 1, k, cz * 3 + 11)
    const b = hash2(cz * 5 + 2, k, cx * 3 + 12)
    const fx = a * S6
    const fz = b * S6
    const i = Math.min(S6 - 1, Math.floor(fx))
    const j = Math.min(S6 - 1, Math.floor(fz))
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
    const pt = petals * (1 - sstep(9, 20, dist))
    if (fl < pt) cell = 4
    else if (fl < pt + flower * (1 + 2.2 * verge)) cell = hash2(Math.floor(ox / 48), Math.floor(oz / 48), 24) < 0.6 ? 2 : 3
    const size = tall * nn * (0.5 + 0.58 * sstep(4.8, 9, dist)) * (cell === 4 ? 0.5 : 1)
    const lum = 0.86 + 0.34 * hash2(k, cz * 17 + cx, 25)
    out.push(a * GRASS_CELL, bl(hs) - 0.04, b * GRASS_CELL, r2 * 41, bl(cs, 3, 0) * lum, bl(cs, 3, 1) * lum, bl(cs, 3, 2) * lum, clamp(size, 0.2, 2) + 10 * cell)
  }
  return new Float32Array(out)
}
