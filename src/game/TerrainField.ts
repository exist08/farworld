import { BIOMES, BIOME_BLEND, BIOME_LENGTH, BIOME_SHAPE, ROUTES, SLOT, placeOf, type Country, type Place, type Season } from '../config/biomes'
import { Noise, clamp, hash2, lerp, sstep } from '../core/noise'
import { J } from './kinds'
import { Planner } from './plan'
import { RoadPath, SHOULDER, type RoadHit } from './RoadPath'

export { J }

const N = BIOMES.length

export type BarrierKind = 'none' | 'wall' | 'fence' | 'rail' | 'bamboo' | 'curb'
/** Barriers are decided per run of this many road samples. */
export const BARRIER_RUN = 64

export interface Surface {
  h: number
  /** distance to the road centre line (unsigned) */
  dist: number
  natural: number
}

/**
 * The landscape as a pure function of position. No Three.js in here: the worker builds meshes from it and
 * the main thread uses the same function to keep the wheels on the ground.
 */
export class TerrainField {
  readonly noise: Noise
  readonly path: RoadPath
  /** biome weights left behind by the last natural() call */
  readonly w = new Float64Array(N)
  readonly hit: RoadHit = { i: 0, lat: 0, y: 0, heading: 0, curvature: 0, bank: 0 }
  private tmp = new Float64Array(N)
  private readonly route: number[]
  /** true outside Farworld: switches on the extra rules for the other countries */
  readonly abroad: boolean
  /** South Korea: Japan's rules with Korean buildings, plants and signs, driving on the right */
  readonly korea: boolean
  /** which side of the road you drive on: -1 left, 1 right */
  readonly drive: -1 | 1
  /** the shape of the land for each slot of the weights array, in this country */
  private readonly shapes: (typeof BIOME_SHAPE)[Place][]
  /** the place each slot stands for, in this country */
  readonly places: Place[]

  constructor(readonly seed: number, readonly country: Country = 'farworld', readonly season: Season = 'spring') {
    this.noise = new Noise(seed)
    this.route = ROUTES[country].map((b) => BIOMES.indexOf(SLOT[b]))
    this.abroad = country !== 'farworld'
    this.korea = country === 'korea'
    this.drive = this.korea ? 1 : -1
    this.places = BIOMES.map((b) => placeOf(country, b))
    this.shapes = this.places.map((b) => BIOME_SHAPE[b])
    this.path = new RoadPath(this, this.noise)
  }

  private planner: Planner | null = null
  /** what lines the road outside Farworld */
  get plan(): Planner {
    return (this.planner ??= new Planner(this))
  }

  private weightsAt(p: number, out: Float64Array) {
    out.fill(0)
    const f = p / BIOME_LENGTH
    const k = Math.floor(f)
    const t = (f - k) * BIOME_LENGTH
    const R = this.route.length
    const here = this.route[((k % R) + R) % R]
    const half = BIOME_BLEND / 2
    let other = here
    let e = 0
    if (t < half && k > 0) {
      other = this.route[(k - 1) % R]
      e = 0.5 - 0.5 * sstep(0, 1, t / half)
    } else if (t > BIOME_LENGTH - half && k >= 0) {
      other = this.route[(k + 1) % R]
      e = 0.5 * sstep(0, 1, (t - BIOME_LENGTH + half) / half)
    }
    out[here] += 1 - e
    out[other] += e
  }

  bendAt(p: number) {
    this.weightsAt(p, this.tmp)
    let bend = 0
    let length = 0
    for (let b = 0; b < N; b++) {
      bend += this.tmp[b] * this.shapes[b].bend
      length += this.tmp[b] * this.shapes[b].bendLength
    }
    return { bend, length }
  }

  biomeAt(x: number, z: number, out: Float64Array = this.w) {
    this.weightsAt(-z + 240 * this.noise.s2(x / 1100 + 5, z / 1100), out)
    return out
  }

  dominantBiome(x: number, z: number): Place {
    const w = this.biomeAt(x, z, this.tmp)
    let m = 0
    for (let b = 1; b < N; b++) if (w[b] > w[m]) m = b
    return this.places[m]
  }

  /** Ground height before the road is cut into it. */
  natural(x: number, z: number): number {
    const n = this.noise
    const w = this.biomeAt(x, z)
    const p = -z
    const d = x - this.path.centre(p)
    const ad = Math.abs(d)
    const near = sstep(46, 520, ad)
    const side = clamp(n.n1(p / 1500 + 0.35, 11) * 1.9, -1, 1)
    const fall = Math.tanh(d / 165) * side
    let h = 0
    for (let b = 0; b < N; b++) {
      const wb = w[b]
      if (wb < 0.002) continue
      const s = this.shapes[b]
      let v = s.base + fall * s.tilt
      for (let k = 0; k < s.hills.length; k++) {
        const L = s.hills[k][1]
        v += s.hills[k][0] * n.s2(x / L + k * 31.7 + b * 3, z / L - k * 12.1)
      }
      if (near > 0.001) {
        if (b === 4) {
          const m = n.fbm(x / 980, z / 980, 4, 0.45)
          const edge = n.s2(x / 60, z / 60) * 0.012
          v += near * (sstep(0.14, 0.2, m + edge) * 52 + sstep(0.33, 0.375, m + edge) * 46 + sstep(0.46, 0.49, m + edge) * 30)
          v += near * 12 * n.s2(x / 300, z / 420)
        } else {
          const smooth = n.fbm(x / 1150 + 7, z / 1150, 3, 0.42)
          let rr = smooth
          if (s.ridged > 0.01) {
            let a = 1
            let q = 0
            let sum = 0
            let L = 1250
            let prev = 1
            for (let o = 0; o < 5; o++) {
              const r = 1 - Math.abs(n.s2(x / L + o * 13, z / L + 4.1))
              q += a * r * r * prev
              prev = clamp(r * r * 1.4, 0, 1)
              sum += a
              a *= 0.46
              L *= 0.46
            }
            rr = lerp(smooth, (q / sum) * 1.7 - 0.5, s.ridged)
          }
          // keep the falling side open so valleys and lakes stay visible
          v += near * s.relief * rr * (fall < 0 ? lerp(1, 0.45, clamp(-fall, 0, 1)) : 1)
        }
      }
      h += wb * v
    }
    if (ad > 1200) {
      const r = 1 - Math.abs(n.fbm(x / 1900 + 3, z / 1900, 3))
      // Tokyo's plain runs to the horizon; Seoul sits in a ring of mountains
      if (this.abroad) h += sstep(1200, 3400, ad) * (r * r * 250 - 20) * (1 - (this.korea ? 0.3 : 0.92) * w[J.tokyo])
      else h += sstep(1200, 3400, ad) * (r * r * 250 - 20)
    }
    // rice terraces step down the valley sides
    if (this.abroad && w[J.satoyama] > 0.01 && ad > 9 && ad < 430) {
      const k = w[J.satoyama] * sstep(9, 24, ad) * (1 - sstep(240, 430, ad)) * sstep(-0.2, 0.15, n.s2(x / 520 + 2, z / 520))
      if (k > 0.001) {
        const step = 1.5
        const q = h / step
        const fl = Math.floor(q)
        h = lerp(h, (fl + sstep(0.8, 1, q - fl)) * step, k)
      }
    }
    return h < -16 ? -16 : h
  }

  /** Final ground height for a mesh whose vertices are `cell` metres apart. */
  surface(x: number, z: number, cell: number, out: Surface): Surface {
    let h = this.natural(x, z)
    out.natural = h
    const hit = this.path.locate(x, z, this.hit)
    const dist = Math.abs(hit.lat)
    out.dist = dist
    if (dist < 170) {
      const yr = hit.y - hit.bank * clamp(hit.lat, -4.9, 4.9)
      const town = this.abroad ? this.w[J.tokyo] + 0.55 * this.w[J.kyoto] : 0
      const flat = town > 0.01 ? SHOULDER + 0.3 + (cell > 2 ? cell * 0.9 : 0.5) + 26 * sstep(0.1, 0.9, town) : SHOULDER + 0.3 + (cell > 2 ? cell * 0.9 : 0.5)
      const D = Math.abs(h - yr)
      const B = clamp(11 + D * 2.2, 11, 110)
      const t = clamp((dist - flat) / B, 0, 1)
      const road = yr - 0.05
      h = lerp(road, h, t * t * (3 - 2 * t))
      const s = hit.i * 3
      const v = this.noise.n1(s / 110, hit.lat > 0 ? 21 : 22)
      if (v > 0) h += v * 3.1 * (1 - this.w[4]) * sstep(flat + 1.2, flat + 7.5, dist) * (1 - sstep(16, 70, dist)) * (town > 0.01 ? 1 - town : 1)
      const under = 1 - sstep(SHOULDER - 0.5, SHOULDER + 0.9 + (cell > 2 ? cell * 0.9 : 0), dist)
      h -= under * (0.3 + cell * 0.07)
    }
    out.h = h
    return out
  }

  private s0: Surface = { h: 0, dist: 0, natural: 0 }

  /** What a tyre stands on: tarmac on the road, terrain off it. */
  ground(x: number, z: number): number {
    const t = this.surface(x, z, 2, this.s0)
    const { hit } = this
    const a = Math.abs(hit.lat)
    if (a > 5.8) return t.h
    const yr = hit.y - hit.bank * hit.lat + 0.05 * Math.max(0, 1 - (hit.lat / ROAD_CROWN) ** 2)
    return a < SHOULDER ? yr : lerp(yr, Math.max(t.h, yr - 0.5), (a - SHOULDER) / 1.4)
  }

  /** Which barrier, if any, lines one side of the road at sample i. side: -1 left, 1 right. */
  barrier(i: number, side: -1 | 1): BarrierKind {
    const run = Math.floor(i / BARRIER_RUN)
    const key = run * 2 + (side > 0 ? 1 : 0)
    const c = this.barrierCache.get(key)
    if (c) return c
    const { path } = this
    const mid = run * BARRIER_RUN + BARRIER_RUN / 2
    path.ensure(mid + 2)
    const th = path.heading[mid]
    const X = path.x[mid] + Math.cos(th) * side * 24
    const Z = path.z[mid] + Math.sin(th) * side * 24
    const drop = path.y[mid] - this.natural(X, Z)
    const w = this.w
    const r = hash2(run, side, this.seed + 5)
    const bend = Math.abs(path.curvature[mid])
    let k: BarrierKind = 'none'
    if (this.abroad) k = this.barrierAbroad(drop, r, bend)
    else if (drop > 5 && w[4] < 0.5) k = w[2] > 0.5 || r > 0.45 || bend > 0.006 ? 'rail' : 'fence'
    else if (w[0] > 0.5) k = r < 0.34 ? 'wall' : r < 0.62 ? 'fence' : 'none'
    else if (w[1] > 0.5) k = r < 0.4 ? 'wall' : 'none'
    else if (w[2] > 0.5) k = r < 0.3 ? 'rail' : r < 0.42 ? 'wall' : 'none'
    else if (w[3] > 0.5) k = r < 0.4 ? 'fence' : 'none'
    else if (w[4] > 0.5) k = drop > 7 ? 'rail' : 'none'
    if (run < 2) k = 'none'
    this.barrierCache.set(key, k)
    return k
  }

  private barrierAbroad(drop: number, r: number, bend: number): BarrierKind {
    const w = this.w
    if (w[J.tokyo] > 0.45 || w[J.kyoto] > 0.5) return 'curb'
    if (drop > 5) return 'rail'
    // Korea: guard rails on the bends and the mountains, low stone walls elsewhere, no bamboo fences
    if (this.korea) {
      if (w[J.fuji] > 0.5) return r < 0.55 || bend > 0.006 ? 'rail' : r < 0.7 ? 'wall' : 'none'
      if (w[J.sakura] > 0.5) return r < 0.3 ? 'wall' : r < 0.5 ? 'rail' : 'none'
      return r < 0.3 ? 'rail' : r < 0.4 ? 'wall' : 'none'
    }
    if (w[J.bamboo] > 0.5) return r < 0.62 ? 'bamboo' : r < 0.78 ? 'wall' : 'none'
    if (w[J.sakura] > 0.5) return r < 0.22 ? 'wall' : r < 0.36 ? 'bamboo' : 'none'
    if (w[J.fuji] > 0.5) return r < 0.25 || bend > 0.007 ? 'rail' : r < 0.4 ? 'wall' : 'none'
    if (w[J.satoyama] > 0.5) return r < 0.16 ? 'rail' : r < 0.3 ? 'bamboo' : 'none'
    return 'none'
  }
  private barrierCache = new Map<number, BarrierKind>()

  /** The next change of biome after forward progress p. */
  nextChange(p: number): { biome: Place; at: number } {
    const R = this.route.length
    const k = Math.max(0, Math.floor(p / BIOME_LENGTH))
    const here = this.route[k % R]
    let j = k + 1
    while (this.route[j % R] === here) j++
    return { biome: this.places[this.route[j % R]], at: j * BIOME_LENGTH }
  }

  /** Nearest start of the given biome ahead of forward progress p (clear of the blend zone). */
  nextBiomeProgress(p: number, biome: Place): number {
    const want = BIOMES.indexOf(SLOT[biome])
    const k0 = Math.floor(p / BIOME_LENGTH)
    for (let k = k0 + 1; k < k0 + 1 + this.route.length * 2; k++) {
      if (this.route[((k % this.route.length) + this.route.length) % this.route.length] === want) return k * BIOME_LENGTH + BIOME_BLEND * 0.6
    }
    return p
  }
}

const ROAD_CROWN = 3.85
/** Lateral position of each barrier's face, measured from the centre line. */
export const BARRIER_LAT: Record<BarrierKind, number> = { none: 99, wall: 5.9, fence: 5.6, rail: 4.75, bamboo: 5.7, curb: 4.6 }
