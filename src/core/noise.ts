/** Deterministic noise. Runs identically on the main thread and in the terrain worker. */

const mix32 = (h: number) => {
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b)
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b)
  return (h ^ (h >>> 16)) >>> 0
}

/** Hash of two integers to 0..1 */
export const hash2 = (x: number, y: number, seed = 0) =>
  mix32((Math.imul(x | 0, 0x1f1f1f1f) ^ Math.imul(y | 0, 0x5f356495) ^ Math.imul(seed | 0, 0x27d4eb2d)) | 0) / 4294967296

export const hash1 = (x: number, seed = 0) => hash2(x, 7919, seed)

export function mulberry(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const F2 = 0.5 * (Math.sqrt(3) - 1)
const G2 = (3 - Math.sqrt(3)) / 6
const GX = [1, -1, 1, -1, 1, -1, 0, 0, 0.7071, -0.7071, 0.7071, -0.7071]
const GY = [1, 1, -1, -1, 0, 0, 1, -1, 0.7071, 0.7071, -0.7071, -0.7071]

export class Noise {
  private perm = new Uint8Array(512)
  private pm12 = new Uint8Array(512)
  constructor(public readonly seed: number) {
    const r = mulberry(seed)
    const p = Array.from({ length: 256 }, (_, i) => i)
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r() * (i + 1))
      ;[p[i], p[j]] = [p[j], p[i]]
    }
    for (let i = 0; i < 512; i++) {
      this.perm[i] = p[i & 255]
      this.pm12[i] = this.perm[i] % 12
    }
  }

  /** 2D simplex, about -1..1 */
  s2(x: number, y: number): number {
    const { perm, pm12 } = this
    const s = (x + y) * F2
    const i = Math.floor(x + s)
    const j = Math.floor(y + s)
    const t = (i + j) * G2
    const x0 = x - (i - t)
    const y0 = y - (j - t)
    const i1 = x0 > y0 ? 1 : 0
    const j1 = 1 - i1
    const x1 = x0 - i1 + G2
    const y1 = y0 - j1 + G2
    const x2 = x0 - 1 + 2 * G2
    const y2 = y0 - 1 + 2 * G2
    const ii = i & 255
    const jj = j & 255
    let n = 0
    let t0 = 0.5 - x0 * x0 - y0 * y0
    if (t0 > 0) {
      const g = pm12[ii + perm[jj]]
      t0 *= t0
      n += t0 * t0 * (GX[g] * x0 + GY[g] * y0)
    }
    let t1 = 0.5 - x1 * x1 - y1 * y1
    if (t1 > 0) {
      const g = pm12[ii + i1 + perm[jj + j1]]
      t1 *= t1
      n += t1 * t1 * (GX[g] * x1 + GY[g] * y1)
    }
    let t2 = 0.5 - x2 * x2 - y2 * y2
    if (t2 > 0) {
      const g = pm12[ii + 1 + perm[jj + 1]]
      t2 *= t2
      n += t2 * t2 * (GX[g] * x2 + GY[g] * y2)
    }
    return 70 * n
  }

  fbm(x: number, y: number, oct: number, gain = 0.5, lac = 2.03): number {
    let a = 1
    let s = 0
    let n = 0
    for (let o = 0; o < oct; o++) {
      s += a * this.s2(x, y)
      n += a
      a *= gain
      x = x * lac + 17.3
      y = y * lac - 9.1
    }
    return s / n
  }

  /** 1D gradient noise with a quintic fade (C2, so road curvature stays continuous), about -1..1 */
  n1(x: number, channel = 0): number {
    const i = Math.floor(x)
    const f = x - i
    const u = f * f * f * (f * (f * 6 - 15) + 10)
    const a = (hash2(i, channel, this.seed) * 2 - 1) * f
    const b = (hash2(i + 1, channel, this.seed) * 2 - 1) * (f - 1)
    return (a + (b - a) * u) * 2.6
  }
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const sstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** Frame-rate independent smoothing factor */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)
