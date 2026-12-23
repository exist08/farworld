import * as THREE from 'three'
import { BIOME_LABEL, COUNTRY_LABEL, SEASON_LABEL, type Place, type Country, type Season } from '../config/biomes'
import { CARS, CAR_IDS, type CarId } from '../config/cars'
import { PRESETS, SHADOW_PRESETS } from '../config/quality'
import { clamp } from '../core/noise'
import { installFog } from '../core/shaders'
import { loadTextures } from '../core/textures'
import { U } from '../core/uniforms'
import { useGame, type Settings } from '../store/useGameStore'
import { AudioManager } from './AudioManager'
import { CameraController } from './CameraController'
import { EnvironmentManager } from './EnvironmentManager'
import { input, type Command } from './InputManager'
import { LightingManager } from './LightingManager'
import { J } from './kinds'
import { crossingOffset } from './plan'
import { Petals } from './Petals'
import { Puffs } from './Precipitation'
import { RoadGenerator } from './RoadGenerator'
import { DS } from './RoadPath'
import { SKY, Sky } from './Sky'
import { TerrainField } from './TerrainField'
import { telemetry } from './telemetry'
import { VehicleController } from './VehicleController'
import { VehicleManager } from './VehicleManager'
import { WeatherManager } from './WeatherManager'
import { WorldWorker } from './WorldWorker'

const SEED = 20261
const START = 520

/**
 * Wires the systems together and runs them in order once a frame. React never touches the scene: it writes
 * choices to the store, and this class turns changes in the store into calls on the right system.
 */
export class GameEngine {
  readonly world = new THREE.Group()
  field: TerrainField
  readonly audio = new AudioManager()
  readonly vehicles: VehicleManager
  readonly weather: WeatherManager
  worker!: WorldWorker
  road!: RoadGenerator
  environment!: EnvironmentManager
  sky!: Sky
  lighting!: LightingManager
  car!: VehicleController
  cameras!: CameraController
  puffs!: Puffs
  petals!: Petals
  ready = false
  private wHere = new Float64Array(16)
  private off: (() => void)[] = []
  private forward = new THREE.Vector3()
  private v = new THREE.Vector3()
  private puffCol = new THREE.Color()
  private dpr = 1
  private maxDpr = 1
  private slow = 0
  private fast = 0
  private hudTimer = 0
  private stuck = 0
  private disposed = false
  setDpr: (d: number) => void = () => {}

  constructor(readonly renderer: THREE.WebGLRenderer, readonly scene: THREE.Scene, readonly camera: THREE.PerspectiveCamera) {
    installFog()
    const s = useGame.getState()
    this.field = new TerrainField(SEED, s.country, s.season)
    this.vehicles = new VehicleManager(s.car)
    this.weather = new WeatherManager(s.weather)
    scene.add(this.world)
    // built-in fog only switches the shader path on; colours come from core/uniforms
    scene.fog = new THREE.FogExp2(0xffffff, 0.0001)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.info.autoReset = false
    camera.near = 0.25
    camera.far = 9000
    camera.updateProjectionMatrix()
  }

  async init() {
    const { set } = useGame.getState()
    const step = (p: number, loadingLabel: string) => set({ progress: p, loadingLabel })
    step(0.02, 'Loading textures')
    const textures = await loadTextures((f) => step(0.02 + 0.2 * f, 'Loading textures'))
    if (this.disposed) return
    await this.vehicles.load((f, name) => step(0.22 + 0.33 * f, `Loading cars: ${name}`))
    if (this.disposed) return

    step(0.56, 'Surveying the road')
    await nextFrame()
    this.worker = new WorldWorker({ seed: SEED, country: this.field.country, season: this.field.season })
    this.sky = new Sky(this.renderer)
    this.lighting = new LightingManager(this.sky)
    this.road = new RoadGenerator(this.field, textures)
    step(0.6, 'Growing trees')
    await nextFrame()
    this.environment = new EnvironmentManager(this.field, this.worker, this.renderer, textures)
    this.car = new VehicleController(this.field, this.environment)
    this.weather.landSnow = this.landSnow()
    this.cameras = new CameraController(this.camera, this.field)
    this.puffs = new Puffs()
    this.petals = new Petals()
    this.world.add(this.sky.mesh, this.lighting.group, this.road.group, this.environment.group, this.vehicles.root, this.puffs.mesh, this.weather.rainAndSnow.group, this.petals.mesh)

    this.lighting.reflects(this.road.roadMaterial)
    this.lighting.reflects(this.road.metalMaterial)
    this.lighting.reflects(this.environment.water.material)
    for (const m of this.vehicles.materials) this.lighting.reflects(m)
    this.road.roadMaterial.userData.env = 0.75

    this.car.place(START)
    this.car.onImpact = (v) => {
      this.audio.impact(v)
      this.cameras.bump(v / 12)
    }
    this.weather.onThunder = (d, p) => this.audio.thunder(d, p)
    this.applySettings(useGame.getState().settings, true)
    this.cameras.mode = useGame.getState().camera
    this.cameras.eye.set(...CARS[this.vehicles.active].eye)
    this.cameras.snap()
    this.simulate(0)

    await this.settle((f) => step(0.64 + 0.28 * f, 'Building the landscape'))
    if (this.disposed) return
    step(0.94, 'Warming up')
    await nextFrame()
    await this.warmUp()
    if (this.disposed) return
    set({ previews: this.vehicles.previews(this.renderer, this.road.roadMaterial.envMap!) })
    this.subscribe()
    this.ready = true
    set({ progress: 1, loadingLabel: 'Ready', phase: 'ready' })
  }

  /** Let the worker fill in everything around the camera. */
  private async settle(tell: (f: number) => void) {
    const t0 = performance.now()
    for (;;) {
      if (this.disposed) return
      if (this.worker.failed) throw new Error(`The landscape could not be generated: ${this.worker.failed}`)
      this.environment.roadIndex = this.car.roadIndex
      this.environment.update(this.camera, 1)
      this.road.update(this.car.roadIndex, 12)
      const r = this.environment.readiness
      tell(r)
      if (r >= 0.999 && this.road.ready) return
      if (performance.now() - t0 > 45000) throw new Error('The landscape took too long to generate. Reload to try again.')
      await new Promise((res) => setTimeout(res, 16))
    }
  }

  /** Compile every shader and upload every car before the curtain goes up, so nothing hitches later. */
  private async warmUp() {
    this.vehicles.showAll(true)
    const p = this.weather.rainAndSnow.group.children
    const was = p.map((c) => c.visible)
    p.forEach((c) => (c.visible = true))
    this.lighting.update(0, this.weather.state, this.vehicles.root.position, this.forward)
    await this.renderer.compileAsync(this.scene, this.camera).catch((e) => console.warn('[engine] shader warm-up skipped', e))
    this.render()
    p.forEach((c, i) => (c.visible = was[i]))
    this.vehicles.showAll(false)
  }

  private subscribe() {
    this.off.push(
      useGame.subscribe((s, o) => {
        if (s.car !== o.car) this.switchCar(s.car)
        if (s.weather !== o.weather) this.weather.set(s.weather)
        if (s.camera !== o.camera) this.cameras.setMode(s.camera)
        if (s.settings !== o.settings) this.applySettings(s.settings)
        this.cameras.raised = s.panel === 'cars'
        if (s.paused !== o.paused) {
          this.audio.setPaused(s.paused)
          input.release()
        }
        if (s.autodrive !== this.car.autodrive) {
          this.car.autodrive = s.autodrive
          if (s.autodrive) this.car.cruise = clamp(Math.max(this.car.v, 21), 8, 36)
        }
        if (s.phase === 'playing' && o.phase !== 'playing') this.audio.start(s.car)
      }),
    )
    input.onCommand = (c) => this.command(c)
    window.addEventListener('resize', this.fit)
    this.off.push(() => window.removeEventListener('resize', this.fit))
  }

  /** Physics, camera, road and weather are not told about this at all. */
  private switchCar(id: CarId) {
    this.vehicles.select(id)
    this.cameras.eye.set(...CARS[id].eye)
    this.audio.setCar(id)
  }

  private command(c: Command) {
    const g = useGame.getState()
    if (g.phase !== 'playing') return
    if (c === 'pause') {
      if (g.panel) g.set({ panel: null })
      else if (g.paused) g.set({ paused: false })
      else g.set({ paused: true, sheet: 'controls' })
      return
    }
    if (c === 'mute') return g.setSettings({ muted: !g.settings.muted })
    if (g.paused) return
    if (c === 'camera') g.cycleCamera()
    else if (c === 'reset') this.reset()
    else if (c === 'autodrive') g.set({ autodrive: !g.autodrive })
    else if (c === 'cars') g.set({ panel: g.panel === 'cars' ? null : 'cars' })
    else if (c === 'weather') g.set({ panel: g.panel === 'weather' ? null : 'weather' })
    else if (c === 'hud') g.setSettings({ hud: !g.settings.hud })
    else {
      const car = CAR_IDS[Number(c.slice(3)) - 1]
      if (car) g.set({ car })
    }
  }

  applySettings(s: Settings, first = false) {
    const q = PRESETS[s.quality]
    U.uFogEnd.value = s.renderDistance
    this.environment.terrain.viewDistance = s.renderDistance
    this.environment.terrain.reset()
    this.road.ahead = Math.min(3200, s.renderDistance * 0.8)
    const [size, span] = SHADOW_PRESETS[s.shadows]
    const key = `${s.quality}|${s.shadows}|${s.renderDistance}`
    if (key !== this.qualityKey) {
      this.qualityKey = key
      this.environment.vegetation.setQuality(q.treeNear, Math.min(q.treeRange, s.renderDistance * 0.45), size ? span + 6 : 0)
      this.environment.structures.castShadows = size > 0
      this.environment.structures.shadowRange = span + 10
      this.environment.structures.ahead = Math.min(3400, s.renderDistance * 0.75)
      this.environment.grass.setQuality(q.grassReach, q.grassPerCell)
      this.weather.rainAndSnow.quality = q.particles
      this.petals.quality = q.particles
      const rebuild = this.lighting.setShadows(size, span)
      if (rebuild && !first) this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material
        for (const x of Array.isArray(m) ? m : m ? [m] : []) x.needsUpdate = true
      })
      this.fit()
    }
    if (!s.adaptive && this.dpr !== this.maxDpr) this.setDpr((this.dpr = this.maxDpr))
    this.cameras.mouse = s.mouse
    this.cameras.follow = s.cameraFollow
    this.car.assist = s.assist
    this.audio.apply(s)
  }
  private qualityKey = ''

  /** Pick the sharpest resolution the quality setting allows for this window. */
  private fit = () => {
    const q = PRESETS[useGame.getState().settings.quality]
    const budget = Math.sqrt((q.megapixels * 1e6) / Math.max(1, window.innerWidth * window.innerHeight))
    this.maxDpr = Math.max(0.6, Math.min(q.dpr, window.devicePixelRatio || 1, budget))
    this.dpr = this.maxDpr
    this.setDpr(this.dpr)
  }

  /** Back onto the tarmac at the nearest point, keeping the distance driven. */
  reset() {
    this.car.place(Math.max(60, this.car.roadIndex))
    this.cameras.snap()
    this.stuck = 0
  }

  private soundTimer = 0
  private sounds = { warbler: 0, magpie: 0, cicada: 0, frogs: 0, city: 0, water: 0, bell: 0, chime: 0, deep: 0 }
  /** what you would hear here in Japan, worked out a few times a second */
  /** Japan's and South Korea's sounds, from what is around the car */
  private japanSounds(b: Float64Array, night: number, rain: number) {
    const s = this.sounds
    this.soundTimer -= 1
    if (this.soundTimer > 0) return s
    this.soundTimer = 15
    const f = this.field
    const c = this.car
    const season = f.season
    const country = b[J.sakura] + b[J.satoyama] + b[J.bamboo] + b[J.fuji] + 0.5 * b[J.kyoto]
    // Japan's spring bird is the bush warbler; Korea's everyday bird is the magpie, all year
    s.warbler = !f.korea && (season === 'spring' || season === 'summer') ? country * (1 - night) : 0
    s.magpie = f.korea ? (country + 0.3 * b[J.tokyo]) * (1 - night) : 0
    s.deep = f.korea ? 1 : 0
    s.cicada = season === 'summer' ? (country + 0.4 * b[J.tokyo]) * (1 - 0.85 * night) * (1 - rain) : 0
    s.frogs = (season === 'spring' || season === 'summer') && night > 0.5 ? b[J.satoyama] : 0
    s.city = b[J.tokyo]
    let wet = 0
    for (const [dx, dz] of [[50, 0], [-50, 0], [0, 50], [0, -50]]) if (f.natural(c.x + dx, c.z + dz) < 0.5) wet++
    s.water = Math.min(1, wet / 2) * (1 - b[J.tokyo])
    const k = Math.floor(c.roadIndex)
    s.bell = 0
    for (const side of [-1, 1] as const) {
      const use = f.plan.at(k, side).use
      if (use === 'temple' || use === 'shrine' || use === 'pagoda' || use === 'gates') s.bell = 1
    }
    s.chime = b[J.tokyo] > 0.5 && Math.abs(crossingOffset(f, c.roadIndex * DS)) < 14 ? 1 : 0
    return s
  }

  /** Snow on the ground all winter outside Farworld */
  private landSnow() {
    return this.field.abroad && this.field.season === 'winter' ? 0.78 : 0
  }

  /**
   * Go to another country, season or place. A new country is a new road; a new season in the same country keeps
   * the road and the car where they are. Car, speed, weather and distance carry over.
   */
  async go(country: Country, season: Season, biome?: Place) {
    const g = useGame.getState()
    if (g.travelling || !this.ready) return
    if (country === this.field.country && season === this.field.season) {
      if (biome) await this.travel(biome)
      return
    }
    const label = biome ? BIOME_LABEL[biome] : country !== this.field.country ? COUNTRY_LABEL[country] : `${SEASON_LABEL[season]} in ${COUNTRY_LABEL[country]}`
    g.set({ travelling: label, panel: null })
    await new Promise((r) => setTimeout(r, 420))
    const speed = this.car.v
    const d = this.car.distance
    const keep = country === this.field.country
    const progress = -this.car.z
    const index = this.car.roadIndex
    const field = new TerrainField(SEED, country, season)
    this.worker.dispose()
    this.worker = new WorldWorker({ seed: SEED, country, season })
    this.field = field
    this.environment.rebind(field, this.worker)
    this.road.rebind(field)
    this.car.field = field
    this.cameras.field = field
    let i = keep ? Math.max(60, index) : START
    if (biome) i = field.path.indexAtProgress(field.nextBiomeProgress(keep ? progress : 0, biome))
    this.car.place(i, Math.max(0, speed))
    this.car.distance = d
    this.weather.landSnow = this.landSnow()
    useGame.setState({ country, season })
    this.cameras.snap()
    this.cameras.update(0, this.car, input.drag, false)
    this.hold = true
    try {
      await this.settle(() => {})
    } catch (e) {
      console.error('[engine] go:', e)
    }
    this.hold = false
    await new Promise((r) => setTimeout(r, 80))
    g.set({ travelling: null })
  }

  /** Jump ahead to the next stretch of a biome. Speed, car, weather and distance all carry over. */
  async travel(biome: Place) {
    const g = useGame.getState()
    if (g.travelling || !this.ready) return
    g.set({ travelling: BIOME_LABEL[biome], panel: null })
    await new Promise((r) => setTimeout(r, 420))
    const speed = this.car.v
    const d = this.car.distance
    const p = this.field.nextBiomeProgress(-this.car.z, biome)
    this.car.place(this.field.path.indexAtProgress(p), Math.max(0, speed))
    this.car.distance = d
    this.cameras.snap()
    this.cameras.update(0, this.car, input.drag, false)
    this.environment.terrain.reset()
    this.hold = true
    try {
      await this.settle(() => {})
    } catch (e) {
      console.error('[engine] travel:', e)
    }
    this.hold = false
    await new Promise((r) => setTimeout(r, 80))
    g.set({ travelling: null })
  }
  private hold = false

  private dust(dt: number) {
    const c = this.car
    const s = this.weather.state
    const v = Math.abs(c.v)
    let rate = 0
    let size = 0.5
    let life = 0.7
    let alpha = 0.2
    let lift = 0.7
    const col = this.puffCol
    if (s.snow > 0.4 && v > 5) {
      rate = v * 1.1
      col.copy(s.fog).lerp(this.puffWhite, 0.4)
      size = 0.65
      alpha = 0.22
      life = 0.9
    } else if (s.wet > 0.6 && v > 8) {
      rate = v * 1.2
      col.copy(s.fog).multiplyScalar(1.15)
      size = 0.6
      alpha = 0.15
      life = 0.6
    } else if (c.offRoad > 0.4 && v > 4) {
      rate = v * 1.0
      col.setRGB(0.42, 0.34, 0.22).multiplyScalar(0.25 + s.sunPower * 0.16 + s.hemiPower * 0.12)
      size = 0.7
      alpha = 0.2
      life = 1.1
    }
    if (c.skid > 0.2 && s.wet < 0.5 && s.snow < 0.5 && c.offRoad < 0.4) {
      rate = 45
      col.copy(s.fog)
      size = 0.6
      alpha = 0.24
      lift = 0.4
      life = 1.1
    }
    if (!rate) return
    const sh = Math.sin(c.heading)
    const ch = Math.cos(c.heading)
    for (let n = this.puffs.rate(rate, dt); n > 0; n--) {
      const r = (Math.random() < 0.5 ? -1 : 1) * (0.7 + Math.random() * 0.2)
      const b = -1.5 - Math.random() * 0.4
      this.puffs.emit(c.x + sh * b + ch * r, c.y + 0.16, c.z - ch * b + sh * r, sh * c.v * 0.28 + (Math.random() - 0.5) * 1.6, lift + Math.random() * 0.9, -ch * c.v * 0.28 + (Math.random() - 0.5) * 1.6, size, life * (0.7 + 0.6 * Math.random()), col, alpha)
    }
  }
  private puffWhite = new THREE.Color(1, 1, 1)

  /** One tick of everything except drawing. */
  simulate(dt: number) {
    const w = this.weather.state
    const { car } = this
    U.uTime.value += dt
    car.wet = w.wet * (w.rain > 0.2 ? 1 : 0.6)
    car.snow = w.snow
    if (dt > 0) car.step(dt, input.playing ? input : IDLE)
    if (this.ready && useGame.getState().autodrive !== car.autodrive) useGame.setState({ autodrive: car.autodrive })
    if (car.inWater) {
      this.reset()
      this.say('Back on the road')
    } else if (Math.abs(car.lat) > 130) {
      this.reset()
      this.say('Back on the road')
    } else {
      this.stuck = car.offRoad > 0.5 && Math.abs(car.v) < 1 && input.throttle ? this.stuck + dt : 0
      if (this.stuck > 3) {
        this.stuck = -6
        this.say('Press R to return to the road')
      }
    }
    this.forward.set(Math.sin(car.heading), 0, -Math.cos(car.heading))
    this.vehicles.update(dt, car, w.lamps, clamp(w.sunPower / 3, 0, 1), this.camera.position)
    this.cameras.update(dt, car, input.drag, input.dragging)
    this.weather.update(dt, this.camera.position)
    const root = this.vehicles.root
    this.lighting.update(dt, w, root.position, this.forward)
    const lamp = CARS[this.vehicles.active].lamps.head
    this.lighting.headlights(w.lamps * w.lamps, this.v.set(0, lamp[1], lamp[2] + 0.1).applyEuler(root.rotation).add(root.position), this.forward)
    this.road.update(car.roadIndex)
    this.road.setWetness(w.wet, w.snow)
    U.uNight.value = clamp(w.lamps * 0.85 + w.stars * 0.15, 0, 1)
    this.environment.roadIndex = car.roadIndex
    this.renderer.toneMappingExposure = w.exposure
    this.environment.update(this.camera, dt)
    this.dust(dt)
    this.puffs.update(dt, this.camera.position)
    this.seasonal(dt)
    this.report(dt)
  }

  /** Mount Fuji on the horizon and petals or leaves in the air, wherever they belong */
  private seasonal(dt: number) {
    const f = this.field
    const cam = this.camera.position
    const s = this.weather.state
    if (!f.abroad) {
      SKY.uFuji.value = 0
      SKY.uTower.value = 0
      this.petals.amount = 0
      this.petals.update(dt, cam, s.wind, 1)
      return
    }
    const w = f.biomeAt(cam.x, cam.z, this.wHere)
    SKY.uFuji.value = f.korea ? 0 : clamp(w[J.fuji] + 0.85 * w[J.sakura] + 0.7 * w[J.satoyama] + 0.25 * w[J.bamboo] + 0.12 * w[J.tokyo] + 0.05 * w[J.kyoto], 0, 1)
    SKY.uTower.value = f.korea ? clamp(w[J.sakura] + 0.8 * w[J.tokyo], 0, 1) : 0
    SKY.uFujiCap.value = { spring: 0.44, summer: 0.8, autumn: 0.62, winter: 0.26 }[f.season]
    let a = 0
    if (f.season === 'spring') {
      a = w[J.sakura] * 0.9 + w[J.kyoto] * 0.35 + w[J.fuji] * 0.2 + w[J.satoyama] * 0.15 + w[J.tokyo] * 0.15
      const use = f.plan.at(Math.floor(this.car.roadIndex), this.car.lat < 0 ? -1 : 1).use
      a *= use === 'tunnel' ? 1.5 : use === 'avenue' ? 1.15 : 0.55
      // pushing through the trees at speed shakes more loose
      a *= 1 + 0.5 * Math.min(1, Math.abs(this.car.v) / 25) * clamp(w[J.sakura] * 2 - 1, 0, 1)
    } else if (f.season === 'autumn') a = 0.55 * (w[J.kyoto] * 0.8 + w[J.sakura] * 0.6 + w[J.fuji] * 0.45 + w[J.satoyama] * 0.45 + w[J.bamboo] * 0.15)
    this.petals.setKind(f.season === 'autumn' ? 'leaves' : 'petals')
    this.petals.amount = clamp(a * (1 - 0.7 * s.rain) * (1 - s.snowfall), 0, 1.3)
    const light = clamp(0.25 + 0.16 * s.sunPower * s.dip + 0.25 * s.hemiPower, 0.1, 1.3) * (1 - 0.6 * s.stars)
    this.petals.update(dt, cam, s.wind, light)
  }

  private say(notice: string) {
    useGame.setState({ notice })
    setTimeout(() => useGame.getState().notice === notice && useGame.setState({ notice: null }), 2600)
  }

  private report(dt: number) {
    const c = this.car
    const w = this.weather.state
    const b = this.field.biomeAt(c.x, c.z)
    this.audio.update(dt, {
      speed: c.v, throttle: c.throttle, brake: c.brake, skid: c.skid, offRoad: c.offRoad, rain: w.rain, snow: w.snow, wind: w.wind,
      night: w.stars, life: Math.max(0, 1 - 0.75 * b[4] - 0.9 * b[9]), cockpit: this.cameras.mode === 'cockpit',
      ...(this.field.abroad ? this.japanSounds(b, w.stars, w.rain) : {}),
    })
    telemetry.kmh = Math.abs(c.v) * 3.6
    telemetry.reverse = c.v < -0.3
    telemetry.metres = c.distance
    const r = this.audio.revs
    telemetry.gear = r.gear
    telemetry.rpm = r.rpm / r.of
    telemetry.offRoad = c.offRoad
    this.hudTimer -= dt
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.25
      telemetry.biome = this.field.dominantBiome(c.x, c.z)
      const n = this.field.nextChange(-c.z)
      telemetry.next = n.biome
      telemetry.nextMetres = Math.max(0, (this.field.path.indexAtProgress(n.at) - c.roadIndex) * DS)
    }
  }

  /** Trades resolution for frame rate on machines that need it. */
  private adapt(raw: number) {
    telemetry.fps += (1 / Math.max(raw, 0.001) - telemetry.fps) * 0.05
    if (!useGame.getState().settings.adaptive || raw > 0.5 || document.hidden) return
    const f = telemetry.fps
    this.slow = f < 50 ? this.slow + raw : 0
    this.fast = f > 57 ? this.fast + raw : 0
    if (this.slow > 1.5 && this.dpr > 0.6) {
      this.dpr = Math.max(0.6, this.dpr * 0.88)
      this.setDpr(this.dpr)
      this.slow = 0
      this.fast = -6
    } else if (this.fast > 6 && this.dpr < this.maxDpr) {
      this.dpr = Math.min(this.maxDpr, this.dpr * 1.08)
      this.setDpr(this.dpr)
      this.fast = 0
    }
  }

  frame(raw: number) {
    // nothing to draw behind the travel curtain, and the loader can use the time
    if (!this.ready || this.hold) return
    const g = useGame.getState()
    const dt = Math.min(raw, 0.1)
    input.playing = g.phase === 'playing' && !g.paused && !g.travelling
    if (g.paused) {
      // the world holds still, but you can look around
      this.cameras.update(dt, this.car, input.drag, input.dragging)
      this.environment.update(this.camera, dt)
    } else this.simulate(dt)
    this.adapt(raw)
    this.render()
  }

  render() {
    this.renderer.info.reset()
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.disposed = true
    this.ready = false
    this.off.forEach((f) => f())
    input.onCommand = null
    this.scene.remove(this.world)
    this.vehicles.dispose()
    this.weather.dispose()
    this.audio.dispose()
    this.road?.dispose()
    this.environment?.dispose()
    this.lighting?.dispose()
    this.sky?.dispose()
    this.puffs?.dispose()
    this.petals?.dispose()
    this.worker?.dispose()
  }
}

const IDLE = { throttle: 0, brake: 0, steer: 0, handbrake: false }
const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0))
