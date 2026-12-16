import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { CARS, CAR_IDS, type CarId } from '../config/cars'
import { clamp, damp } from '../core/noise'
import { patch } from '../core/shaders'
import type { VehicleController } from './VehicleController'

const BASE = `${import.meta.env.BASE_URL}assets/models/`
const WHEELS = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] as const

interface Wheel {
  steer: THREE.Object3D
  spin: THREE.Object3D
  radius: number
  front: boolean
  rest: number
}

interface Car {
  id: CarId
  root: THREE.Group
  body: THREE.Object3D
  wheels: Wheel[]
  size: THREE.Vector3
  flares: { sprite: THREE.Sprite; kind: 'head' | 'tail' }[]
}

/**
 * Holds every car, loaded once and parked under a single node. Selecting a car flips which one is visible;
 * the node itself is driven by the physics body, so the new car inherits position, speed and attitude for free.
 */
export class VehicleManager {
  readonly root = new THREE.Group()
  readonly materials = new Set<THREE.MeshStandardMaterial>()
  private cars = new Map<CarId, Car>()
  private spin = 0
  private shadow: THREE.Mesh
  private flareMat: Record<'head' | 'tail', THREE.SpriteMaterial>
  private glow: THREE.Texture
  active: CarId
  switches = 0

  constructor(initial: CarId) {
    this.active = initial
    this.root.name = 'vehicle'
    this.root.rotation.order = 'YXZ'
    const soft = (draw: (g: CanvasRenderingContext2D, n: number) => void) => {
      const c = document.createElement('canvas')
      c.width = c.height = 128
      draw(c.getContext('2d')!, 128)
      return new THREE.CanvasTexture(c)
    }
    const blob = soft((g, n) => {
      const d = g.createImageData(n, n)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          // a rounded box that is darkest under the sills
          const u = Math.max(0, Math.abs(x / n - 0.5) * 2 - 0.46) / 0.54
          const v = Math.max(0, Math.abs(y / n - 0.5) * 2 - 0.62) / 0.38
          const a = clamp(1 - Math.hypot(u, v), 0, 1)
          d.data[(y * n + x) * 4 + 3] = 235 * a * a * (3 - 2 * a)
        }
      g.putImageData(d, 0, 0)
    })
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, color: 0x000000, opacity: 0.72, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    )
    this.shadow.renderOrder = 5
    this.root.add(this.shadow)
    this.glow = soft((g, n) => {
      const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2)
      r.addColorStop(0, 'rgba(255,255,255,1)')
      r.addColorStop(0.12, 'rgba(255,255,255,.75)')
      r.addColorStop(0.35, 'rgba(255,255,255,.16)')
      r.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = r
      g.fillRect(0, 0, n, n)
    })
    const sm = (color: number) => new THREE.SpriteMaterial({ map: this.glow, color, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true, opacity: 0, fog: false })
    this.flareMat = { head: sm(0xfff1d6), tail: sm(0xff1a0a) }
  }

  /** Loads every car up front. Throws a readable error if one is missing or malformed. */
  async load(onProgress: (f: number, label: string) => void) {
    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    const part = new Array(CAR_IDS.length).fill(0)
    const tell = (label: string) => onProgress(part.reduce((a, b) => a + b, 0) / CAR_IDS.length, label)
    const results = await Promise.allSettled(
      CAR_IDS.map(async (id, i) => {
        const spec = CARS[id]
        const gltf = await loader.loadAsync(BASE + spec.file, (e) => {
          if (e.total) part[i] = Math.min(0.95, e.loaded / e.total)
          tell(spec.name)
        })
        this.cars.set(id, this.prepare(id, gltf.scene))
        part[i] = 1
        tell(spec.name)
      }),
    )
    const bad = results.flatMap((r, i) => (r.status === 'rejected' ? [{ id: CAR_IDS[i], why: r.reason }] : []))
    for (const b of bad) console.error(`[cars] ${CARS[b.id].name} (${BASE}${CARS[b.id].file}) failed to load:`, b.why)
    if (bad.length) throw new Error(`${bad.map((b) => CARS[b.id].name).join(', ')} could not be loaded. Check that public/assets/models has all ${CAR_IDS.length} .glb files.`)
    this.select(this.active)
    this.switches = 0
  }

  private prepare(id: CarId, scene: THREE.Group): Car {
    const spec = CARS[id]
    const root = new THREE.Group()
    root.name = `car-${id}`
    const body = new THREE.Group()
    root.add(body)
    const wheels: Wheel[] = []
    scene.updateMatrixWorld(true)
    for (const n of WHEELS) {
      const steer = scene.getObjectByName(n)
      const spin = scene.getObjectByName(`${n}_spin`)
      if (!steer || !spin) throw new Error(`node "${n}" is missing; run scripts/prepare-cars on this model`)
      const b = new THREE.Box3().setFromObject(spin)
      root.add(steer)
      wheels.push({ steer, spin, radius: (b.max.y - b.min.y) / 2, front: n[6] === 'f', rest: steer.position.y })
    }
    body.add(scene)
    root.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.castShadow = true
      m.receiveShadow = true
      m.frustumCulled = false
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const s = mat as THREE.MeshStandardMaterial
        if (!s.isMeshStandardMaterial) continue
        if (!this.materials.has(s)) {
          this.materials.add(s)
          s.userData.env = 1.45
          patch(s, `car${s.type}${s.transparent ? '-glass' : ''}`)
          for (const t of [s.map, s.normalMap, s.roughnessMap, s.emissiveMap]) if (t) t.anisotropy = 8
        }
      }
    })
    const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3())
    const flares: Car['flares'] = []
    const add = (kind: Car['flares'][number]['kind'], x: number, y: number, z: number, s: number) => {
      const sprite = new THREE.Sprite(this.flareMat[kind])
      sprite.position.set(x, y, z)
      sprite.scale.setScalar(s)
      sprite.renderOrder = 26
      body.add(sprite)
      flares.push({ sprite, kind })
    }
    for (const s of [-1, 1]) {
      add('head', s * spec.lamps.head[0], spec.lamps.head[1], spec.lamps.head[2], 1.25)
      add('tail', s * spec.lamps.tail[0], spec.lamps.tail[1], spec.lamps.tail[2], 0.95)
    }
    root.visible = false
    this.root.add(root)
    return { id, root, body, wheels, size, flares }
  }

  /** The instant switch: no loading, no scene changes, one frame. */
  select(id: CarId) {
    const car = this.cars.get(id)
    if (!car) return
    for (const c of this.cars.values()) c.root.visible = c === car
    this.active = id
    this.switches++
    this.shadow.scale.set(car.size.x * 1.32, 1, car.size.z * 1.14)
  }

  /** For shader warm-up: draws every car once behind the loading screen. */
  showAll(on: boolean) {
    for (const c of this.cars.values()) c.root.visible = on || c.id === this.active
  }

  get current(): Car | undefined {
    return this.cars.get(this.active)
  }

  get count() {
    return this.cars.size
  }

  update(dt: number, p: VehicleController, lamps: number, day: number, eye: THREE.Vector3) {
    this.root.position.set(p.x, p.y, p.z)
    this.root.rotation.set(p.pitch, -p.heading, p.roll)
    const car = this.current
    if (!car) return
    car.body.rotation.set(p.bodyPitch, 0, p.bodyRoll)
    car.body.position.y = p.bodyY
    this.spin += p.handbrake ? 0 : p.v * dt
    const lock = clamp(p.steer * 0.5, -0.5, 0.5)
    car.wheels.forEach((w, i) => {
      w.steer.position.y = w.rest + p.travel[i]
      // distance, not angle, is shared between cars, so different wheel sizes stay in step
      w.spin.rotation.x = w.front || !p.handbrake ? -(this.spin / w.radius) % (Math.PI * 2) : w.spin.rotation.x
      if (w.front) w.steer.rotation.y += (-lock - w.steer.rotation.y) * damp(18, dt)
    })
    ;(this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.4 * day
    const braking = p.brake > 0.05 || p.handbrake
    for (const m of this.materials) if (m.emissiveMap) m.emissiveIntensity = 0.35 + 2.4 * lamps
    // glows ignore depth, so each end only shows when you are looking at it
    const dx = eye.x - p.x
    const dz = eye.z - p.z
    const ahead = (dx * Math.sin(p.heading) - dz * Math.cos(p.heading)) / Math.max(0.5, Math.hypot(dx, dz))
    this.flareMat.head.opacity = lamps * 0.85 * clamp(ahead * 2.5, 0, 1)
    this.flareMat.tail.opacity = Math.min(1, lamps * 0.5 + (braking ? 0.6 : 0)) * clamp(-ahead * 2.5 - 0.3, 0, 1)
  }

  /** Renders a portrait of each car for the selection cards. */
  previews(renderer: THREE.WebGLRenderer, env: THREE.Texture): Partial<Record<CarId, string>> {
    const W = 480
    const H = 240
    const scene = new THREE.Scene()
    scene.fog = new THREE.FogExp2(0, 0)
    const key = new THREE.DirectionalLight(0xfff3e0, 2.5)
    key.position.set(-4, 6, -5)
    const rim = new THREE.DirectionalLight(0xcfe3ff, 1.2)
    rim.position.set(6, 3, 5)
    scene.add(key, rim, new THREE.HemisphereLight(0xdfeaff, 0x42504a, 0.9))
    const cam = new THREE.PerspectiveCamera(26, W / H, 0.1, 60)
    const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4, colorSpace: THREE.SRGBColorSpace })
    const cv = document.createElement('canvas')
    cv.width = W
    cv.height = H
    const g = cv.getContext('2d')!
    const px = new Uint8Array(W * H * 4)
    const out: Partial<Record<CarId, string>> = {}
    const old = { rt: renderer.getRenderTarget(), c: renderer.getClearColor(new THREE.Color()), a: renderer.getClearAlpha() }
    for (const m of this.materials) m.envMap ??= env
    for (const car of this.cars.values()) {
      const parent = car.root.parent!
      const vis = car.root.visible
      car.root.visible = true
      car.flares.forEach((f) => (f.sprite.visible = false))
      scene.add(car.root)
      const r = car.size.z * 1.74
      cam.position.set(-r * 0.66, car.size.y * 0.5 + r * 0.22, -r * 0.72)
      cam.lookAt(0, car.size.y * 0.42, 0)
      renderer.setRenderTarget(rt)
      renderer.setClearColor(0, 0)
      renderer.clear()
      renderer.render(scene, cam)
      renderer.readRenderTargetPixels(rt, 0, 0, W, H, px)
      const im = g.createImageData(W, H)
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const a = ((H - 1 - y) * W + x) * 4
          const b = (y * W + x) * 4
          const al = px[a + 3] / 255
          // linear, premultiplied -> display
          for (let k = 0; k < 3; k++) {
            const l = al > 0 ? px[a + k] / 255 / al : 0
            im.data[b + k] = 255 * Math.min(1, l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055)
          }
          im.data[b + 3] = px[a + 3]
        }
      g.putImageData(im, 0, 0)
      out[car.id] = cv.toDataURL('image/webp', 0.9)
      car.flares.forEach((f) => (f.sprite.visible = true))
      parent.add(car.root)
      car.root.visible = vis
    }
    renderer.setRenderTarget(old.rt)
    renderer.setClearColor(old.c, old.a)
    rt.dispose()
    key.dispose()
    rim.dispose()
    return out
  }

  dispose() {
    this.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
    for (const m of this.materials) {
      for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.emissiveMap, m.aoMap]) t?.dispose()
      m.dispose()
    }
    ;(this.shadow.material as THREE.MeshBasicMaterial).map?.dispose()
    ;(this.shadow.material as THREE.Material).dispose()
    for (const m of Object.values(this.flareMat)) m.dispose()
    this.glow.dispose()
  }
}
