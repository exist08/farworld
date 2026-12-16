import { clamp, lerp, type Noise } from '../core/noise'

/** Metres between road samples. */
export const DS = 3
export const LANE = 3.45
/** Half width of tarmac, and of tarmac plus gravel shoulder. */
export const ROAD_HALF = 3.85
export const SHOULDER = 4.4

const PG = 12
const SMOOTH = 72 / DS
const SMOOTH_R = Math.round(SMOOTH * 2.6)

export interface RoadHit {
  /** fractional sample index; multiply by DS for metres along the road */
  i: number
  /** signed distance from the centre line, right positive */
  lat: number
  y: number
  heading: number
  curvature: number
  bank: number
}

export interface PathHost {
  natural(x: number, z: number): number
  bendAt(p: number): { bend: number; length: number }
}

/**
 * The endless road as pure data. It always makes progress along -z, so any world position maps to one
 * stretch of road, and the whole path is a function of the seed: the worker and the main thread grow
 * identical copies without talking to each other.
 */
export class RoadPath {
  readonly x: number[] = []
  readonly z: number[] = []
  readonly heading: number[] = []
  readonly curvature: number[] = []
  readonly y: number[] = []
  private raw: number[] = []
  private phase = 0
  private px = 0
  private pz = 0
  /** road x, and road sample index, at every PG metres of forward progress */
  private gx: number[] = []
  private gi: number[] = []
  private coarse: number[] = []
  private kernel: number[] = []

  constructor(private host: PathHost, private noise: Noise) {
    let s = 0
    for (let k = -SMOOTH_R; k <= SMOOTH_R; k++) {
      const w = Math.exp(-0.5 * (k / SMOOTH) ** 2)
      this.kernel.push(w)
      s += w
    }
    this.kernel = this.kernel.map((w) => w / s)
  }

  private growXZ(count: number) {
    const { x, z, heading, noise } = this
    while (x.length < count) {
      const n = x.length
      const s = n * DS
      const p = -this.pz
      const { bend, length } = this.host.bendAt(p)
      const gate = noise.n1(s / 1100, 3)
      const w = 0.12 + 1.25 * clamp((gate + 0.42) / 0.7, 0, 1)
      this.phase += (DS * w) / length
      const raw = bend * (0.95 * noise.n1(this.phase, 1) + 0.3 * noise.n1(this.phase * 2.3 + 40, 2)) * clamp(s / 500, 0, 1)
      const th = 1.22 * Math.tanh(raw / 1.22)
      x.push(this.px)
      z.push(this.pz)
      heading.push(th)
      this.curvature.push(n ? (th - heading[n - 1]) / DS : 0)
      while (this.gx.length * PG <= p + 1e-9) {
        const gp = this.gx.length * PG
        const back = n ? clamp((p - gp) / (p + z[n - 1]), 0, 1) : 0
        this.gx.push(n ? lerp(this.px, x[n - 1], back) : this.px)
        this.gi.push(n - back)
      }
      this.px += Math.sin(th) * DS
      this.pz -= Math.cos(th) * DS
    }
  }

  private ensureP(p: number) {
    while (this.gx.length * PG <= p + PG * 2) this.growXZ(this.x.length + 64)
  }

  /** Smoothed centre line x at forward progress p. Landscape features are laid out around this. */
  centre(p: number): number {
    if (p <= 0) return 0
    const f = p / PG
    const j = Math.floor(f)
    return lerp(this.coarseAt(j), this.coarseAt(j + 1), f - j)
  }

  private coarseAt(j: number): number {
    const c = this.coarse[j]
    if (c !== undefined) return c
    const R = 22
    this.ensureP((j + R + 2) * PG)
    let s = 0
    let w = 0
    for (let k = -R; k <= R; k++) {
      const a = R + 1 - Math.abs(k)
      s += a * this.gx[Math.max(0, j + k)]
      w += a
    }
    return (this.coarse[j] = s / w)
  }

  private heightAt(i: number): number {
    const { raw } = this
    if (raw.length <= i + SMOOTH_R) {
      this.growXZ(i + SMOOTH_R + 8)
      while (raw.length <= i + SMOOTH_R) {
        const k = raw.length
        raw.push(this.host.natural(this.x[k], this.z[k]))
      }
    }
    while (this.y.length <= i) {
      const n = this.y.length
      let s = 0
      for (let k = -SMOOTH_R; k <= SMOOTH_R; k++) s += this.kernel[k + SMOOTH_R] * (raw[Math.max(0, n + k)] ?? 0)
      const e = (s - 6) / 5
      this.y.push(e > 12 ? s : 6 + 5 * Math.log1p(Math.exp(e)))
      if (raw.length <= n + 1 + SMOOTH_R) {
        this.growXZ(n + SMOOTH_R + 9)
        while (raw.length <= n + 1 + SMOOTH_R) raw.push(this.host.natural(this.x[raw.length], this.z[raw.length]))
      }
    }
    return this.y[i]
  }

  ensure(i: number) {
    this.growXZ(i + 8)
    this.heightAt(i + 2)
  }

  bankAt(i: number): number {
    return clamp(this.curvature[i] * 7, -0.055, 0.055)
  }

  /** Nearest point on the road. Accurate within ~120 m of it, approximate beyond. */
  locate(x: number, z: number, out: RoadHit): RoadHit {
    const p = Math.max(0, -z)
    this.ensureP(p + 400)
    const g = p / PG
    const j = Math.floor(g)
    let i = lerp(this.gi[j], this.gi[j + 1], g - j)
    const dx = x - lerp(this.gx[j], this.gx[j + 1], g - j)
    const far = Math.abs(dx) > 190
    if (!far) {
      for (let k = 0; k < 6; k++) {
        const a = clamp(Math.round(i), 0, this.x.length - 2)
        const th = this.heading[a]
        const along = (x - this.x[a]) * Math.sin(th) - (z - this.z[a]) * Math.cos(th)
        const next = clamp(a + clamp((along / DS) * 0.9, -30, 30), 0, this.x.length - 3)
        const done = Math.abs(next - i) < 0.02
        i = next
        if (done) break
      }
    }
    const a = clamp(Math.floor(i), 0, this.x.length - 3)
    this.ensure(a + 1)
    // exact projection onto the segment the road mesh is built from
    const sx = this.x[a + 1] - this.x[a]
    const sz = this.z[a + 1] - this.z[a]
    const f = far ? i - a : clamp(((x - this.x[a]) * sx + (z - this.z[a]) * sz) / (DS * DS), 0, 1)
    const th = lerp(this.heading[a], this.heading[a + 1], f)
    out.i = a + f
    out.heading = th
    out.curvature = lerp(this.curvature[a], this.curvature[a + 1], f)
    out.bank = lerp(this.bankAt(a), this.bankAt(a + 1), f)
    out.y = lerp(this.y[a], this.y[a + 1], f)
    out.lat = far
      ? dx * Math.cos(th)
      : (x - this.x[a] - sx * f) * Math.cos(th) + (z - this.z[a] - sz * f) * Math.sin(th)
    return out
  }

  /** World position of a point on the road, for placing things along it. */
  at(i: number, lat: number, out: { x: number; y: number; z: number; heading: number }) {
    const a = Math.max(0, Math.floor(i))
    this.ensure(a + 1)
    const f = i - a
    const th = lerp(this.heading[a], this.heading[a + 1], f)
    out.x = lerp(this.x[a], this.x[a + 1], f) + Math.cos(th) * lat
    out.z = lerp(this.z[a], this.z[a + 1], f) + Math.sin(th) * lat
    out.y = lerp(this.y[a], this.y[a + 1], f) - lerp(this.bankAt(a), this.bankAt(a + 1), f) * lat
    out.heading = th
    return out
  }

  indexAtProgress(p: number): number {
    this.ensureP(p + PG * 2)
    return this.gi[Math.max(0, Math.floor(p / PG))]
  }
}
