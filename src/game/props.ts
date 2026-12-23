import { hash2, sstep } from '../core/noise'
import { J, PROP } from './kinds'
import { RUN, cityLots, cityStreetAt, crossingAt, townLots } from './plan'
import { DS } from './RoadPath'
import type { Surface, TerrainField } from './TerrainField'

/*
 * Buildings and roadside objects for one run of road, as flat records the main thread instances:
 * kind, x, y, z, rotation, sx, sy, sz, r, g, b, variant. Everything faces the road, the way people build.
 */

type RGB = [number, number, number]
const L = (r: number, g: number, b: number): RGB => [r, g, b]

const VERMILION = L(0.72, 0.1, 0.03)
const STONE = L(0.36, 0.35, 0.33)
const WALLS = [L(0.62, 0.58, 0.5), L(0.7, 0.68, 0.62), L(0.5, 0.47, 0.42), L(0.58, 0.54, 0.46), L(0.42, 0.4, 0.38)]
const ROOFS = [L(0.16, 0.17, 0.19), L(0.2, 0.19, 0.18), L(0.12, 0.16, 0.2), L(0.24, 0.13, 0.1), L(0.14, 0.15, 0.15)]
/** plaster above the lattice: cream, white, ochre, and dark weathered timber */
const MACHIYA = [L(0.78, 0.72, 0.58), L(0.9, 0.88, 0.82), L(0.7, 0.55, 0.36), L(0.25, 0.17, 0.11), L(0.82, 0.78, 0.66), L(0.3, 0.2, 0.13)]
const FACADES = [L(0.55, 0.53, 0.5), L(0.42, 0.4, 0.38), L(0.6, 0.56, 0.48), L(0.33, 0.33, 0.34), L(0.62, 0.6, 0.58), L(0.5, 0.42, 0.36), L(0.3, 0.32, 0.36)]
const NEON = [L(1, 0.25, 0.3), L(0.25, 0.75, 1), L(1, 0.8, 0.2), L(0.4, 1, 0.5), L(1, 0.4, 0.9), L(1, 0.55, 0.2), L(0.6, 0.5, 1), L(1, 1, 0.95)]
const VENDING = [L(0.8, 0.8, 0.78), L(0.6, 0.08, 0.06), L(0.1, 0.25, 0.6), L(0.85, 0.85, 0.85), L(0.2, 0.45, 0.25)]
/** Korea's country roofs are painted sheet metal: blue, red, green, orange */
const TIN = [L(0.12, 0.3, 0.6), L(0.55, 0.12, 0.08), L(0.14, 0.4, 0.3), L(0.7, 0.36, 0.12), L(0.2, 0.42, 0.62), L(0.45, 0.45, 0.48)]
/** lanterns: red and blue silk */
const CHORONG = [L(0.78, 0.1, 0.06), L(0.12, 0.2, 0.62)]
const DANCHEONG_RED_POST = L(0.5, 0.12, 0.08)
const APT = [L(0.86, 0.85, 0.8), L(0.8, 0.8, 0.78), L(0.84, 0.82, 0.74), L(0.74, 0.76, 0.78)]

/** sign atlas: horizontal boards are cells 0..31, vertical boards 32..63 */
export const SIGNS = {
  /** shop names for horizontal boards */
  shopH: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19],
  guide: [20, 21, 22, 23, 24, 25],
  konbini: 26,
  shopV: Array.from({ length: 28 }, (_, i) => 32 + i),
  /** small square signs live in their own corner of the atlas, numbered from 100 */
  small: { speed40: 100, speed50: 101, stop: 102, crossingAhead: 103, crossbuck: 104, walk: 105 },
}

export function buildPropsJ(f: TerrainField, k: number): Float32Array {
  const out: number[] = []
  if (k < 2) return new Float32Array(0)
  const { path } = f
  const s: Surface = { h: 0, dist: 0, natural: 0 }
  const p = { x: 0, y: 0, z: 0, heading: 0 }
  const seed = f.seed
  path.ensure((k + 1) * RUN + 4)

  const put = (kind: number, x: number, y: number, z: number, rot: number, sx: number, sy: number, sz: number, c: RGB, v = 0) =>
    out.push(kind, x, y, z, rot, sx, sy, sz, c[0], c[1], c[2], v)
  const ground = (x: number, z: number) => f.surface(x, z, 2, s).h
  /** rotation that turns a model's front (its -z side) to face direction (dx, dz) */
  const facing = (dx: number, dz: number) => Math.atan2(-dx, -dz)
  /** a point beside the road at metres m along it, lat metres out */
  const at = (m: number, lat: number) => path.at(m / DS, lat, p)
  /** facing the road from side `side` */
  const toRoad = (side: number, th: number) => facing(-side * Math.cos(th), -side * Math.sin(th))
  /** facing traffic coming towards it */
  const toTraffic = (th: number) => facing(-Math.sin(th), Math.cos(th))
  const h = (a: number, b: number) => hash2(k * 131 + a, b, seed + 911)

  const m0 = k * RUN * DS
  const m1 = m0 + RUN * DS
  const plans = [f.plan.at(k * RUN, -1), f.plan.at(k * RUN, 1)] as const
  const place = plans[0].place
  const w = f.plan.weights(k)

  // poles and wires along one side of country roads, both sides in the city
  const poled = plans[0].use === 'city' || ((place === J.satoyama || place === J.fuji || place === J.sakura) && h(1, 1) < (place === J.satoyama ? 0.8 : 0.45))
  if (poled && plans[0].use !== 'gates' && plans[0].use !== 'tunnel' && plans[0].use !== 'crossing') {
    const sides = plans[0].use === 'city' ? [-1, 1] : [h(1, 2) < 0.5 ? -1 : 1]
    for (const side of sides) {
      const lat = (plans[0].use === 'city' ? 7.25 : 6.6) * side
      for (let m = m0; m < m1; m += 36) {
        if (plans[0].use === 'city' && cityStreetAt(f, m / DS, side as -1 | 1)) continue
        at(m, lat)
        const x = p.x
        const z = p.z
        const y = ground(x, z) - 0.1
        put(PROP.pole, x, y, z, facing(Math.cos(p.heading), Math.sin(p.heading)), 1, 1, 1, STONE, h(m, 3) < 0.3 ? 1 : 0)
        at(m + 36, lat)
        const y2 = ground(p.x, p.z) - 0.1
        const dx = p.x - x
        const dz = p.z - z
        put(PROP.wire, x, y, z, Math.atan2(dx, dz), 1, 1, Math.hypot(dx, dz), L(0.03, 0.03, 0.03), y2 - y)
      }
    }
  }

  // road signs on the side you drive on
  const near = f.drive
  if (h(2, 1) < 0.16 && plans[0].use !== 'gates' && plans[0].use !== 'city' && plans[0].use !== 'town') {
    at(m0 + 30, 6.9 * near)
    put(PROP.guide, p.x, ground(p.x, p.z) - 0.1, p.z, toTraffic(p.heading), 1, 1, 1, L(1, 1, 1), SIGNS.guide[Math.floor(h(2, 2) * SIGNS.guide.length)])
  } else if (h(2, 1) > 0.9 && plans[0].use !== 'gates') {
    at(m0 + 55, 6.2 * near)
    // in Korea the mountain roads warn of falling rock; the hanok village asks you to slow down
    const v = f.korea && place === J.fuji && h(2, 3) < 0.5 ? SIGNS.small.crossingAhead : f.korea && plans[0].use === 'town' ? SIGNS.small.crossbuck
      : plans[0].use === 'city' || plans[0].use === 'town' ? SIGNS.small.speed40 : SIGNS.small.speed50
    put(PROP.sign, p.x, ground(p.x, p.z) - 0.05, p.z, toTraffic(p.heading), 1, 1, 1, L(1, 1, 1), v)
  }

  if (f.korea) {
    for (const side of [-1, 1] as const) korean(side)
    return new Float32Array(out)
  }

  for (const side of [-1, 1] as const) {
    const plan = plans[side < 0 ? 0 : 1]
    const r = (a: number) => h(a, side > 0 ? 7 : 8)
    switch (plan.use) {
      case 'shrine': {
        // a torii at the road, an approach lined with lanterns, the hall in a grove of cedars
        const m = m0 + 30 + 50 * r(1)
        at(m, 11.5 * side)
        const th = p.heading
        const rot = toRoad(side, th)
        put(PROP.toriiS, p.x, ground(p.x, p.z) - 0.05, p.z, rot, 1.15, 1.15, 1.15, VERMILION)
        for (const d of [15, 21]) for (const e of [-2.6, 2.6]) {
          at(m + e, d * side)
          put(PROP.toro, p.x, ground(p.x, p.z) - 0.05, p.z, rot, 1, 1, 1, STONE)
        }
        at(m, 36 * side)
        put(PROP.shrine, p.x, ground(p.x, p.z) - 0.4, p.z, rot, 1, 1, 1, r(2) < 0.5 ? L(0.16, 0.24, 0.2) : L(0.2, 0.15, 0.12), r(3) < 0.5 ? 1 : 0)
        at(m + 9, 26 * side)
        put(PROP.hokora, p.x, ground(p.x, p.z) - 0.05, p.z, rot, 1, 1, 1, L(0.3, 0.22, 0.15))
        break
      }
      case 'temple': {
        const m = m0 + 40 + 30 * r(1)
        at(m, 13 * side)
        const rot = toRoad(side, p.heading)
        put(PROP.gate, p.x, ground(p.x, p.z) - 0.3, p.z, rot, 1, 1, 1, r(2) < 0.6 ? VERMILION : L(0.3, 0.2, 0.13))
        // plastered walls either side of the gate
        for (const e of [-1, 1]) for (let q = 0; q < 3; q++) {
          at(m + e * (11 + q * 10), 13.5 * side)
          put(PROP.wall, p.x, ground(p.x, p.z) - 0.4, p.z, toRoad(side, p.heading), 1, 1, 1, L(0.72, 0.64, 0.46))
        }
        at(m, 48 * side)
        put(PROP.shrine, p.x, ground(p.x, p.z) - 0.5, p.z, rot, 1.7, 1.7, 1.7, L(0.16, 0.17, 0.18), 1)
        for (const e of [-3, 3]) {
          at(m + e, 22 * side)
          put(PROP.toro, p.x, ground(p.x, p.z) - 0.05, p.z, rot, 1.1, 1.1, 1.1, STONE)
        }
        break
      }
      case 'pagoda': {
        const m = m0 + 60
        const lat = (place === J.fuji ? 70 : 42) + 25 * r(1)
        at(m, lat * side)
        const rot = toRoad(side, p.heading)
        put(PROP.pagoda, p.x, ground(p.x, p.z) - 0.8, p.z, rot, 1, 1, 1, VERMILION)
        at(m - 8, (lat - 14) * side)
        put(PROP.toro, p.x, ground(p.x, p.z) - 0.05, p.z, rot, 1.2, 1.2, 1.2, STONE)
        at(m, 11 * side)
        put(PROP.toriiS, p.x, ground(p.x, p.z) - 0.05, p.z, rot, 1, 1, 1, VERMILION)
        break
      }
      case 'village':
      case 'farm': {
        const n = plan.use === 'farm' ? 2 : 4 + Math.floor(r(1) * 4)
        for (let q = 0; q < n; q++) {
          const m = m0 + 8 + (q + 0.5) * ((RUN * DS - 16) / n) + (r(10 + q) - 0.5) * 6
          const lat = 15 + 18 * r(20 + q) + (plan.use === 'farm' ? 10 : 0)
          at(m, lat * side)
          const y = ground(p.x, p.z)
          const rot = toRoad(side, p.heading) + (r(30 + q) - 0.5) * 0.25
          const pick = r(40 + q)
          if (plan.use === 'farm' && q === 0) put(PROP.farmhouse, p.x, y - 0.6, p.z, rot, 1, 1, 1, L(0.5, 0.4, 0.26))
          else if (plan.use === 'farm' || pick < 0.18) put(PROP.kura, p.x, y - 0.6, p.z, rot, 1, 1, 1, L(0.85, 0.83, 0.78))
          else if (pick < 0.3 && place === J.satoyama) put(PROP.farmhouse, p.x, y - 0.6, p.z, rot, 0.9, 0.9, 0.9, L(0.5, 0.4, 0.26))
          else put(PROP.house, p.x, y - 0.6, p.z, rot, 0.9 + 0.25 * r(50 + q), 1, 1, WALLS[Math.floor(r(60 + q) * WALLS.length)], Math.floor(r(70 + q) * ROOFS.length))
        }
        if (plan.use === 'village' && r(2) < 0.7) {
          const m = m0 + 20 + 70 * r(3)
          const nV = 1 + Math.floor(r(4) * 3)
          for (let q = 0; q < nV; q++) {
            at(m + q * 1.05, 7.4 * side)
            put(PROP.vending, p.x, ground(p.x, p.z) - 0.05, p.z, toRoad(side, p.heading), 1, 1, 1, VENDING[Math.floor(r(5 + q) * VENDING.length)], q)
          }
        }
        if (plan.use === 'village' && r(6) < 0.4) {
          at(m0 + 100 * r(7) + 10, 9.5 * side)
          put(PROP.hokora, p.x, ground(p.x, p.z) - 0.05, p.z, toRoad(side, p.heading), 1, 1, 1, L(0.3, 0.22, 0.15))
        }
        break
      }
      case 'town': {
        const lots = townLots(f, k, side)
        let lampAt = m0 + 12 * r(1)
        for (const lot of lots) {
          if (lot.gap) continue
          const m = lot.s + lot.w / 2
          at(m, 13.1 * side)
          const rot = toRoad(side, p.heading)
          const tall = lot.seed < 0.3 ? 1.12 : 1
          put(PROP.machiya, p.x, ground(p.x, p.z) - 0.6, p.z, rot, lot.w / 6, tall, 1, MACHIYA[Math.floor(lot.seed * 997) % MACHIYA.length], Math.floor(lot.seed * 7919) % 4)
          if (lot.seed > 0.55) {
            at(m + (lot.seed - 0.75) * lot.w * 0.6, 7.65 * side)
            put(PROP.chochin, p.x, ground(p.x, p.z) + 2.55, p.z, rot, 1, 1, 1, lot.seed > 0.8 ? L(0.85, 0.82, 0.7) : L(0.75, 0.1, 0.05))
          }
        }
        for (; lampAt < m1; lampAt += 26) {
          at(lampAt, 6.9 * side)
          put(PROP.kyotoLamp, p.x, ground(p.x, p.z) - 0.05, p.z, toRoad(side, p.heading), 1, 1, 1, L(0.08, 0.07, 0.06))
        }
        break
      }
      case 'city':
        city(side)
        break
      case 'avenue':
        if (r(1) < 0.18 && place === J.sakura) {
          // a lantern or two under the cherries
          at(m0 + 120 * r(2), 9.2 * side)
          put(PROP.toro, p.x, ground(p.x, p.z) - 0.05, p.z, toRoad(side, p.heading), 0.9, 0.9, 0.9, STONE)
        }
        break
    }
  }

  // in Kyoto, temple and shrine grounds sit behind long plastered walls with a gap at the gate
  for (const side of [-1, 1] as const) {
    const plan = plans[side < 0 ? 0 : 1]
    if (place !== J.kyoto || (plan.use !== 'temple' && plan.use !== 'pagoda' && plan.use !== 'shrine')) continue
    const gate = plan.use === 'temple' ? m0 + 40 + 30 * h(1, side > 0 ? 7 : 8) : plan.use === 'shrine' ? m0 + 30 + 50 * h(1, side > 0 ? 7 : 8) : m0 + 60
    for (let m = m0 + 5; m < m1 - 4; m += 10) {
      if (Math.abs(m - gate) < 9 || (plan.use === 'temple' && Math.abs(m - gate) < 34)) continue
      at(m, 9.8 * side)
      put(PROP.wall, p.x, ground(p.x, p.z) - 0.4, p.z, toRoad(side, p.heading), 1, 1, 1, L(0.74, 0.66, 0.48))
    }
  }

  // a tunnel of gates over the road, lanterns at each end and a shrine at the far end
  if (plans[0].use === 'gates') {
    const a = m0 + 8
    const b = m1 - 6
    for (let m = a; m < b; m += 1.6) {
      at(m, 0)
      put(PROP.toriiL, p.x, path.y[Math.floor(m / DS)] - 0.12, p.z, toTraffic(p.heading), 1, 0.96 + 0.08 * h(Math.floor(m * 10), 9), 1, VERMILION)
    }
    for (const m of [a - 6, b + 4]) for (const side of [-1, 1]) {
      at(m, 6.8 * side)
      put(PROP.toro, p.x, ground(p.x, p.z) - 0.05, p.z, toRoad(side, p.heading), 1, 1, 1, STONE)
    }
    const side = h(3, 3) < 0.5 ? -1 : 1
    at(b + 12, 30 * side)
    put(PROP.shrine, p.x, ground(p.x, p.z) - 0.4, p.z, toRoad(side, p.heading), 1, 1, 1, L(0.2, 0.15, 0.12), 0)
  }

  // the railway: a crossing in the road, signals both sides, tracks out into the fields
  if (plans[0].use === 'crossing') {
    const c = crossingAt(f, k)
    const tx = Math.cos(c.th)
    const tz = Math.sin(c.th)
    put(PROP.deck, c.x, c.y - 0.02, c.z, Math.atan2(tx, tz), 1, 1, 1, L(0.2, 0.2, 0.2))
    for (const side of [-1, 1]) {
      at(c.i * DS + side * 5.5, 5.6 * side)
      put(PROP.signal, p.x, ground(p.x, p.z) - 0.05, p.z, side < 0 ? toTraffic(p.heading) : toTraffic(p.heading) + Math.PI, 1, 1, 1, L(1, 1, 1), SIGNS.small.crossbuck)
      for (let q = 0; q < 32; q++) {
        const d = side * (9 + q * 6)
        const x = c.x + tx * d
        const z = c.z + tz * d
        put(PROP.track, x, ground(x, z) - 0.08, z, Math.atan2(tx, tz), 1, 1, 1, L(0.3, 0.28, 0.25))
      }
    }
    at(c.i * DS - 90, -6.2)
    put(PROP.sign, p.x, ground(p.x, p.z) - 0.05, p.z, toTraffic(p.heading), 1, 1, 1, L(1, 1, 1), SIGNS.small.crossingAhead)
  }

  /** South Korea: the same plan, Korean buildings */
  function korean(side: -1 | 1) {
    const plan = plans[side < 0 ? 0 : 1]
    const r = (a: number) => h(a, side > 0 ? 27 : 28)
    switch (plan.use) {
      case 'pavilion': {
        const m = m0 + 30 + 60 * r(1)
        at(m, (15 + 10 * r(2)) * side)
        put(PROP.pavilion, p.x, ground(p.x, p.z) - 0.4, p.z, toRoad(side, p.heading) + (r(3) - 0.5) * 0.5, 1, 1, 1, DANCHEONG_RED_POST)
        break
      }
      case 'temple': {
        // the first gate by the road, a stone pagoda in the yard, the main hall behind
        const m = m0 + 40 + 30 * r(1)
        at(m, 13 * side)
        const rot = toRoad(side, p.heading)
        put(PROP.iljumun, p.x, ground(p.x, p.z) - 0.3, p.z, rot, 1, 1, 1, L(1, 1, 1))
        for (const e of [-1, 1]) for (let q = 0; q < 2; q++) {
          at(m + e * (9 + q * 10), 13.5 * side)
          put(PROP.dolwall, p.x, ground(p.x, p.z) - 0.4, p.z, rot, 1, 1, 1, L(1, 1, 1))
        }
        at(m, 34 * side)
        put(PROP.stupa, p.x, ground(p.x, p.z) - 0.6, p.z, rot, 1, 1, 1, L(1, 1, 1))
        at(m, 52 * side)
        put(PROP.hall, p.x, ground(p.x, p.z) - 0.6, p.z, rot, 1.35, 1.35, 1.35, L(0.5, 0.12, 0.08))
        break
      }
      case 'pagoda': {
        const m = m0 + 60
        const lat = 30 + 25 * r(1)
        at(m, lat * side)
        put(PROP.stupa, p.x, ground(p.x, p.z) - 0.6, p.z, toRoad(side, p.heading), 1.2, 1.2, 1.2, L(1, 1, 1))
        break
      }
      case 'village':
      case 'farm': {
        const farm = plan.use === 'farm'
        if (farm) {
          // rows of plastic greenhouses out in the fields, a house by the road
          const m = m0 + 10 + 40 * r(1)
          const n = 3 + Math.floor(r(2) * 4)
          const lat = 36 + 14 * r(3)
          for (let q = 0; q < n; q++) {
            // each tunnel runs straight out from the road, the next one alongside it
            at(m + q * 7.4, lat * side)
            put(PROP.vinyl, p.x, ground(p.x, p.z) - 0.15, p.z, toRoad(side, p.heading), 1, 1, 1, L(1, 1, 1))
          }
        }
        const n = farm ? 1 : 4 + Math.floor(r(1) * 4)
        for (let q = 0; q < n; q++) {
          const m = m0 + 8 + (q + 0.5) * ((RUN * DS - 16) / n) + (r(10 + q) - 0.5) * 6
          const lat = 14 + 16 * r(20 + q) + (farm ? 4 : 0)
          at(m, lat * side)
          const y = ground(p.x, p.z)
          const rot = toRoad(side, p.heading) + (r(30 + q) - 0.5) * 0.3
          put(PROP.tinHouse, p.x, y - 0.6, p.z, rot, 0.85 + 0.3 * r(50 + q), 1, 0.9 + 0.2 * r(55 + q), TIN[Math.floor(r(60 + q) * TIN.length)])
          if (r(70 + q) < 0.45) {
            // the crocks stand in the yard, beside the house
            const e = (r(80 + q) < 0.5 ? -1 : 1) * 8
            at(m + e, (lat - 2) * side)
            put(PROP.pots, p.x, ground(p.x, p.z) - 0.1, p.z, rot, 1, 1, 1, L(1, 1, 1))
          }
        }
        break
      }
      case 'town': {
        // a stone street: walls with tiled caps, gateways in them, hanok behind
        const lots = townLots(f, k, side)
        for (const lot of lots) {
          const m = lot.s + lot.w / 2
          at(m, 9.6 * side)
          const rot = toRoad(side, p.heading)
          // the wall runs along the whole street, with a gateway in front of each house
          const segs = Math.max(1, Math.round((lot.w - (lot.gap ? 0 : 2.6)) / 5))
          const seg = (lot.w - (lot.gap ? 0 : 2.6)) / segs
          for (let q = 0; q < segs; q++) {
            const e0 = lot.s + q * seg + (!lot.gap && q >= segs / 2 ? 2.6 : 0)
            at(e0 + seg / 2, 9.6 * side)
            put(PROP.dolwall, p.x, ground(p.x, p.z) - 0.4, p.z, rot, seg / 10, 1, 1, L(1, 1, 1))
          }
          if (lot.gap) continue
          at(m, 17 * side)
          put(PROP.hanok, p.x, ground(p.x, p.z) - 0.5, p.z, rot, Math.min(1.15, lot.w / 14), 1, 1, lot.seed < 0.6 ? L(0.32, 0.2, 0.11) : L(0.42, 0.29, 0.17))
          if (lot.seed > 0.5) {
            // a lantern hung at the gateway
            at(m + 1.5, 9.0 * side)
            put(PROP.chochin, p.x, ground(p.x, p.z) + 2.5, p.z, rot, 1, 1.15, 1, CHORONG[Math.floor(lot.seed * 997) % 2])
          }
          if (lot.seed > 0.82) {
            at(m - 7, 11.5 * side)
            put(PROP.pots, p.x, ground(p.x, p.z) - 0.1, p.z, rot, 0.8, 0.8, 0.8, L(1, 1, 1))
          }
        }
        for (let m = m0 + 12 * r(1); m < m1; m += 24) {
          at(m, 7.2 * side)
          put(PROP.kyotoLamp, p.x, ground(p.x, p.z) - 0.05, p.z, toRoad(side, p.heading), 1, 1, 1, L(0.08, 0.07, 0.06))
        }
        break
      }
      case 'city':
        seoul(side)
        break
    }
  }

  /** Seoul: shops with Hangul boards along the street, apartment towers in ranks behind */
  function seoul(side: -1 | 1) {
    const r = (a: number) => h(a, side > 0 ? 37 : 38)
    const city = sstep(0.4, 0.75, w[J.tokyo])
    for (const lot of cityLots(f, k, side)) {
      const m = lot.s + lot.w / 2
      if (lot.gap) {
        at(m, 4.4 * side)
        put(PROP.street, p.x, ground(p.x, p.z) - 0.04, p.z, toRoad(side, p.heading) + Math.PI, lot.w - 1, 1, 70, L(1, 1, 1))
        continue
      }
      const sd = lot.seed
      if (sd < 0.1) {
        at(m, (8.2 + 7.5) * side)
        put(PROP.konbini, p.x, ground(p.x, p.z) - 0.5, p.z, toRoad(side, p.heading), lot.w / 12, 1, 1, L(0.2, 0.5, 0.95), SIGNS.konbini)
        continue
      }
      const depth = 12 + 8 * hash2(Math.floor(sd * 1e4), 1, 3)
      at(m, (8.2 + depth / 2) * side)
      const rot = toRoad(side, p.heading)
      const y = ground(p.x, p.z) - 0.5
      // low shop buildings packed with signs, floor after floor
      const floors = Math.round((2 + 5 * hash2(Math.floor(sd * 1e4), 2, 4) ** 1.3) * (0.6 + 0.4 * city))
      const H = 4.2 + floors * 3.3
      put(PROP.shop, p.x, y, p.z, rot, lot.w, H + 0.5, depth, FACADES[Math.floor(sd * 7919) % FACADES.length], Math.floor(sd * 1e6) % 997)
      at(m, 8.05 * side)
      put(PROP.neonH, p.x, y + 0.5 + 3.75, p.z, rot, Math.min(1, (lot.w - 1) / 4.2), 1, 1, NEON[Math.floor(sd * 31) % NEON.length], SIGNS.shopH[Math.floor(sd * 2003) % SIGNS.shopH.length])
      // a second board on the floor above: in Seoul the signs climb the building
      if (floors > 2) put(PROP.neonH, p.x, y + 0.5 + 3.75 + 3.3, p.z, rot, Math.min(1, (lot.w - 1) / 4.2), 1, 1, NEON[Math.floor(sd * 47) % NEON.length], SIGNS.shopH[Math.floor(sd * 3011 + 7) % SIGNS.shopH.length])
      const nv = floors > 2 ? 1 + Math.floor(hash2(Math.floor(sd * 1e4), 5, 6) * 2.2) : 0
      for (let q = 0; q < nv; q++) {
        const e = q === 0 ? lot.w / 2 - 0.6 : -lot.w / 2 + 0.6
        at(m + e, 8.75 * side)
        const sh = Math.min(H - 6, 4.6 + 3.5 * hash2(Math.floor(sd * 1e4), q, 7))
        put(PROP.neonV, p.x, y + 0.5 + 4.6 + (sh - 4.6) * 0.5, p.z, rot + Math.PI / 2, 1, 1, 1, NEON[Math.floor(sd * 53 + q * 3) % NEON.length], SIGNS.shopV[(Math.floor(sd * 4111) + q * 7) % SIGNS.shopV.length])
      }
      if (floors > 4 && hash2(Math.floor(sd * 1e4), 8, 9) < 0.2) {
        at(m, (8.2 + 2) * side)
        put(PROP.screen, p.x, y + 0.5 + H + 0.4, p.z, rot, Math.min(1.4, lot.w / 9), 1, 1, L(1, 1, 1), Math.floor(sd * 97))
      }
    }
    for (let m = m0 + 15 * r(1); m < m1; m += 30) {
      if (cityStreetAt(f, m / DS, side)) continue
      at(m, 7.3 * side)
      put(PROP.lamp, p.x, ground(p.x, p.z) - 0.05, p.z, toRoad(side, p.heading), 1, 1, 1, L(0.3, 0.31, 0.32))
    }
    // apartment complexes: identical slabs side by side, each with its block number high on the end wall
    if (r(2) < 0.75 * city + 0.1) {
      const n = 2 + Math.floor(r(3) * 3)
      const lat = 52 + 60 * r(4)
      const hgt = 42 + 30 * r(5)
      const len = 42 + 18 * r(6)
      const no = Math.floor(r(7) * 5)
      for (let q = 0; q < n; q++) {
        at(m0 + 20 + q * (RUN * DS - 30) / n, (lat + 6 * Math.sin(q * 2.1)) * side)
        const y = ground(p.x, p.z) - 1
        const rot = toRoad(side, p.heading)
        put(PROP.apt, p.x, y, p.z, rot, len, hgt, 14, APT[Math.floor(r(8 + q) * APT.length)], Math.floor(r(9 + q) * 997))
        // the number on the face looking at the road, near the top
        const fx = -Math.sin(rot)
        const fz = -Math.cos(rot)
        put(PROP.aptNo, p.x + fx * 7.08, y + hgt - 4.5, p.z + fz * 7.08, rot, 13, 3.2, 1, L(1, 1, 1), 27 + ((no + q) % 5))
      }
    }
    // and further back, more of the same up to the mountains
    const nt = Math.round((2 + 4 * r(20)) * city)
    for (let q = 0; q < nt; q++) {
      const far = 160 + 600 * r(21 + q) ** 1.5
      at(m0 + 120 * r(30 + q), far * side)
      const y = ground(p.x, p.z) - 1
      const tall = r(40 + q)
      const rot = toRoad(side, p.heading) + (r(50 + q) - 0.5) * 0.4
      if (tall > 0.8) put(PROP.tower, p.x, y, p.z, rot, 24 + 16 * r(60 + q), 90 + 110 * tall, 24, FACADES[Math.floor(r(70 + q) * FACADES.length)], Math.floor(r(80 + q) * 997))
      else put(PROP.apt, p.x, y, p.z, rot, 44 + 16 * r(60 + q), 40 + 35 * tall, 14, APT[Math.floor(r(70 + q) * APT.length)], Math.floor(r(80 + q) * 997))
    }
  }

  function city(side: -1 | 1) {
    const r = (a: number) => h(a, side > 0 ? 17 : 18)
    const tokyo = sstep(0.4, 0.75, w[J.tokyo])
    for (const lot of cityLots(f, k, side)) {
      const m = lot.s + lot.w / 2
      if (lot.gap) {
        at(m, 4.4 * side)
        const th = p.heading
        put(PROP.street, p.x, ground(p.x, p.z) - 0.04, p.z, toRoad(side, th) + Math.PI, lot.w - 1, 1, 70, L(1, 1, 1))
        continue
      }
      const sd = lot.seed
      if (sd < 0.09) {
        at(m, (8.2 + 7.5) * side)
        const rot = toRoad(side, p.heading)
        put(PROP.konbini, p.x, ground(p.x, p.z) - 0.5, p.z, rot, lot.w / 12, 1, 1, NEON[Math.floor(sd * 100) % 3 + 1], SIGNS.konbini)
        at(m + lot.w / 2 + 0.6, 7.4 * side)
        put(PROP.vending, p.x, ground(p.x, p.z) - 0.05, p.z, rot, 1, 1, 1, VENDING[Math.floor(sd * 300) % VENDING.length], Math.floor(sd * 50))
        continue
      }
      const depth = 12 + 10 * hash2(Math.floor(sd * 1e4), 1, 3)
      at(m, (8.2 + depth / 2) * side)
      const rot = toRoad(side, p.heading)
      const y = ground(p.x, p.z) - 0.5
      const floors = Math.round((3 + 7 * hash2(Math.floor(sd * 1e4), 2, 4) ** 1.4) * (0.6 + 0.4 * tokyo))
      const H = 4.2 + floors * 3.3
      const kind = floors > 7 && sd > 0.8 ? PROP.flats : PROP.shop
      put(kind, p.x, y, p.z, rot, lot.w, H + 0.5, depth, FACADES[Math.floor(sd * 7919) % FACADES.length], Math.floor(sd * 1e6) % 997)
      // a lit board over the shop front
      at(m, 8.05 * side)
      put(PROP.neonH, p.x, y + 0.5 + 3.75, p.z, rot, Math.min(1, (lot.w - 1) / 4.2), 1, 1, NEON[Math.floor(sd * 31) % NEON.length], SIGNS.shopH[Math.floor(sd * 2003) % SIGNS.shopH.length])
      // vertical signs stick out from the corners so you can read them driving past
      const nv = floors > 3 ? 1 + Math.floor(hash2(Math.floor(sd * 1e4), 5, 6) * 2.2) : 0
      for (let q = 0; q < nv; q++) {
        const e = q === 0 ? lot.w / 2 - 0.6 : -lot.w / 2 + 0.6
        at(m + e, 8.75 * side)
        const sh = Math.min(H - 6, 4.6 + 3.5 * hash2(Math.floor(sd * 1e4), q, 7))
        put(PROP.neonV, p.x, y + 0.5 + 4.6 + (sh - 4.6) * 0.5, p.z, rot + Math.PI / 2, 1, 1, 1, NEON[Math.floor(sd * 53 + q * 3) % NEON.length], SIGNS.shopV[(Math.floor(sd * 4111) + q * 7) % SIGNS.shopV.length])
      }
      if (floors > 5 && hash2(Math.floor(sd * 1e4), 8, 9) < 0.22) {
        at(m, (8.2 + 2) * side)
        put(PROP.screen, p.x, y + 0.5 + H + 0.4, p.z, rot, Math.min(1.4, lot.w / 9), 1, 1, L(1, 1, 1), Math.floor(sd * 97))
      }
    }
    // street lights
    for (let m = m0 + 15 * r(1); m < m1; m += 32) {
      if (cityStreetAt(f, m / DS, side)) continue
      at(m, 7.3 * side)
      put(PROP.lamp, p.x, ground(p.x, p.z) - 0.05, p.z, toRoad(side, p.heading), 1, 1, 1, L(0.3, 0.31, 0.32))
    }
    // vending machines dotted along the pavement
    if (r(2) < 0.6) {
      const m = m0 + 120 * r(3)
      if (!cityStreetAt(f, m / DS, side)) {
        at(m, 7.45 * side)
        put(PROP.vending, p.x, ground(p.x, p.z) - 0.05, p.z, toRoad(side, p.heading), 1, 1, 1, VENDING[Math.floor(r(4) * VENDING.length)], Math.floor(r(5) * 50))
      }
    }
    // a second row and then the skyline
    const nt = Math.round((3 + 4 * r(6)) * tokyo)
    for (let q = 0; q < nt; q++) {
      const far = q < 2 ? 34 + 30 * r(10 + q) : 70 + 520 * r(10 + q) ** 1.6
      at(m0 + 120 * r(20 + q), far * side)
      const y = ground(p.x, p.z) - 1
      const big = r(30 + q)
      const hgt = q < 2 ? 18 + 30 * big : 30 + 160 * big ** 2.2
      const wd = 18 + 22 * r(40 + q)
      const dp = wd * (0.7 + 0.5 * r(60 + q))
      const rot = toRoad(side, p.heading) + (r(50 + q) - 0.5) * 0.6
      put(big > 0.35 || q >= 2 ? PROP.tower : PROP.flats, p.x, y, p.z, rot, wd, hgt, dp, FACADES[Math.floor(r(70 + q) * FACADES.length)], Math.floor(r(80 + q) * 997))
      if (hgt > 60 && r(90 + q) < 0.4) {
        // on the face that looks at the road
        const fx = -Math.sin(rot)
        const fz = -Math.cos(rot)
        put(PROP.screen, p.x + fx * (dp / 2 + 0.4), y + hgt * 0.62, p.z + fz * (dp / 2 + 0.4), rot, 1.6, 1.4, 1, L(1, 1, 1), Math.floor(r(91 + q) * 97))
      }
    }
  }

  return new Float32Array(out)
}
