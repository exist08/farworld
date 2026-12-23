import * as THREE from 'three'
import { LOOKS, type Weather, type WeatherLook } from '../config/weather'
import { clamp, damp, lerp } from '../core/noise'
import { U } from '../core/uniforms'
import { Precipitation } from './Precipitation'
import { SKY } from './Sky'

const COLOURS = ['sun', 'hemiSky', 'hemiGround', 'top', 'fog', 'glow', 'cloudLight', 'cloudDark'] as const
type ColourKey = (typeof COLOURS)[number]
type NumberKey = Exclude<keyof WeatherLook, ColourKey>
const NUMBERS = (Object.keys(LOOKS.sunny) as (keyof WeatherLook)[]).filter((k) => !COLOURS.includes(k as ColourKey)) as NumberKey[]

export type WeatherState = Record<NumberKey, number> & Record<ColourKey, THREE.Color> & {
  /** the key light dims while it swings across the sky */
  dip: number
  flash: number
  changing: boolean
  settled: boolean
}

const unpack = (l: WeatherLook) => {
  const o = {} as Record<string, unknown>
  for (const k of NUMBERS) o[k] = l[k]
  for (const k of COLOURS) o[k] = new THREE.Color(l[k])
  return o as Record<NumberKey, number> & Record<ColourKey, THREE.Color>
}

const SECONDS = 4

/**
 * Owns what the weather looks like right now. Changing weather only moves a target: sky, light, fog, road and
 * particles all read from `state`, so nothing in the world is rebuilt.
 */
export class WeatherManager {
  readonly rainAndSnow = new Precipitation()
  current: Weather
  readonly state: WeatherState
  private from: ReturnType<typeof unpack>
  private to: ReturnType<typeof unpack>
  private t = 1
  private bolt = 6
  private flashes: number[] = []
  private tone = new THREE.Color()
  onThunder: ((delay: number, power: number) => void) | null = null
  /** snow left on the land by the season */
  landSnow = 0

  constructor(initial: Weather) {
    this.current = initial
    this.from = unpack(LOOKS[initial])
    this.to = unpack(LOOKS[initial])
    this.state = { ...unpack(LOOKS[initial]), dip: 1, flash: 0, changing: false, settled: true }
    this.push(0)
  }

  set(w: Weather) {
    if (w === this.current) return
    this.current = w
    // start from whatever is on screen, so interrupting a transition never jumps
    for (const k of NUMBERS) this.from[k] = this.state[k]
    for (const k of COLOURS) this.from[k].copy(this.state[k])
    const l = LOOKS[w]
    for (const k of NUMBERS) this.to[k] = l[k]
    for (const k of COLOURS) this.to[k].set(l[k])
    this.t = 0
  }

  update(dt: number, camera: THREE.Vector3) {
    const s = this.state
    if (this.t < 1) {
      this.t = Math.min(1, this.t + dt / SECONDS)
      const e = this.t * this.t * (3 - 2 * this.t)
      for (const k of NUMBERS) s[k] = lerp(this.from[k], this.to[k], e)
      for (const k of COLOURS) s[k].lerpColors(this.from[k], this.to[k], e)
      // fog distance reads better blended in log space
      s.density = Math.exp(lerp(Math.log(this.from.density), Math.log(this.to.density), e))
      const swing = clamp(Math.abs(this.from.azimuth - this.to.azimuth) / 70, 0, 1)
      s.dip = 1 - swing * 0.85 * Math.sin(Math.PI * e)
      s.changing = this.t < 1
      if (this.t >= 1) s.settled = true
    }
    this.lightning(dt)
    this.push(dt)
    this.tone.copy(s.fog).multiplyScalar(s.rain > 0.05 ? 1.35 : 1.15)
    if (s.snowfall > 0.3) this.tone.lerp(WHITE, 0.45 * s.snowfall)
    this.rainAndSnow.update(dt, camera, s.rain, s.snowfall, s.wind, this.tone)
  }

  private lightning(dt: number) {
    const s = this.state
    s.flash *= 1 - damp(9, dt)
    if (s.rain < 0.8) return
    this.bolt -= dt
    if (this.bolt <= 0) {
      this.bolt = 14 + Math.random() * 22
      this.flashes = [0, 0.11 + Math.random() * 0.06]
      this.onThunder?.(0.9 + Math.random() * 2.6, 0.5 + Math.random() * 0.5)
    }
    if (this.flashes.length) {
      this.flashes = this.flashes.map((f) => f - dt)
      if (this.flashes[0] <= 0) {
        this.flashes.shift()
        // kept soft: a glow in the clouds rather than a strobe
        s.flash = Math.max(s.flash, 0.4)
      }
    }
  }

  private push(dt: number) {
    const s = this.state
    const a = (s.azimuth * Math.PI) / 180
    const e = (s.elevation * Math.PI) / 180
    U.uSunDir.value.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e))
    U.uFogCol.value.copy(s.fog)
    U.uFogSun.value.copy(s.glow).multiplyScalar(s.glowPower * s.dip)
    U.uFogDen.value = s.density
    U.uFogLow.value = s.mist
    U.uWet.value = s.wet
    U.uSnow.value = Math.max(s.snow, this.landSnow)
    U.uSnowRoad.value = s.snow
    U.uRain.value = s.rain
    U.uWind.value = s.wind
    U.uCloudShade.value = s.cloudShade
    U.uCloudOff.value.x += dt * 9 * s.wind
    U.uCloudOff.value.y += dt * 5 * s.wind
    SKY.uTop.value.copy(s.top)
    SKY.uCover.value = s.cloudCover
    SKY.uSoft.value = s.cloudSoft
    SKY.uCloudL.value.copy(s.cloudLight)
    SKY.uCloudD.value.copy(s.cloudDark)
    SKY.uStars.value = s.stars
    SKY.uMoon.value = s.moon
    SKY.uDisc.value = s.disc * s.dip
    SKY.uDiscCol.value.copy(s.sun)
    SKY.uFlash.value = s.flash
  }

  dispose() {
    this.rainAndSnow.dispose()
  }
}
const WHITE = new THREE.Color(1, 1, 1)
