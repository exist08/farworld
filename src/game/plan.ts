import { hash2 } from '../core/noise'
import { DS } from './RoadPath'
import { J } from './kinds'
import type { TerrainField } from './TerrainField'

/*
 * What lines each side of the road outside Farworld, decided per run of road so the plants and the buildings
 * agree without talking to each other. Pure function of the seed, like everything else in the world.
 */

/** Road samples per run: 40 x 3 m = 120 m */
export const RUN = 40

export type Use =
  | 'open'
  | 'avenue' // cherry trees in a row along the verge
  | 'tunnel' // the cherry rows close over the road
  | 'grove' // bamboo right up to the road
  | 'gates' // a tunnel of torii over the road (both sides)
  | 'shrine'
  | 'temple'
  | 'pagoda'
  | 'village'
  | 'farm'
  | 'crossing' // a railway crosses here (both sides)
  | 'town' // Kyoto townhouses
  | 'city' // Tokyo blocks
  | 'pavilion' // Korea: an open pavilion beside the road

export interface Plan {
  use: Use
  /** the dominant place at the middle of the run */
  place: number
  r: number
}

export class Planner {
  private cache = new Map<number, Plan>()
  private w = new Float64Array(16)

  constructor(private f: TerrainField) {}

  /** weights of each place at the middle of run k */
  weights(k: number) {
    const { path } = this.f
    const mid = k * RUN + RUN / 2
    path.ensure(mid + 2)
    return this.f.biomeAt(path.x[mid], path.z[mid], this.w)
  }

  dominant(k: number) {
    const w = this.weights(k)
    let m: number = J.sakura
    for (let b: number = J.sakura; b <= J.satoyama; b++) if (w[b] > w[m]) m = b
    return { m, wm: w[m] }
  }

  /** both-sides features are decided once per run, then each side is decided */
  at(i: number, side: -1 | 1): Plan {
    const k = Math.floor(i / RUN)
    const key = k * 2 + (side > 0 ? 1 : 0)
    const c = this.cache.get(key)
    if (c) return c
    const p = this.decide(k, side)
    this.cache.set(key, p)
    return p
  }

  private both(k: number): Use | null {
    if (k < 3) return null
    const { m, wm } = this.dominant(k)
    const h = hash2(k, 7, this.f.seed + 301)
    const prev = hash2(k - 1, 7, this.f.seed + 301)
    if (m === J.bamboo && wm > 0.7 && h < 0.09 && prev >= 0.09) return 'gates'
    if (m === J.satoyama && wm > 0.7 && h > 0.93 && this.straight(k) && !this.f.korea) return 'crossing'
    if (m === J.sakura && wm > 0.6 && h > 0.55) return 'tunnel'
    return null
  }

  private straight(k: number) {
    const { path } = this.f
    path.ensure(k * RUN + RUN + 2)
    let c = 0
    for (let i = k * RUN; i < k * RUN + RUN; i += 4) c = Math.max(c, Math.abs(path.curvature[i]))
    return c < 0.004
  }

  private decide(k: number, side: -1 | 1): Plan {
    const { m, wm } = this.dominant(k)
    const r = hash2(k, side > 0 ? 11 : 12, this.f.seed + 303)
    const both = this.both(k)
    const plan = (use: Use): Plan => ({ use, place: m, r })
    if (both) return plan(both)
    if (wm < 0.55) {
      // between places: keep it plain, but keep the town going into its blend
      if (m === J.tokyo && wm > 0.45) return plan('city')
      return plan(m === J.sakura ? 'avenue' : 'open')
    }
    if (this.f.korea)
      switch (m) {
        case J.tokyo:
          return plan('city')
        case J.kyoto:
          return plan(r < 0.08 ? 'temple' : r < 0.12 ? 'pagoda' : r < 0.17 ? 'pavilion' : 'town')
        case J.sakura:
          return plan(r < 0.07 ? 'pavilion' : r < 0.8 ? 'avenue' : 'open')
        case J.fuji:
          return plan(r < 0.05 ? 'temple' : r < 0.08 ? 'pagoda' : r < 0.14 ? 'pavilion' : r < 0.2 ? 'village' : 'open')
        case J.satoyama:
          return plan(r < 0.05 ? 'pavilion' : r < 0.3 ? 'village' : r < 0.48 ? 'farm' : 'open')
      }
    switch (m) {
      case J.tokyo:
        return plan('city')
      case J.kyoto:
        return plan(r < 0.08 ? 'temple' : r < 0.13 ? 'pagoda' : r < 0.18 ? 'shrine' : 'town')
      case J.sakura:
        return plan(r < 0.07 ? 'shrine' : r < 0.8 ? 'avenue' : 'open')
      case J.bamboo:
        return plan(r < 0.07 ? 'shrine' : r < 0.82 ? 'grove' : 'open')
      case J.fuji:
        return plan(r < 0.07 ? 'shrine' : r < 0.1 ? 'pagoda' : r < 0.2 ? 'village' : r < 0.32 ? 'avenue' : 'open')
      case J.satoyama:
        return plan(r < 0.06 ? 'shrine' : r < 0.3 ? 'village' : r < 0.42 ? 'farm' : 'open')
    }
    return plan('open')
  }

  /** metres along the road of a run's start */
  static runStart(k: number) {
    return k * RUN * DS
  }
}

/* ---- layouts both the plants and the buildings read ---- */

export interface Lot {
  /** metres along the road where the lot starts, and its width */
  s: number
  w: number
  gap: boolean
  seed: number
}

/** Kyoto townhouses shoulder to shoulder, with the odd garden between them */
export function townLots(f: TerrainField, k: number, side: -1 | 1): Lot[] {
  const out: Lot[] = []
  const s0 = k * RUN * DS
  let s = s0 + 1.5
  let n = 0
  while (s < s0 + RUN * DS - 4) {
    const seed = hash2(k * 64 + n, side, f.seed + 501)
    const gap = n > 1 && seed < 0.13
    // Kyoto's townhouses are narrow; a hanok sits in a wide yard
    const w = f.korea ? (gap ? 7 + 3 * hash2(n, k, 503) : 13.5 + 4 * hash2(n, k * 3 + side, 502)) : gap ? 6.5 + 2 * hash2(n, k, 503) : 5 + 3.2 * hash2(n, k * 3 + side, 502)
    out.push({ s, w, gap, seed })
    s += w + (gap ? 0 : 0.15)
    n++
  }
  return out
}

/** Side streets in the city: one in most 84 m blocks */
export function cityStreetAt(f: TerrainField, i: number, side: -1 | 1) {
  const b = Math.floor((i * DS) / 84)
  const at = b * 84 + 10 + 60 * hash2(b, side, f.seed + 61)
  return hash2(b, side, f.seed + 62) < 0.75 && Math.abs(i * DS - at) < 5.5
}

/** Metres along the road to the nearest side-street mouth on either side, signed */
export function crossingOffset(f: TerrainField, m: number) {
  let best = 1e9
  const b0 = Math.floor(m / 84)
  for (let b = b0 - 1; b <= b0 + 1; b++)
    for (const side of [-1, 1]) {
      if (hash2(b, side, f.seed + 62) >= 0.75) continue
      const at = b * 84 + 10 + 60 * hash2(b, side, f.seed + 61)
      if (Math.abs(m - at) < Math.abs(best)) best = m - at
    }
  return best
}

/** City lots: buildings of different widths, skipping the side streets */
export function cityLots(f: TerrainField, k: number, side: -1 | 1): Lot[] {
  const out: Lot[] = []
  const s0 = k * RUN * DS
  let s = s0 + 0.5
  let n = 0
  while (s < s0 + RUN * DS - 3) {
    const i = s / DS
    if (cityStreetAt(f, i, side) || cityStreetAt(f, i + 2, side)) {
      // the street itself is a lot with gap set
      let e = s
      while (e < s0 + RUN * DS && (cityStreetAt(f, e / DS, side) || cityStreetAt(f, (e + 2) / DS, side))) e += 1
      out.push({ s, w: e - s, gap: true, seed: hash2(k, n, 507) })
      s = e + 0.5
      n++
      continue
    }
    const seed = hash2(k * 64 + n, side, f.seed + 505)
    const w = 6.5 + 8 * hash2(n, k * 3 + side, 506) * hash2(n, k, 508)
    out.push({ s, w, gap: false, seed })
    s += w + 0.4
    n++
  }
  return out
}

/** Where the railway crosses in run k: a point on the road and the road's heading there */
export function crossingAt(f: TerrainField, k: number) {
  const i = k * RUN + RUN / 2
  f.path.ensure(i + 2)
  return { i, x: f.path.x[i], z: f.path.z[i], th: f.path.heading[i], y: f.path.y[i] }
}
