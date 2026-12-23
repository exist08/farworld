import { clamp, damp, lerp, sstep } from '../core/noise'
import { DS, type RoadHit } from './RoadPath'
import { BARRIER_LAT, type TerrainField } from './TerrainField'

export interface DriveInput {
  throttle: number
  brake: number
  steer: number
  handbrake: boolean
}

const BASE = 2.65
const TRACK = 1.56
const HALF_W = 0.95
const VMAX = 53
/** Lane centre. Traffic keeps left. */
/** anything the car can hit off the road */
export interface Obstacles {
  obstacles(x: number, z: number, r: number, hit: (x: number, z: number, radius: number) => void): void
}

export const LANE_CENTRE = -1.78

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/**
 * Car physics: a bicycle model with tyre slip, on four ground contacts. It knows nothing about which car is being
 * drawn, which is what makes switching cars free: position, heading, speed and slip simply carry on.
 */
export class VehicleController {
  x = 0
  y = 0
  z = 0
  heading = 0
  /** forward and sideways speed in the car's own frame, m/s */
  v = 0
  slip = 0
  yawRate = 0
  steer = 0
  /** attitude of the ground under the car */
  pitch = 0
  roll = 0
  /** body movement on its springs */
  bodyPitch = 0
  bodyRoll = 0
  bodyY = 0
  /** how far each wheel (fl, fr, rl, rr) sits above or below the chassis to touch the ground, metres */
  readonly travel = [0, 0, 0, 0]
  private ground = [0, 0, 0, 0]
  distance = 0
  accel = 0
  throttle = 0
  brake = 0
  handbrake = false
  offRoad = 0
  /** 0..1, how hard the tyres are sliding */
  skid = 0
  autodrive = false
  cruise = 24
  assist = true
  wet = 0
  snow = 0
  lat = 0
  roadIndex = 0
  onImpact: ((speed: number) => void) | null = null

  private vy = 0
  private groundY = 0
  private groundRate = 0
  private vPitch = 0
  private vRoll = 0
  private vbp = 0
  private vbr = 0
  private vby = 0
  private bump = 0
  private hit: RoadHit = { i: 0, lat: 0, y: 0, heading: 0, curvature: 0, bank: 0 }

  constructor(public field: TerrainField, private vegetation: Obstacles | null) {}

  /** Put the car in its lane at road sample i. */
  place(i: number, speed = 0) {
    const p = { x: 0, y: 0, z: 0, heading: 0 }
    this.field.path.at(i, LANE_CENTRE * -this.field.drive, p)
    this.x = p.x
    this.z = p.z
    this.heading = p.heading
    this.v = speed
    this.slip = this.yawRate = this.steer = 0
    this.y = this.field.ground(p.x, p.z)
    this.vy = this.vPitch = this.vRoll = 0
    this.lat = LANE_CENTRE * -this.field.drive
    this.roadIndex = i
    this.settle()
  }

  private settle() {
    const g = this.contacts()
    this.y = this.groundY = g.y
    this.groundRate = 0
    this.pitch = g.pitch
    this.roll = g.roll
  }

  private contacts() {
    const s = Math.sin(this.heading)
    const c = Math.cos(this.heading)
    const at = (f: number, r: number) => this.field.ground(this.x + s * f + c * r, this.z - c * f + s * r)
    const fl = at(BASE / 2, -TRACK / 2)
    const fr = at(BASE / 2, TRACK / 2)
    const rl = at(-BASE / 2, -TRACK / 2)
    const rr = at(-BASE / 2, TRACK / 2)
    this.ground[0] = fl
    this.ground[1] = fr
    this.ground[2] = rl
    this.ground[3] = rr
    return {
      y: (fl + fr + rl + rr) / 4,
      pitch: Math.atan((fl + fr - rl - rr) / (2 * BASE)),
      roll: Math.atan((fr + rr - fl - rl) / (2 * TRACK)),
    }
  }

  private road(x: number, z: number) {
    return this.field.path.locate(x, z, this.hit)
  }

  /** Steering (in units of full lock) that brings the car onto a line at the given offset from the centre. */
  private pursue(lat: number): number {
    const look = clamp(6 + Math.abs(this.v) * 0.62, 8, 34)
    this.field.path.at(this.roadIndex + look / DS, lat, this.aim)
    const want = Math.atan2(this.aim.x - this.x, -(this.aim.z - this.z))
    return Math.atan((2 * BASE * Math.sin(wrap(want - this.heading))) / look) / Math.max(0.02, this.maxSteer())
  }
  private aim = { x: 0, y: 0, z: 0, heading: 0 }

  private drive(): DriveInput {
    const { path } = this.field
    const steer = this.pursue(LANE_CENTRE * -this.field.drive)
    // slow down for the tightest bend inside braking distance
    let limit = this.cruise * (1 - 0.18 * this.wet - 0.3 * this.snow)
    for (let d = 0; d < 110; d += 6) {
      const k = Math.abs(path.curvature[Math.floor(this.roadIndex + d / DS)] ?? 0)
      const vmax = Math.sqrt((4.6 * (1 - 0.35 * this.snow)) / Math.max(k, 1e-4))
      limit = Math.min(limit, Math.sqrt(vmax * vmax + 2 * 2.4 * d))
    }
    const dv = limit - this.v
    return { throttle: clamp(dv * 0.5 + 0.12, 0, 0.8), brake: clamp(-dv * 0.28 - 0.1, 0, 0.8), steer, handbrake: false }
  }

  private grip() {
    return (1 - 0.2 * this.wet - 0.42 * this.snow) * lerp(1, 0.72, this.offRoad)
  }

  /** Steering lock shrinks with speed so the tyres are never asked for much more than they have. */
  private maxSteer() {
    const a = 10.8 * this.grip()
    return Math.min(0.56, Math.atan((BASE * a) / Math.max(1, this.v * this.v)))
  }

  step(dt: number, raw: DriveInput) {
    if (this.autodrive && (Math.abs(raw.steer) > 0.1 || raw.brake > 0.1 || raw.handbrake)) this.autodrive = false
    if (this.autodrive && raw.throttle) this.cruise = clamp(this.cruise + 4 * dt, 8, 46)
    const n = Math.max(1, Math.ceil(dt / (1 / 100)))
    for (let k = 0; k < n; k++) this.sub(dt / n, raw)
  }

  private sub(dt: number, raw: DriveInput) {
    const inp = this.autodrive ? this.drive() : raw
    this.throttle += (inp.throttle - this.throttle) * damp(inp.throttle > this.throttle ? 5 : 9, dt)
    this.handbrake = inp.handbrake
    const grip = this.grip()

    // steering
    let want = inp.steer
    if (!this.autodrive && this.assist && raw.steer === 0 && !raw.handbrake && this.v > 4 && this.offRoad < 0.6) {
      // hands off the wheel: hold whichever lane you are in. Any steering input overrules it at once
      const aligned = Math.cos(wrap(this.heading - this.field.path.heading[Math.floor(this.roadIndex)]))
      if (aligned > 0.5) want = clamp(this.pursue(this.lat < 0 ? LANE_CENTRE : -LANE_CENTRE), -0.95, 0.95)
    }
    const rate = this.autodrive ? 9 : raw.steer === 0 ? 6.5 : Math.sign(raw.steer) !== Math.sign(this.steer) ? 7 : 3.4
    this.steer += (want - this.steer) * damp(rate, dt)
    const delta = this.steer * this.maxSteer()

    // along the car
    const v0 = this.v
    let a = 0
    const going = this.v
    let braking = 0
    if (inp.brake > 0 && going > 0.4) braking = inp.brake
    if (inp.throttle > 0 && going < -0.4) braking = inp.throttle
    if (braking === 0) {
      if (inp.brake > 0 && going <= 0.4) a -= 3.4 * inp.brake * clamp(1 + going / 10, 0, 1)
      else a += 6.6 * this.throttle * (1 - Math.pow(clamp(Math.abs(going) / VMAX, 0, 1), 1.5)) * Math.min(1, grip + 0.15)
    }
    this.brake = braking
    a -= Math.sin(this.pitch) * 9.81 * 0.75
    const resist = 0.22 + 0.00115 * going * going + Math.abs(going) * 0.018 + this.offRoad * (0.9 + Math.abs(going) * 0.2)
    const stop = braking * 11.5 * grip + (inp.handbrake ? 5.2 * grip : 0)
    this.v += a * dt
    const dec = (resist + stop) * dt
    if (Math.abs(this.v) <= dec && !inp.throttle && !(inp.brake && going <= 0.4)) this.v = 0
    else this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), dec)
    if (!inp.throttle && !inp.brake && Math.abs(this.v) < 0.5) this.v = 0 // auto-hold
    this.accel = lerp(this.accel, (this.v - v0) / dt, damp(12, dt))

    // turning: the body yaws, momentum carries straight on, tyres drag one into line with the other
    const drift = inp.handbrake && Math.abs(this.v) > 4
    const yaw = ((this.v * Math.tan(delta)) / BASE) * (drift ? 1.75 : 1)
    this.yawRate += (yaw - this.yawRate) * damp(drift ? 5 : 8, dt)
    const turn = this.yawRate * dt
    this.heading = wrap(this.heading + turn)
    const c = Math.cos(turn)
    const s = Math.sin(turn)
    const fwd = this.v * c + this.slip * s
    const side = this.slip * c - this.v * s
    this.v = fwd
    const bite = drift ? 1.5 : 10.5 * grip * grip
    this.slip = side * Math.exp(-bite * dt)
    this.skid = clamp((Math.abs(this.slip) - 1.9) / 4, 0, 1) + (braking > 0.8 && Math.abs(this.v) > 9 && grip > 0.6 ? 0.25 : 0)

    const sh = Math.sin(this.heading)
    const ch = Math.cos(this.heading)
    const before = this.lat
    this.x += (sh * this.v + ch * this.slip) * dt
    this.z += (-ch * this.v + sh * this.slip) * dt
    this.distance += Math.hypot(this.v, this.slip) * dt

    // where are we on the road
    let h = this.road(this.x, this.z)
    this.barriers(h, before)
    this.trees()
    h = this.road(this.x, this.z)
    this.lat = h.lat
    this.roadIndex = h.i
    this.offRoad += (sstep(4.6, 6.2, Math.abs(h.lat)) - this.offRoad) * damp(8, dt)
    if (h.i < 24 && Math.cos(this.heading) < 0) this.v = Math.min(this.v, 0)

    // ground contact through critically damped springs
    const g = this.contacts()
    const spring = (p: number, vel: number, target: number, w: number, rate = 0): [number, number] => {
      const f = w * w * (target - p) - 2 * w * (vel - rate)
      const nv = vel + f * dt
      return [p + nv * dt, nv]
    }
    // follow the road's own rise and fall, or the car would float downhill and sink uphill
    const rise = clamp((g.y - this.groundY) / dt, -12, 12)
    this.groundRate += (rise - this.groundRate) * damp(30, dt)
    this.groundY = g.y
    ;[this.y, this.vy] = spring(this.y, this.vy, g.y, 26, this.groundRate)
    if (this.y < g.y - 0.12) this.y = g.y - 0.12
    ;[this.pitch, this.vPitch] = spring(this.pitch, this.vPitch, g.pitch, 17)
    ;[this.roll, this.vRoll] = spring(this.roll, this.vRoll, g.roll, 17)

    for (let k = 0; k < 4; k++) {
      const plane = this.y + (k < 2 ? 1 : -1) * (BASE / 2) * Math.sin(this.pitch) + (k % 2 ? 1 : -1) * (TRACK / 2) * Math.sin(this.roll)
      this.travel[k] = clamp(this.ground[k] - plane, -0.12, 0.12)
    }

    // body on its suspension: squat, dive, lean, and a little texture from the surface
    const soft = (p: number, vel: number, target: number, w: number, z: number): [number, number] => {
      const nv = vel + (w * w * (target - p) - 2 * z * w * vel) * dt
      return [p + nv * dt, nv]
    }
    const sp = Math.abs(this.v)
    this.bump += sp * dt
    const rough = (0.0035 + 0.03 * this.offRoad) * Math.min(1, sp / 12)
    const b1 = Math.sin(this.bump * 1.7) * Math.sin(this.bump * 0.43 + 1)
    const b2 = Math.sin(this.bump * 1.13 + 2) * Math.sin(this.bump * 0.61)
    ;[this.bodyPitch, this.vbp] = soft(this.bodyPitch, this.vbp, clamp(this.accel * 0.0068, -0.07, 0.05) + b2 * rough * 0.5, 9, 0.5)
    ;[this.bodyRoll, this.vbr] = soft(this.bodyRoll, this.vbr, clamp(this.yawRate * this.v * 0.0062, -0.085, 0.085) + b1 * rough * 0.5, 8, 0.5)
    ;[this.bodyY, this.vby] = soft(this.bodyY, this.vby, b1 * rough, 13, 0.4)

    if (!Number.isFinite(this.x + this.z + this.v + this.y)) {
      console.error('[vehicle] invalid state, returning to the road')
      this.place(Number.isFinite(this.roadIndex) ? this.roadIndex : 400)
    }
  }

  /** Take speed out along a surface normal, keep the rest. */
  private bounce(nx: number, nz: number, rest: number, scrape: number) {
    const sh = Math.sin(this.heading)
    const ch = Math.cos(this.heading)
    let vx = sh * this.v + ch * this.slip
    let vz = -ch * this.v + sh * this.slip
    const into = vx * nx + vz * nz
    if (into >= 0) return
    vx -= nx * into * (1 + rest)
    vz -= nz * into * (1 + rest)
    this.v = (vx * sh - vz * ch) * scrape
    this.slip = vx * ch + vz * sh
    if (into < -1.6) this.onImpact?.(-into)
  }

  private barriers(h: RoadHit, before: number) {
    const side = h.lat < 0 ? -1 : 1
    const kind = this.field.barrier(Math.floor(h.i), side)
    if (kind === 'none') return
    const face = BARRIER_LAT[kind]
    const al = Math.abs(h.lat)
    const skew = Math.abs(Math.sin(wrap(this.heading - h.heading)))
    const reach = HALF_W + skew * 1.1
    const rx = Math.cos(h.heading) * side
    const rz = Math.sin(h.heading) * side
    const inside = Math.abs(before) < face + 0.25
    if (inside && al > face - reach) {
      const push = al - (face - reach)
      this.x -= rx * push
      this.z -= rz * push
      this.bounce(-rx, -rz, 0.15, 0.996)
      // slide along it rather than sticking nose-first
      this.heading += wrap((Math.cos(this.heading - h.heading) >= 0 ? h.heading : h.heading + Math.PI) - this.heading) * 0.03
    } else if (!inside && al < face + 0.55 + reach) {
      const push = face + 0.55 + reach - al
      this.x += rx * push
      this.z += rz * push
      this.bounce(rx, rz, 0.15, 0.996)
    }
  }

  private trees() {
    if (this.offRoad < 0.4 || !this.vegetation) return
    const sh = Math.sin(this.heading)
    const ch = Math.cos(this.heading)
    for (const f of [1.25, -1.25]) {
      const px = this.x + sh * f
      const pz = this.z - ch * f
      this.vegetation.obstacles(px, pz, HALF_W, (ox, oz, r) => {
        const dx = px - ox
        const dz = pz - oz
        const d = Math.hypot(dx, dz) || 1
        const push = HALF_W + r - d
        if (push <= 0) return
        this.x += (dx / d) * push
        this.z += (dz / d) * push
        this.bounce(dx / d, dz / d, 0.25, 0.97)
      })
    }
  }

  get inWater() {
    return this.y < -0.35
  }
}
