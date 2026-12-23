import * as THREE from 'three'
import { clamp, mulberry } from '../core/noise'
import { KIND } from './kinds'

/*
 * Plants and rocks, grown from a seed. Each is one geometry with up to three material groups:
 * 0 bark, 1 foliage cards, 2 solid (vertex coloured).
 */

type V = THREE.Vector3
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)

class Builder {
  pos: number[] = []
  nor: number[] = []
  uv: number[] = []
  col: number[] = []
  idx: number[][] = [[], [], []]

  vert(p: V, n: V, u: number, v: number, c: number | [number, number, number]) {
    this.pos.push(p.x, p.y, p.z)
    this.nor.push(n.x, n.y, n.z)
    this.uv.push(u, v)
    if (typeof c === 'number') this.col.push(c, c, c)
    else this.col.push(...c)
    return this.pos.length / 3 - 1
  }

  /** Tapered tube along a path. bark: 0 oak, 1 birch */
  tube(path: V[], radii: number[], sides: number, bark: number, group = 0, color: number | [number, number, number] = 1, ao = 0) {
    const n = path.length
    let prev = v3(1, 0, 0)
    const base = this.pos.length / 3
    let len = 0
    for (let i = 0; i < n; i++) {
      const t = path[Math.min(i + 1, n - 1)].clone().sub(path[Math.max(i - 1, 0)]).normalize()
      const a = prev.clone().addScaledVector(t, -prev.dot(t)).normalize()
      if (a.lengthSq() < 0.5) a.set(0, 0, 1)
      prev = a
      const b = t.clone().cross(a)
      if (i) len += path[i].distanceTo(path[i - 1])
      for (let s = 0; s <= sides; s++) {
        const th = (s / sides) * Math.PI * 2
        const d = a.clone().multiplyScalar(Math.cos(th)).addScaledVector(b, Math.sin(th))
        const p = path[i].clone().addScaledVector(d, radii[i])
        const shade = ao ? clamp(1 - ao * (i / n), 0.3, 1) : 1
        const u = (bark ? 0.52 : 0.02) + 0.46 * (s / sides)
        this.vert(p, d, u, len * 0.32, typeof color === 'number' ? color * shade : color)
      }
    }
    for (let i = 0; i < n - 1; i++)
      for (let s = 0; s < sides; s++) {
        const a = base + i * (sides + 1) + s
        const c = a + sides + 1
        this.idx[group].push(a, a + 1, c, a + 1, c + 1, c)
      }
  }

  /** Foliage card centred at c. Normals come from the crown, not the card, so a tree shades as one soft volume. */
  card(c: V, right: V, up: V, cell: number, crown: V, ao: number, bend = 0) {
    const u0 = (cell % 4) / 4 + 0.003
    const v1 = 1 - Math.floor(cell / 4) / 2 - 0.004
    const u1 = u0 + 0.244
    const v0 = v1 - 0.492
    const q: [number, number, number, number][] = [[-1, -1, u0, v0], [1, -1, u1, v0], [1, 1, u1, v1], [-1, 1, u0, v1]]
    const id = q.map(([a, b, u, v]) => {
      const p = c.clone().addScaledVector(right, a).addScaledVector(up, b)
      if (bend && a > 0) p.y -= bend
      const n = p.clone().sub(crown).normalize()
      n.y += 0.35
      n.normalize()
      return this.vert(p, n, u, v, ao)
    })
    this.idx[1].push(id[0], id[1], id[2], id[0], id[2], id[3])
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    let s = 0
    const all: number[] = []
    this.idx.forEach((ix, k) => {
      if (!ix.length) return
      g.addGroup(s, ix.length, k)
      for (const i of ix) all.push(i)
      s += ix.length
    })
    g.setIndex(all)
    g.computeBoundingBox()
    g.computeBoundingSphere()
    return g
  }
}

interface BroadSpec {
  seed: number
  height: number
  trunk: number
  radius: number
  split: number
  limbs: number
  crown: [number, number]
  cell: number
  bark: number
  cards: number
  size: [number, number]
  up: number
  droop?: number
  lobes?: number
  /** darkens the bark (cherries are near-black) */
  tone?: number
  /** how much longer than wide drooping cards are */
  stretch?: number
}

function broadleaf(s: BroadSpec): THREE.BufferGeometry {
  const r = mulberry(s.seed)
  const rr = (a: number, b: number) => a + (b - a) * r()
  const b = new Builder()
  const centre = v3(0, s.height * (1 - s.crown[1] / s.height) - 0.1, 0)
  centre.y = s.height - s.crown[1]
  const lean = v3(rr(-0.06, 0.06), 0, rr(-0.06, 0.06))
  const trunk: V[] = []
  const tr: number[] = []
  const steps = 6
  const top = s.height * s.split
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    trunk.push(v3(lean.x * t * top * 2 + 0.12 * Math.sin(t * 5 + s.seed), top * t - 0.3 * (i === 0 ? 1 : 0), lean.z * t * top * 2 + 0.1 * Math.cos(t * 4)))
    tr.push(s.radius * (1 - 0.42 * t) * (i === 0 ? 1.55 : i === 1 ? 1.08 : 1))
  }
  b.tube(trunk, tr, 8, s.bark, 0, s.tone ?? 1)
  const tips: V[] = []
  const inside = (p: V) => {
    const d = p.clone().sub(centre)
    return Math.hypot(d.x / s.crown[0], d.y / s.crown[1], d.z / s.crown[0])
  }
  const branch = (from: V, dir: V, len: number, rad: number, depth: number) => {
    const path = [from.clone()]
    const rads = [rad]
    let p = from.clone()
    let d = dir.clone()
    const n = depth === 0 ? 4 : 2
    for (let i = 1; i <= n; i++) {
      d.add(v3(rr(-0.28, 0.28), rr(-0.08, 0.3) * s.up, rr(-0.28, 0.28))).normalize()
      p = p.clone().addScaledVector(d, len / n)
      // keep every twig inside the leaves
      const k = inside(p)
      if (k > 0.8 && p.y > centre.y - s.crown[1] * 0.6) p = centre.clone().addScaledVector(p.clone().sub(centre), 0.8 / k)
      path.push(p)
      rads.push(Math.max(0.018, rad * (1 - (0.62 * i) / n)))
      if (depth > 0) tips.push(p.clone())
    }
    b.tube(path, rads, depth === 0 ? 5 : 3, s.bark, 0, (depth > 0 ? 0.8 : 0.92) * (s.tone ?? 1))
    if (depth < 2) {
      const k = depth === 0 ? 4 : 2
      for (let i = 0; i < k; i++) {
        const at = path[Math.min(path.length - 1, 1 + Math.floor(rr(0.6, 1) * (path.length - 1)))]
        const nd = d.clone().add(v3(rr(-0.95, 0.95), rr(-0.35, 0.6) * s.up, rr(-0.95, 0.95))).normalize()
        branch(at, nd, len * rr(0.5, 0.72), rads[rads.length - 1] * 1.15, depth + 1)
      }
    }
  }
  const start = trunk[steps]
  for (let i = 0; i < s.limbs; i++) {
    const a = (i / s.limbs) * Math.PI * 2 + rr(-0.35, 0.35)
    const up = rr(0.55, 1.25) * s.up
    const from = i < 2 ? start : trunk[steps - 1 - (i % 2)].clone().lerp(start, r())
    branch(from, v3(Math.cos(a), up, Math.sin(a)).normalize(), s.crown[0] * rr(0.72, 0.98), tr[steps] * rr(0.5, 0.7), 0)
  }
  branch(start, v3(rr(-0.2, 0.2), 1, rr(-0.2, 0.2)).normalize(), (s.height - top) * 0.72, tr[steps] * 0.75, 0)

  // the crown is a handful of overlapping lobes; leaves grow on their surfaces, which gives clumps, gaps and shadow
  const lobes: { c: V; r: number }[] = [{ c: centre.clone().add(v3(0, s.crown[1] * 0.12, 0)), r: 0.62 }]
  const ring = s.lobes ?? 7
  for (let i = 0; i < ring; i++) {
    const a = (i / ring) * Math.PI * 2 * 1.618 + rr(-0.3, 0.3)
    const y = -0.52 + (1.16 * i) / (ring - 1) + rr(-0.1, 0.1)
    const q = Math.sqrt(Math.max(0.05, 1 - y * y)) * rr(0.5, 0.66)
    lobes.push({ c: centre.clone().add(v3(Math.cos(a) * q * s.crown[0], y * s.crown[1] * 0.74, Math.sin(a) * q * s.crown[0])), r: rr(0.36, 0.5) })
  }
  for (let i = 0; i < s.cards; i++) {
    const l = i % 5 === 0 ? lobes[0] : lobes[1 + (i % ring)]
    const ya = rr(-0.75, 1)
    const a = r() * Math.PI * 2
    const q = Math.sqrt(1 - ya * ya)
    const d = v3(Math.cos(a) * q, ya, Math.sin(a) * q)
    const k = rr(0.78, 1.04) * l.r
    let c = l.c.clone().add(v3(d.x * k * s.crown[0], d.y * k * s.crown[1] * 0.92, d.z * k * s.crown[0]))
    if (i % 4 === 0 && tips.length) c = tips[Math.floor(r() * tips.length)].clone().add(v3(rr(-0.6, 0.6), rr(-0.3, 0.6), rr(-0.6, 0.6)))
    let buried = 0
    for (const o of lobes) {
      if (o === l) continue
      const e = c.clone().sub(o.c)
      const t = Math.hypot(e.x / s.crown[0], e.y / s.crown[1], e.z / s.crown[0]) / o.r
      if (t < 1) buried = Math.max(buried, 1 - t)
    }
    if (buried > 0.45 && i % 4) continue
    const facing = d.clone().add(v3(rr(-0.7, 0.7), rr(-0.3, 0.8), rr(-0.7, 0.7))).normalize()
    const right = v3(0, 1, 0).cross(facing)
    if (right.lengthSq() < 0.01) right.set(1, 0, 0)
    right.normalize()
    const up = facing.clone().cross(right).normalize()
    const roll = s.droop ? rr(-0.35, 0.35) : r() * Math.PI * 2
    const R = right.clone().multiplyScalar(Math.cos(roll)).addScaledVector(up, Math.sin(roll))
    const Up = up.clone().multiplyScalar(Math.cos(roll)).addScaledVector(right, -Math.sin(roll))
    const sz = rr(s.size[0], s.size[1]) * 0.5
    const ao = clamp(0.66 + 0.26 * ya + 0.22 * ((c.y - centre.y) / s.crown[1]) - 0.7 * buried, 0.26, 1.1)
    // shade from a point between the lobe's middle and the whole crown's
    b.card(c, R.multiplyScalar(sz), Up.multiplyScalar(sz * (s.droop ? s.stretch ?? 1.35 : 1)), s.cell, l.c.clone().lerp(centre, 0.35).add(v3(0, -0.6, 0)), ao)
  }
  return b.build()
}

function spruce(seed: number, H: number, R: number, levels: number, cell: number, bare: number, bark: number | [number, number, number] = 0.8): THREE.BufferGeometry {
  const r = mulberry(seed)
  const rr = (a: number, b: number) => a + (b - a) * r()
  const b = new Builder()
  b.tube([v3(0, -0.3, 0), v3(0, 0.6, 0), v3(0.03, H * 0.5, 0.02), v3(0, H * 0.97, 0)], [H * 0.021, H * 0.016, H * 0.009, 0.015], 6, 0, 0, bark)
  for (let l = 0; l < levels; l++) {
    const t = l / (levels - 1)
    const y = H * (bare + (0.975 - bare) * Math.pow(t, 0.9))
    const len = R * Math.pow(1 - t, 0.82) * rr(0.86, 1.1) + 0.28
    const n = Math.max(4, Math.round(8 - 3.5 * t))
    const off = r() * 6.28
    for (let i = 0; i < n; i++) {
      const a = off + (i / n) * Math.PI * 2 + rr(-0.18, 0.18)
      const L = len * rr(0.82, 1.12)
      const droop = 0.1 + 0.34 * (1 - t) + rr(-0.06, 0.06)
      const dir = v3(Math.cos(a), -droop, Math.sin(a)).normalize()
      const side = v3(-Math.sin(a), 0, Math.cos(a))
      const mid = v3(0, y, 0).addScaledVector(dir, L * 0.5)
      const ao = clamp(0.62 + 0.4 * t + rr(-0.06, 0.06), 0.45, 1.05)
      for (const roll of [0.62, -0.62]) {
        const up = side.clone().multiplyScalar(Math.cos(roll)).add(v3(0, Math.sin(roll), 0))
        b.card(mid, dir.clone().multiplyScalar(L * 0.5), up.multiplyScalar(L * 0.46), cell, v3(0, y - L * 0.5, 0), ao, L * 0.07)
      }
    }
  }
  // leader
  for (const a of [0, 1.57]) b.card(v3(0, H * 0.95, 0), v3(0, H * 0.07, 0), v3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(H * 0.035), cell, v3(0, H * 0.8, 0), 1.05)
  return b.build()
}

function pine(seed: number): THREE.BufferGeometry {
  const r = mulberry(seed)
  const rr = (a: number, b: number) => a + (b - a) * r()
  const b = new Builder()
  const H = 15
  const tr = [v3(0, -0.3, 0), v3(0.1, 1, 0), v3(0.25, H * 0.35, 0.1), v3(0.05, H * 0.7, 0.2), v3(0.3, H * 0.95, 0)]
  b.tube(tr, [0.42, 0.28, 0.22, 0.14, 0.04], 7, 0, 0, 1.1)
  const centre = v3(0.1, H * 0.74, 0)
  for (let i = 0; i < 17; i++) {
    const t = i / 16
    const y = H * (0.48 + 0.5 * t)
    const a = i * 2.4 + rr(-0.3, 0.3)
    const L = (3.4 * Math.sin(Math.PI * (0.28 + 0.66 * t)) + 0.5) * rr(0.75, 1.15)
    const s = v3(0.15, y, 0.05)
    const e = s.clone().add(v3(Math.cos(a) * L, rr(0.15, 0.9), Math.sin(a) * L))
    b.tube([s, s.clone().lerp(e, 0.5).add(v3(0, -0.15, 0)), e], [0.09, 0.06, 0.02], 4, 0, 0, 0.9)
    const n = 7
    for (let k = 0; k < n; k++) {
      const p = s.clone().lerp(e, rr(0.45, 1.08)).add(v3(rr(-0.6, 0.6), rr(-0.1, 0.55), rr(-0.6, 0.6)))
      const az = a + rr(-1.2, 1.2)
      const dir = v3(Math.cos(az), rr(-0.1, 0.5), Math.sin(az)).normalize()
      const side = v3(-Math.sin(az), rr(-0.7, 0.7), Math.cos(az)).normalize()
      const L2 = rr(0.8, 1.25)
      b.card(p, dir.multiplyScalar(L2), side.multiplyScalar(L2 * 0.85), 3, centre, clamp(0.62 + 0.4 * ((p.y - H * 0.5) / (H * 0.5)), 0.5, 1.05))
    }
  }
  return b.build()
}

function bush(seed: number): THREE.BufferGeometry {
  const r = mulberry(seed)
  const rr = (a: number, b: number) => a + (b - a) * r()
  const b = new Builder()
  const c = v3(0, 0.35, 0)
  for (let i = 0; i < 26; i++) {
    const a = r() * 6.283
    const y = rr(0.0, 1)
    const q = Math.sqrt(1 - y * y * 0.85)
    const p = v3(Math.cos(a) * q * 0.85, 0.22 + y * 0.8, Math.sin(a) * q * 0.85)
    const f = p.clone().sub(c).normalize().add(v3(rr(-0.6, 0.6), rr(-0.2, 0.8), rr(-0.6, 0.6))).normalize()
    const right = v3(0, 1, 0).cross(f).normalize()
    const up = f.clone().cross(right)
    const s = rr(0.42, 0.62)
    b.card(p, right.multiplyScalar(s), up.multiplyScalar(s), 4, v3(0, -0.2, 0), clamp(0.42 + 0.6 * y, 0.35, 1.05))
  }
  return b.build()
}

function crossed(cell: number, n: number, w: number, h: number, tilt: number, seed: number): THREE.BufferGeometry {
  const r = mulberry(seed)
  const b = new Builder()
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI + r() * 0.4
    const dir = v3(Math.cos(a), 0, Math.sin(a))
    const lean = v3(-Math.sin(a) * tilt * (r() - 0.5) * 2, 1, Math.cos(a) * tilt * (r() - 0.5) * 2).normalize()
    b.card(lean.clone().multiplyScalar(h * 0.5), dir.multiplyScalar(w * 0.5), lean.multiplyScalar(h * 0.5), cell, v3(0, -0.8, 0), 1)
  }
  return b.build()
}

function rock(seed: number, flat: number): THREE.BufferGeometry {
  const r = mulberry(seed)
  const g = new THREE.IcosahedronGeometry(1, 3)
  const planes = Array.from({ length: 11 }, () => {
    const n = v3(r() * 2 - 1, (r() * 2 - 1) * 0.8, r() * 2 - 1).normalize()
    return { n, d: 0.58 + r() * 0.3 }
  })
  const p = g.attributes.position as THREE.BufferAttribute
  const v = v3()
  const b = new Builder()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const s = Math.sin(v.x * 7 + seed) * Math.cos(v.z * 6) * 0.035 + Math.sin(v.y * 11 + v.x * 5) * 0.022
    let k = 1
    // cut flat faces into the ball
    for (const q of planes) {
      const t = v.dot(q.n)
      if (t > 1e-3) k = Math.min(k, q.d / t)
    }
    v.multiplyScalar(k + s)
    p.setXYZ(i, v.x * 1.15, v.y * flat, v.z * 0.95)
  }
  g.computeVertexNormals()
  const n = g.attributes.normal as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i)
    b.vert(v3(p.getX(i), y + flat * 0.35, p.getZ(i)), v3(n.getX(i), n.getY(i), n.getZ(i)), p.getX(i), p.getZ(i), clamp(0.78 + 0.35 * (y / flat), 0.5, 1.1))
    b.idx[2].push(i)
  }
  return b.build()
}

function cactus(): THREE.BufferGeometry {
  const b = new Builder()
  const ribs = 20
  const limb = (path: V[], rad: number) => {
    const base = b.pos.length / 3
    let prev = v3(1, 0, 0)
    const pts: V[] = []
    const rads: number[] = []
    path.forEach((p) => {
      pts.push(p)
      rads.push(rad)
    })
    const end = path[path.length - 1]
    const dir = end.clone().sub(path[path.length - 2]).normalize()
    for (const [k, f] of [[0.4, 0.92], [0.75, 0.66], [0.97, 0.22]]) {
      pts.push(end.clone().addScaledVector(dir, rad * k))
      rads.push(rad * f)
    }
    pts.forEach((p, i) => {
      const t = pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(i - 1, 0)]).normalize()
      const a = prev.clone().addScaledVector(t, -prev.dot(t)).normalize()
      prev = a
      const c = t.clone().cross(a)
      for (let s = 0; s <= ribs; s++) {
        const th = (s / ribs) * Math.PI * 2
        const ridge = s % 2 === 0 ? 1 : 0.8
        const d = a.clone().multiplyScalar(Math.cos(th)).addScaledVector(c, Math.sin(th))
        const g = s % 2 === 0 ? 1.25 : 0.72
        b.vert(p.clone().addScaledVector(d, rads[i] * ridge), d, 0, 0, [0.13 * g, 0.2 * g, 0.085 * g])
      }
    })
    for (let i = 0; i < pts.length - 1; i++)
      for (let s = 0; s < ribs; s++) {
        const a = base + i * (ribs + 1) + s
        const c = a + ribs + 1
        b.idx[2].push(a, a + 1, c, a + 1, c + 1, c)
      }
  }
  limb([v3(0, -0.3, 0), v3(0, 1.6, 0), v3(0.04, 3.2, 0.02), v3(0.02, 4.7, 0.03)], 0.27)
  limb([v3(0.15, 1.8, 0), v3(0.62, 1.86, 0.05), v3(0.86, 2.2, 0.06), v3(0.88, 3.5, 0.06)], 0.17)
  limb([v3(-0.12, 2.3, 0), v3(-0.56, 2.33, -0.06), v3(-0.76, 2.62, -0.08), v3(-0.78, 3.35, -0.08)], 0.16)
  return b.build()
}

/** A clump of bamboo: tall jointed canes leaning out, leaves on their upper halves */
function bamboo(seed: number): THREE.BufferGeometry {
  const r = mulberry(seed)
  const rr = (a: number, b: number) => a + (b - a) * r()
  const b = new Builder()
  const n = 9
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + rr(-0.4, 0.4)
    const d = rr(0.1, 0.9)
    const H = rr(12.5, 18)
    const lean = rr(0.03, 0.12)
    const rad = rr(0.055, 0.09)
    const path: V[] = []
    const rads: number[] = []
    const segs = 10
    for (let i = 0; i <= segs; i++) {
      const t = i / segs
      const off = d + lean * H * t + 0.9 * lean * H * t * t * t
      path.push(v3(Math.cos(a) * off, -0.3 + H * t, Math.sin(a) * off))
      // a slight swelling at every node
      rads.push(rad * (1 - 0.55 * t) * (i % 2 === 0 ? 1.08 : 0.96))
    }
    const g = rr(0.75, 1)
    b.tube(path, rads, 5, 1, 0, [0.48 * g, 0.62 * g, 0.26 * g])
    const top = path[segs]
    const centre = path[Math.floor(segs * 0.6)]
    for (let i = 0; i < 15; i++) {
      const t = rr(0.45, 1)
      const p = path[Math.round(t * segs)].clone().add(v3(rr(-0.7, 0.7), rr(-0.4, 0.3), rr(-0.7, 0.7)))
      const az = r() * Math.PI * 2
      const dir = v3(Math.cos(az), rr(-0.5, 0.1), Math.sin(az)).normalize()
      const side = v3(-Math.sin(az), rr(-0.3, 0.3), Math.cos(az)).normalize()
      const L = rr(0.85, 1.3) * (1.2 - 0.4 * t)
      b.card(p, dir.multiplyScalar(L), side.multiplyScalar(L * 0.7), 2, centre, clamp(0.6 + 0.45 * t, 0.5, 1.05), L * 0.25)
    }
    b.card(top, v3(0.5, 0, 0), v3(0, 0.6, 0), 2, centre, 1.05)
  }
  return b.build()
}

/** A trained black pine: a twisting trunk and flat clouds of needles on level branches */
function kuromatsu(seed: number): THREE.BufferGeometry {
  const r = mulberry(seed)
  const rr = (a: number, b: number) => a + (b - a) * r()
  const b = new Builder()
  const H = 9
  const trunk = [v3(0, -0.3, 0), v3(0.3, 1.6, 0.1), v3(-0.25, 3.4, 0.3), v3(0.5, 5.4, 0.1), v3(0.2, 7.2, -0.3), v3(0.6, H, -0.2)]
  b.tube(trunk, [0.42, 0.32, 0.26, 0.2, 0.13, 0.05], 8, 0, 0, [0.62, 0.48, 0.4])
  const pads = 8
  for (let k = 0; k < pads; k++) {
    const t = k / (pads - 1)
    const y = 3.2 + t * 5.6
    const a = k * 2.39 + rr(-0.3, 0.3)
    const L = (3.6 - 2.2 * t) * rr(0.8, 1.15)
    const s = trunk[Math.min(5, 1 + Math.floor(t * 4))].clone()
    s.y = y - 0.3
    const e = s.clone().add(v3(Math.cos(a) * L, rr(-0.2, 0.4), Math.sin(a) * L))
    b.tube([s, s.clone().lerp(e, 0.5).add(v3(0, 0.2, 0)), e], [0.12, 0.08, 0.04], 5, 0, 0, [0.55, 0.42, 0.35])
    // the pad: cards lying nearly flat, layered
    const R = (1.5 - 0.5 * t) * rr(0.85, 1.15)
    for (let i = 0; i < 16; i++) {
      const q = r() * Math.PI * 2
      const dd = Math.sqrt(r()) * R * 0.75
      const p = e.clone().add(v3(Math.cos(q) * dd, rr(-0.12, 0.3), Math.sin(q) * dd))
      const right = v3(Math.cos(q + 1.2), rr(-0.15, 0.15), Math.sin(q + 1.2)).normalize().multiplyScalar(R * rr(0.55, 0.8))
      const fwd = v3(Math.cos(q + 2.8), rr(0.1, 0.45), Math.sin(q + 2.8)).normalize().multiplyScalar(R * rr(0.45, 0.65))
      b.card(p, right, fwd, 3, e.clone().add(v3(0, -0.8, 0)), clamp(0.6 + 0.3 * t + (p.y - e.y) * 0.6, 0.45, 1.05))
    }
  }
  return b.build()
}

/** A clipped azalea: a low dome of small leaves */
function tsutsuji(seed: number): THREE.BufferGeometry {
  const r = mulberry(seed)
  const rr = (a: number, b: number) => a + (b - a) * r()
  const b = new Builder()
  const c = v3(0, 0.1, 0)
  for (let i = 0; i < 34; i++) {
    const a = r() * 6.283
    const y = rr(0.05, 1)
    const q = Math.sqrt(1 - y * y * 0.8)
    const p = v3(Math.cos(a) * q * 0.75, 0.12 + y * 0.62, Math.sin(a) * q * 0.75)
    const f = p.clone().sub(c).normalize().add(v3(rr(-0.4, 0.4), rr(0, 0.5), rr(-0.4, 0.4))).normalize()
    const right = v3(0, 1, 0).cross(f).normalize()
    const up = f.clone().cross(right)
    const s = rr(0.36, 0.5)
    b.card(p, right.multiplyScalar(s), up.multiplyScalar(s), 7, v3(0, -0.3, 0), clamp(0.5 + 0.55 * y, 0.4, 1.05))
  }
  return b.build()
}

export function growAll(): THREE.BufferGeometry[] {
  const g: THREE.BufferGeometry[] = []
  g[KIND.oak] = broadleaf({ seed: 12, height: 12.5, trunk: 1, radius: 0.46, split: 0.3, limbs: 6, crown: [5.6, 4.7], cell: 0, bark: 0, cards: 440, size: [1.5, 2.4], lobes: 9, up: 0.8 })
  g[KIND.maple] = broadleaf({ seed: 31, height: 14.5, trunk: 1, radius: 0.36, split: 0.34, limbs: 5, crown: [4.5, 5.4], cell: 7, bark: 0, cards: 420, size: [1.4, 2.2], lobes: 9, up: 1.15 })
  g[KIND.birch] = broadleaf({ seed: 47, height: 14.5, trunk: 1, radius: 0.2, split: 0.36, limbs: 5, crown: [3.3, 5.5], cell: 1, bark: 1, cards: 330, size: [1.2, 2.0], lobes: 8, up: 1.25, droop: 1 })
  g[KIND.spruce] = spruce(5, 16, 3.5, 17, 2, 0.07)
  g[KIND.pine] = pine(8)
  g[KIND.cactus] = cactus()
  g[KIND.bush] = bush(3)
  g[KIND.fern] = crossed(5, 4, 1.5, 1.0, 0.5, 4)
  g[KIND.dry] = crossed(6, 3, 1.3, 1.0, 0.25, 6)
  g[KIND.rock] = rock(21, 0.78)
  g[KIND.slab] = rock(64, 0.46)
  const cherry = { seed: 71, height: 9.4, trunk: 1, radius: 0.36, split: 0.24, limbs: 7, crown: [6.4, 3.2] as [number, number], cell: 0, bark: 0, cards: 560, size: [1.5, 2.3] as [number, number], lobes: 11, up: 0.42, tone: 0.5 }
  g[KIND.sakura] = broadleaf(cherry)
  g[KIND.sakuraLeaf] = broadleaf({ ...cherry, cell: 7, cards: 470, size: [1.4, 2.1] })
  g[KIND.sakuraBare] = broadleaf({ ...cherry, cards: 0 })
  g[KIND.shidare] = broadleaf({ seed: 83, height: 10, trunk: 1, radius: 0.34, split: 0.32, limbs: 6, crown: [4.8, 4.6], cell: 1, bark: 0, cards: 420, size: [1.6, 2.6], lobes: 9, up: 0.95, droop: 1, stretch: 2.1, tone: 0.5 })
  g[KIND.bamboo] = bamboo(91)
  g[KIND.kuromatsu] = kuromatsu(97)
  g[KIND.sugi] = spruce(101, 24, 2.3, 26, 4, 0.28, [0.7, 0.42, 0.3])
  const maple = { seed: 107, height: 7.6, trunk: 1, radius: 0.2, split: 0.3, limbs: 6, crown: [4.2, 3.2] as [number, number], cell: 5, bark: 0, cards: 430, size: [1.1, 1.7] as [number, number], lobes: 9, up: 0.75, tone: 0.75 }
  g[KIND.momiji] = broadleaf(maple)
  g[KIND.momijiBare] = broadleaf({ ...maple, cards: 0 })
  g[KIND.ginkgo] = broadleaf({ seed: 113, height: 14, trunk: 1, radius: 0.3, split: 0.22, limbs: 6, crown: [3.4, 6], cell: 5, bark: 0, cards: 430, size: [1.3, 1.9], lobes: 9, up: 1.35, tone: 0.8 })
  g[KIND.sasa] = crossed(6, 5, 1.3, 0.9, 0.45, 9)
  g[KIND.tsutsuji] = tsutsuji(15)
  return g
}
