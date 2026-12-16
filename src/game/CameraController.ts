import * as THREE from 'three'
import { clamp, damp, lerp } from '../core/noise'
import type { CameraMode } from '../store/useGameStore'
import type { TerrainField } from './TerrainField'
import type { VehicleController } from './VehicleController'

const RIG = {
  chase: { back: 7.9, up: 2.6, look: 1.15, fov: 54, follow: 5.2 },
  close: { back: 5.3, up: 1.6, look: 0.95, fov: 62, follow: 7.5 },
}

/**
 * Follows the physics body rather than the car model, so swapping the model underneath cannot move the camera.
 */
export class CameraController {
  mode: CameraMode = 'chase'
  mouse = 1
  follow = 1
  eye = new THREE.Vector3(0, 1.2, -0.3)
  /** true while a menu covers the bottom of the screen: tips the view so the car sits above it */
  raised = false
  private tip = 0
  private yaw = 0
  private height = 0
  private back = RIG.chase.back
  private up = RIG.chase.up
  private lookUp = RIG.chase.look
  private fov = 56
  private orbitX = 0
  private orbitY = 0
  private idle = 0
  private cut = true
  private blend = 1
  private fromPos = new THREE.Vector3()
  private fromQ = new THREE.Quaternion()
  private pos = new THREE.Vector3()
  private look = new THREE.Vector3()
  private m = new THREE.Matrix4()
  private q = new THREE.Quaternion()
  private e = new THREE.Euler(0, 0, 0, 'YXZ')
  private eyeNow = new THREE.Vector3(0, 1.2, -0.3)
  private shake = 0

  constructor(readonly camera: THREE.PerspectiveCamera, private field: TerrainField) {}

  setMode(m: CameraMode) {
    if (m === this.mode) return
    // glide between views instead of cutting
    if (m === 'cockpit' || this.mode === 'cockpit') this.blend = 0
    this.mode = m
    this.orbitX = this.orbitY = 0
  }

  /** Jump straight to the car (after a teleport). */
  snap() {
    this.cut = true
  }

  bump(v: number) {
    this.shake = Math.min(1, this.shake + v)
  }

  update(dt: number, car: VehicleController, drag: { x: number; y: number }, dragging: boolean) {
    const speed = Math.abs(car.v)
    this.orbitX -= drag.x * 0.0052 * this.mouse
    this.orbitY = clamp(this.orbitY + drag.y * 0.004 * this.mouse, -0.35, 1.15)
    drag.x = drag.y = 0
    if (dragging) this.idle = 0
    else this.idle += dt
    if (this.idle > 1.1) {
      const k = damp(speed > 2 ? 2.4 : 0.35, dt)
      this.orbitX = Math.atan2(Math.sin(this.orbitX), Math.cos(this.orbitX)) * (1 - k)
      this.orbitY *= 1 - k
    }
    this.shake *= 1 - damp(6, dt)
    this.fromPos.lerp(this.camera.position, this.blend >= 1 ? 1 : 0)
    if (this.blend >= 1) this.fromQ.copy(this.camera.quaternion)

    if (this.mode === 'cockpit') this.cockpit(dt, car, speed)
    else this.chase(dt, car, speed)

    if (this.blend < 1 && !this.cut) {
      this.blend = Math.min(1, this.blend + dt / 0.45)
      const e = this.blend * this.blend * (3 - 2 * this.blend)
      // carry the old viewpoint along with the car while blending
      this.fromPos.x += Math.sin(car.heading) * car.v * dt
      this.fromPos.z -= Math.cos(car.heading) * car.v * dt
      this.pos.lerpVectors(this.fromPos, this.pos, e)
      this.q.copy(this.tmpQ.copy(this.fromQ).slerp(this.q, e))
    }
    this.camera.position.copy(this.pos)
    this.camera.quaternion.copy(this.q)
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov
      this.camera.updateProjectionMatrix()
    }
    this.camera.updateMatrixWorld(true)
    this.cut = false
  }

  private chase(dt: number, car: VehicleController, speed: number) {
    const r = RIG[this.mode === 'close' ? 'close' : 'chase']
    const k = this.cut ? 1 : damp(4.5, dt)
    this.back = lerp(this.back, r.back + speed * 0.022, k)
    this.up = lerp(this.up, r.up, k)
    this.lookUp = lerp(this.lookUp, r.look, k)
    const portrait = this.camera.aspect < 0.9 ? 12 : 0
    this.fov = lerp(this.fov, r.fov + portrait + clamp(speed * 0.24, 0, 11), this.cut ? 1 : damp(2.5, dt))
    // trail the direction of travel, so the tail steps out in a slide
    const slide = speed > 3 && car.v > 0 ? Math.atan2(car.slip, speed) * 0.6 : 0
    const want = car.heading + slide
    const d = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw))
    this.yaw += d * (this.cut ? 1 : damp(r.follow * this.follow * (0.45 + Math.min(1, speed / 9) * 0.55), dt))
    if (this.cut) this.height = car.y
    this.height += (car.y - this.height) * (this.cut ? 1 : damp(9, dt))

    const a = this.yaw - this.orbitX
    const pitch = clamp(this.orbitY + car.pitch * -0.35, -0.3, 1.25)
    const flat = Math.cos(pitch) * this.back
    const tx = car.x + Math.sin(car.heading) * 0.35
    const tz = car.z - Math.cos(car.heading) * 0.35
    this.pos.set(tx - Math.sin(a) * flat, this.height + this.up + Math.sin(pitch) * this.back, tz + Math.cos(a) * flat)
    const floor = this.field.ground(this.pos.x, this.pos.z) + 0.55
    if (this.pos.y < floor) this.pos.y = floor
    const s = this.shake * 0.09
    this.pos.x += (Math.random() - 0.5) * s
    this.pos.y += (Math.random() - 0.5) * s
    const lead = 3.4 * Math.cos(this.orbitX)
    this.look.set(tx + Math.sin(a) * lead, this.height + this.lookUp, tz - Math.cos(a) * lead)
    this.m.lookAt(this.pos, this.look, UP)
    this.q.setFromRotationMatrix(this.m)
    // lean a touch into bends
    this.tip += ((this.raised ? -0.23 : 0) - this.tip) * (this.cut ? 1 : damp(6, dt))
    this.e.set(this.tip, 0, clamp(-car.yawRate * speed * 0.0011, -0.022, 0.022))
    this.q.multiply(this.tmpQ.setFromEuler(this.e))
  }
  private tmpQ = new THREE.Quaternion()

  private cockpit(dt: number, car: VehicleController, speed: number) {
    this.eyeNow.lerp(this.eye, this.cut ? 1 : damp(14, dt))
    this.e.set(car.pitch + car.bodyPitch * 0.7, -car.heading, car.roll * 0.8 + car.bodyRoll * 0.4)
    this.tmpQ.setFromEuler(this.e)
    this.pos.copy(this.eyeNow)
    this.pos.y += car.bodyY
    this.pos.applyQuaternion(this.tmpQ)
    this.pos.x += car.x
    this.pos.y += car.y
    this.pos.z += car.z
    const glance = clamp(-car.yawRate * 0.22, -0.16, 0.16)
    this.e.set(-0.035 - this.orbitY * 0.8, this.orbitX + glance, 0)
    this.q.copy(this.tmpQ).multiply(this.q2.setFromEuler(this.e))
    this.fov = lerp(this.fov, 68 + clamp(speed * 0.2, 0, 9), this.cut ? 1 : damp(3, dt))
    this.yaw = car.heading
    this.height = car.y
  }
  private q2 = new THREE.Quaternion()
}
const UP = new THREE.Vector3(0, 1, 0)
