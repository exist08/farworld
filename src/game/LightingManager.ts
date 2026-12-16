import * as THREE from 'three'
import { U } from '../core/uniforms'
import { SKY, type Sky } from './Sky'
import type { WeatherState } from './WeatherManager'

/** Sun or moon, sky fill, shadows, reflections and the car's headlights. */
export class LightingManager {
  readonly group = new THREE.Group()
  readonly key = new THREE.DirectionalLight(0xffffff, 3)
  readonly fill = new THREE.HemisphereLight(0xffffff, 0x666655, 1)
  readonly head = new THREE.SpotLight(0xfff0d8, 0, 130, 0.56, 0.85, 1.1)
  private span = 75
  private envMaterials = new Set<THREE.MeshStandardMaterial>()
  private env: THREE.Texture | null = null
  private envTimer = 0
  private right = new THREE.Vector3()
  private up = new THREE.Vector3()
  private c = new THREE.Vector3()

  constructor(private sky: Sky) {
    this.group.name = 'lights'
    this.key.castShadow = true
    this.key.shadow.bias = -0.0006
    this.key.shadow.normalBias = 0.05
    this.key.shadow.camera.near = 1
    this.key.shadow.camera.far = 420
    this.group.add(this.key, this.key.target, this.fill, this.head, this.head.target)
    this.setShadows(2048, 75)
  }

  /** size 0 turns shadows off. Returns true when shaders need rebuilding. */
  setShadows(size: number, span: number): boolean {
    const was = this.key.castShadow
    this.key.castShadow = size > 0
    this.span = span
    const s = this.key.shadow
    if (size > 0 && s.mapSize.x !== size) {
      s.mapSize.set(size, size)
      s.map?.dispose()
      s.map = null as unknown as THREE.WebGLRenderTarget
    }
    const c = s.camera
    c.left = c.bottom = -span
    c.right = c.top = span
    c.updateProjectionMatrix()
    return was !== this.key.castShadow
  }

  reflects(m: THREE.MeshStandardMaterial) {
    this.envMaterials.add(m)
    if (this.env) m.envMap = this.env
  }

  update(dt: number, w: WeatherState, focus: THREE.Vector3, forward: THREE.Vector3) {
    this.key.color.copy(w.sun)
    this.key.intensity = w.sunPower * w.dip
    this.fill.color.copy(w.hemiSky)
    this.fill.groundColor.copy(w.hemiGround)
    this.fill.intensity = w.hemiPower + w.flash * 3
    const d = U.uSunDir.value
    // snap the shadow frustum to whole texels so shadows do not crawl as the car moves
    this.right.set(0, 1, 0).cross(d).normalize()
    this.up.copy(d).cross(this.right)
    this.c.copy(focus).addScaledVector(forward, this.span * 0.62)
    const texel = (this.span * 2) / this.key.shadow.mapSize.x
    const a = this.c.dot(this.right)
    const b = this.c.dot(this.up)
    this.c.addScaledVector(this.right, Math.round(a / texel) * texel - a).addScaledVector(this.up, Math.round(b / texel) * texel - b)
    this.key.target.position.copy(this.c)
    this.key.position.copy(this.c).addScaledVector(d, 210)
    this.envTimer -= dt
    if (!this.env || (w.changing && this.envTimer <= 0) || (w.settled && this.envTimer <= -0.2)) {
      SKY.uGroundCol.value.copy(w.hemiGround).multiplyScalar(0.28 * w.hemiPower)
      const first = !this.env
      this.env = this.sky.captureEnvironment()
      if (first) for (const m of this.envMaterials) m.envMap = this.env
      this.envTimer = 0.3
      w.settled = false
    }
    for (const m of this.envMaterials) m.envMapIntensity = w.env * ((m.userData.env as number) ?? 1)
  }

  /** Aim the headlights. origin is the middle of the car's nose. */
  headlights(power: number, origin: THREE.Vector3, dir: THREE.Vector3) {
    this.head.intensity = power * 330
    // raised a little above the real lamps so the beam rakes the tarmac less
    this.head.position.copy(origin)
    this.head.position.y += 0.9
    this.head.target.position.copy(origin).addScaledVector(dir, 24)
    this.head.target.position.y -= 1.2
  }

  dispose() {
    this.key.dispose()
    this.head.dispose()
    this.fill.dispose()
  }
}
