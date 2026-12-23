import { CARS, type CarId, type EngineVoice } from '../config/cars'
import { clamp, mulberry } from '../core/noise'
import type { Settings } from '../store/useGameStore'

export interface AudioFrame {
  speed: number
  throttle: number
  brake: number
  skid: number
  offRoad: number
  rain: number
  snow: number
  wind: number
  /** 0 day .. 1 night */
  night: number
  /** birdsong and insects: how alive the surroundings are */
  life: number
  cockpit: boolean
  /** Japan's sounds, 0..1 each; Farworld leaves them out */
  warbler?: number
  magpie?: number
  /** 1 for Korea's bigger, deeper temple bells */
  deep?: number
  cicada?: number
  frogs?: number
  city?: number
  water?: number
  bell?: number
  chime?: number
}

const GEARS = [0, 11, 19, 28, 38, 54]

/** Everything you hear is synthesised here; there are no sound files. */
export class AudioManager {
  private ctx: AudioContext | null = null
  private master!: GainNode
  private engineBus!: GainNode
  private worldBus!: GainNode
  private noise!: AudioBuffer
  private engines = new Map<CarId, AudioBuffer>()
  private engine: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode; car: CarId } | null = null
  private loops!: Record<'wind' | 'road' | 'rain' | 'drops' | 'skid' | 'gravel' | 'breeze' | 'crickets' | 'city' | 'hum' | 'water' | 'cicada' | 'frogs', { gain: GainNode; filter: BiquadFilterNode }>
  private warble = 6
  private chatter = 4
  private toll = 12
  private chimed = 0
  private settings: Settings | null = null
  private car: CarId = 'cyberpunk'
  private gear = 1
  private rpm = 0
  private shift = 0
  private bird = 3
  private paused = false

  /** Browsers only allow sound after a click or key press, so nothing is created until then. */
  start(car: CarId) {
    if (this.ctx) {
      void this.ctx.resume()
      return
    }
    try {
      this.ctx = new AudioContext({ latencyHint: 'interactive' })
    } catch (e) {
      console.warn('[audio] no audio output available, continuing without sound', e)
      return
    }
    const c = this.ctx
    const limiter = c.createDynamicsCompressor()
    limiter.threshold.value = -14
    limiter.ratio.value = 5
    this.master = c.createGain()
    this.master.gain.value = 0
    this.engineBus = c.createGain()
    this.worldBus = c.createGain()
    this.engineBus.connect(this.master)
    this.worldBus.connect(this.master)
    this.master.connect(limiter).connect(c.destination)
    this.noise = this.makeNoise()
    const loop = (type: BiquadFilterType, f: number, q = 0.7, buf = this.noise) => {
      const s = c.createBufferSource()
      s.buffer = buf
      s.loop = true
      s.loopStart = 0
      const filter = c.createBiquadFilter()
      filter.type = type
      filter.frequency.value = f
      filter.Q.value = q
      const gain = c.createGain()
      gain.gain.value = 0
      s.connect(filter).connect(gain).connect(this.worldBus)
      s.start(0, Math.random() * 2)
      return { gain, filter }
    }
    this.loops = {
      wind: loop('bandpass', 420, 0.5),
      road: loop('lowpass', 240, 0.8),
      rain: loop('highpass', 1800, 0.4),
      drops: loop('bandpass', 3200, 0.8, this.makeDrops()),
      skid: loop('bandpass', 1150, 5),
      gravel: loop('bandpass', 900, 0.6, this.makeDrops(0.5)),
      breeze: loop('bandpass', 300, 0.9),
      crickets: loop('highpass', 2500, 0.5, this.makeCrickets()),
      city: loop('lowpass', 210, 0.6),
      hum: loop('bandpass', 620, 1.4),
      water: loop('bandpass', 1100, 0.9, this.makeDrops(2.2)),
      cicada: loop('bandpass', 4600, 0.8, this.makeCicadas()),
      frogs: loop('lowpass', 1800, 0.6, this.makeFrogs()),
    }
    this.setCar(car)
    if (this.settings) this.apply(this.settings)
  }

  private makeNoise() {
    const c = this.ctx!
    const n = c.sampleRate * 4
    const b = c.createBuffer(2, n, c.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch)
      let p = 0
      for (let i = 0; i < n; i++) {
        const w = Math.random() * 2 - 1
        p = 0.97 * p + 0.03 * w
        d[i] = w * 0.35 + p * 2.2
      }
      // cross-fade the seam
      const f = 4000
      for (let i = 0; i < f; i++) d[i] = d[i] * (i / f) + d[n - f + i] * (1 - i / f)
    }
    return b
  }

  private makeDrops(dense = 1) {
    const c = this.ctx!
    const n = c.sampleRate * 3
    const b = c.createBuffer(2, n, c.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch)
      for (let k = 0; k < 900 * dense; k++) {
        const at = Math.floor(Math.random() * (n - 900))
        const a = 0.15 + Math.random() ** 3 * 0.8
        const t = 40 + Math.random() * 160
        for (let i = 0; i < 800; i++) d[at + i] += a * Math.exp(-i / t) * (Math.random() * 2 - 1)
      }
    }
    return b
  }

  private makeCrickets() {
    const c = this.ctx!
    const n = c.sampleRate * 4
    const b = c.createBuffer(2, n, c.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch)
      for (let v = 0; v < 5; v++) {
        const f = 3900 + v * 260 + ch * 90
        const rate = 1.6 + v * 0.35
        for (let i = 0; i < n; i++) {
          const t = i / c.sampleRate
          const chirp = (t * rate + v * 0.21) % 1
          if (chirp > 0.34) continue
          const pulse = Math.max(0, Math.sin(chirp * 2 * Math.PI * 9))
          d[i] += Math.sin(2 * Math.PI * f * t) * pulse * 0.09 * Math.min(1, i / 400, (n - i) / 400)
        }
      }
    }
    return b
  }

  /** A loop of whole engine cycles at 2000 rpm; pitch follows revs through playback rate. */
  /** a summer cicada: a fast pulsing whine that swells and fades, four seconds that loop cleanly */
  private makeCicadas() {
    const c = this.ctx!
    const sr = c.sampleRate
    const n = sr * 4
    const b = c.createBuffer(2, n, sr)
    const r = mulberry(31)
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch)
      const ph = ch * 0.37
      for (let i = 0; i < n; i++) {
        const t = i / sr
        const carrier = Math.sin(2 * Math.PI * (4800 + ch * 40) * t + 0.6 * Math.sin(2 * Math.PI * 12 * t))
        const pulse = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * 190 * t), 3)
        const swell = Math.pow(Math.sin(Math.PI * (t / 4 + ph)), 2)
        d[i] = (carrier * pulse * (0.3 + 0.7 * swell) + (r() - 0.5) * 0.06) * 0.35
      }
    }
    return b
  }

  /** frogs in the paddies at night: overlapping croaks of a few quick pulses */
  private makeFrogs() {
    const c = this.ctx!
    const sr = c.sampleRate
    const n = sr * 6
    const b = c.createBuffer(2, n, sr)
    const r = mulberry(47)
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch)
      for (let k = 0; k < 70; k++) {
        const start = Math.floor(r() * n)
        const f = 380 + 420 * r()
        const pulses = 3 + Math.floor(r() * 5)
        const rate = 18 + 14 * r()
        const amp = 0.08 + 0.22 * r()
        const len = Math.floor((pulses / rate) * sr)
        for (let i = 0; i < len; i++) {
          const t = i / sr
          const env = Math.pow(Math.max(0, Math.sin(Math.PI * ((t * rate) % 1))), 2) * Math.min(1, (len - i) / (sr * 0.02))
          const v = Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(4 * Math.PI * f * t) + 0.25 * Math.sin(6 * Math.PI * f * t)
          d[(start + i) % n] += v * env * amp
        }
      }
    }
    return b
  }

  private makeEngine(v: EngineVoice): AudioBuffer {
    const c = this.ctx!
    const sr = c.sampleRate
    const r = mulberry(v.cylinders * 31 + Math.round(v.tone * 100))
    if (v.kind === 'electric') {
      const n = Math.round(sr * 2)
      const b = c.createBuffer(1, n, sr)
      const d = b.getChannelData(0)
      const parts: [number, number][] = [[60, 0.5], [120, 0.3], [180, 0.12], [480, 0.2], [960, 0.11], [1440, 0.06], [2160, 0.035]]
      for (let i = 0; i < n; i++) {
        const t = i / sr
        let s = 0
        for (const [f, a] of parts) s += a * Math.sin(2 * Math.PI * f * t + 0.6 * Math.sin(2 * Math.PI * 3 * t))
        d[i] = s * 0.6
      }
      return b
    }
    const cycle = (sr * 60 * 2) / 2000
    const cycles = 10
    const n = Math.round(cycle * cycles)
    const b = c.createBuffer(1, n, sr)
    const d = b.getChannelData(0)
    const cyl = Array.from({ length: v.cylinders }, () => ({ a: 1 - v.growl * 0.45 * r(), o: (r() - 0.5) * v.growl * 0.22, f: 1 + (r() - 0.5) * 0.12 }))
    const f1 = 74 * v.tone
    const f2 = 210 * v.tone
    const f3 = 520 * v.tone
    const len = Math.round(sr * 0.055)
    for (let k = 0; k < cycles; k++)
      cyl.forEach((q, j) => {
        const at = Math.round(cycle * (k + (j + q.o) / v.cylinders) + n) % n
        const a = q.a * (0.92 + 0.16 * r())
        for (let i = 0; i < len; i++) {
          const t = i / sr
          const e = Math.exp(-t * 62)
          const s =
            Math.sin(2 * Math.PI * f1 * q.f * t) * e +
            0.65 * Math.sin(2 * Math.PI * f2 * q.f * t) * Math.exp(-t * 105) +
            0.3 * v.growl * Math.sin(2 * Math.PI * f3 * t) * Math.exp(-t * 170) +
            0.22 * v.growl * (r() * 2 - 1) * Math.exp(-t * 130)
          d[(at + i) % n] += s * a
        }
      })
    let m = 0
    for (let i = 0; i < n; i++) {
      d[i] = Math.tanh(d[i] * (0.8 + v.growl * 0.6))
      m = Math.max(m, Math.abs(d[i]))
    }
    for (let i = 0; i < n; i++) d[i] *= 0.85 / m
    return b
  }

  setCar(id: CarId) {
    this.car = id
    if (!this.ctx || this.engine?.car === id) return
    const c = this.ctx
    let buf = this.engines.get(id)
    if (!buf) this.engines.set(id, (buf = this.makeEngine(CARS[id].voice)))
    const old = this.engine
    if (old) {
      old.gain.gain.cancelScheduledValues(c.currentTime)
      old.gain.gain.setTargetAtTime(0, c.currentTime, 0.04)
      old.src.stop(c.currentTime + 0.3)
      old.src.onended = () => {
        old.src.disconnect()
        old.filter.disconnect()
        old.gain.disconnect()
      }
    }
    const src = c.createBufferSource()
    src.buffer = buf
    src.loop = true
    const filter = c.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 600
    filter.Q.value = 0.8
    const gain = c.createGain()
    gain.gain.value = 0
    src.connect(filter).connect(gain).connect(this.engineBus)
    src.start()
    this.engine = { src, gain, filter, car: id }
  }

  apply(s: Settings) {
    this.settings = s
    if (!this.ctx) return
    const t = this.ctx.currentTime
    this.master.gain.setTargetAtTime(s.muted || this.paused ? 0 : s.master, t, 0.06)
    this.engineBus.gain.setTargetAtTime(s.engine * 0.75, t, 0.06)
    this.worldBus.gain.setTargetAtTime(s.ambience, t, 0.06)
  }

  setPaused(p: boolean) {
    this.paused = p
    if (this.settings) this.apply(this.settings)
  }

  /** Runs even without sound, so the HUD can show revs and gear. */
  private gearbox(speed: number, throttle: number, dt: number) {
    const v = CARS[this.car].voice
    const a = Math.abs(speed)
    this.shift = Math.max(0, this.shift - dt)
    if (v.kind === 'electric') {
      this.gear = 1
      this.rpm += (v.idle + (v.redline - v.idle) * clamp(a / 54, 0, 1) - this.rpm) * Math.min(1, dt * 9)
      return
    }
    const top = GEARS[this.gear]
    const span = v.redline * (0.62 + 0.3 * throttle)
    if (this.shift === 0) {
      if (this.gear < 5 && (a / top) * v.redline > span + 0.02 * v.redline && a < 60) {
        this.gear++
        this.shift = 0.22
      } else if (this.gear > 1 && a < GEARS[this.gear - 1] * 0.52) {
        this.gear--
        this.shift = 0.18
      }
    }
    const target = Math.max(v.idle + throttle * 500 * (a < 2 ? 2.4 : 0), (a / GEARS[this.gear]) * v.redline)
    this.rpm += (target - this.rpm) * Math.min(1, dt * (this.shift > 0 ? 14 : 10))
  }

  get revs() {
    return { rpm: this.rpm, gear: this.gear, of: CARS[this.car].voice.redline }
  }

  update(dt: number, f: AudioFrame) {
    this.gearbox(f.speed, f.throttle, dt)
    const c = this.ctx
    if (!c || c.state !== 'running' || dt <= 0) return
    const t = c.currentTime
    const s = Math.abs(f.speed)
    const k = clamp(s / 45, 0, 1)
    const set = (p: AudioParam, v: number, tc = 0.09) => p.setTargetAtTime(v, t, tc)
    if (this.engine) {
      const v = CARS[this.car].voice
      const rev = clamp(this.rpm / v.redline, 0, 1)
      const load = this.shift > 0 ? 0.25 : 0.3 + 0.7 * f.throttle
      if (v.kind === 'electric') {
        set(this.engine.src.playbackRate, 0.55 + rev * 4.2, 0.05)
        set(this.engine.filter.frequency, 500 + rev * 5200 + f.throttle * 900)
        set(this.engine.gain.gain, (0.09 + 0.42 * rev) * (0.45 + 0.55 * load) + (s < 0.5 ? 0.02 : 0))
      } else {
        set(this.engine.src.playbackRate, Math.max(0.28, this.rpm / 2000), 0.04)
        set(this.engine.filter.frequency, (320 + rev * 2100) * (0.5 + load * 1.1) * (f.cockpit ? 0.75 : 1))
        set(this.engine.gain.gain, (0.22 + 0.3 * rev) * (0.5 + 0.6 * load))
      }
    }
    const L = this.loops
    set(L.wind.gain.gain, 0.5 * k * k * (f.cockpit ? 0.6 : 1))
    set(L.wind.filter.frequency, 320 + 900 * k)
    set(L.road.gain.gain, 0.75 * Math.min(1, s / 22) * (1 - f.snow * 0.5))
    set(L.road.filter.frequency, 150 + 520 * k + f.rain * 500)
    set(L.gravel.gain.gain, 0.9 * f.offRoad * Math.min(1, s / 8))
    set(L.rain.gain.gain, 0.17 * f.rain + 0.14 * f.rain * Math.min(1, s / 20), 0.5)
    set(L.drops.gain.gain, (f.cockpit ? 0.5 : 0.24) * f.rain, 0.5)
    const squeal = clamp(f.skid * (1 - f.offRoad) * (1 - f.rain * 0.7) * (1 - f.snow), 0, 1)
    set(L.skid.gain.gain, squeal * 1.1, 0.05)
    set(L.skid.filter.frequency, 850 + 480 * Math.min(1, s / 25))
    const gust = 0.5 + 0.5 * Math.sin(t * 0.37) * Math.sin(t * 0.13 + 1)
    set(L.breeze.gain.gain, (0.05 + 0.05 * f.wind + 0.16 * f.snow) * gust, 0.6)
    set(L.breeze.filter.frequency, 240 + 260 * gust + f.snow * 260, 0.6)
    set(L.crickets.gain.gain, 0.5 * f.night * f.life * (1 - k * 0.7), 0.8)
    // Japan
    set(L.city.gain.gain, 0.32 * (f.city ?? 0) * (1 - 0.4 * k), 0.8)
    set(L.hum.gain.gain, 0.05 * (f.city ?? 0) * (1 - f.night * 0.5), 0.8)
    set(L.water.gain.gain, 0.14 * (f.water ?? 0) * (1 - k * 0.6), 0.8)
    set(L.cicada.gain.gain, 0.09 * (f.cicada ?? 0) * (1 - k * 0.5), 1.2)
    set(L.frogs.gain.gain, 0.22 * (f.frogs ?? 0) * (1 - k * 0.6), 1.2)
    if (!this.paused) {
      this.warble -= dt
      if (this.warble <= 0) {
        this.warble = 7 + Math.random() * 12
        const w = (f.warbler ?? 0) * (1 - f.rain) * (1 - k * 0.5)
        if (w > 0.15) this.uguisu(w)
      }
      this.chatter -= dt
      if (this.chatter <= 0) {
        this.chatter = 5 + Math.random() * 10
        const w = (f.magpie ?? 0) * (1 - f.rain) * (1 - k * 0.5)
        if (w > 0.15) this.magpie(w)
      }
      this.toll -= dt
      if (this.toll <= 0) {
        this.toll = 9
        if ((f.bell ?? 0) > 0.5 && Math.random() < 0.5) {
          this.temple(f.deep ?? 0)
          this.toll = 26 + Math.random() * 20
        }
      }
      this.chimed -= dt
      if ((f.chime ?? 0) > 0.5 && this.chimed <= 0) {
        this.crossingChime()
        this.chimed = 6
      }
    }
    this.bird -= dt
    if (this.bird <= 0) {
      this.bird = 1.2 + Math.random() * 5
      const amount = f.life * (1 - f.night) * (1 - f.rain) * (1 - f.snow * 0.9) * (1 - k * 0.65)
      if (amount > 0.1 && !this.paused) this.chirp(amount)
    }
  }

  private chirp(level: number) {
    const c = this.ctx!
    const pan = c.createStereoPanner()
    pan.pan.value = Math.random() * 1.6 - 0.8
    const g = c.createGain()
    g.gain.value = 0
    const o = c.createOscillator()
    o.type = 'sine'
    o.connect(g).connect(pan).connect(this.worldBus)
    const base = 2300 + Math.random() * 2200
    const notes = 2 + Math.floor(Math.random() * 5)
    let t = c.currentTime + 0.02
    for (let i = 0; i < notes; i++) {
      const d = 0.05 + Math.random() * 0.09
      const f = base * (0.85 + Math.random() * 0.4)
      o.frequency.setValueAtTime(f, t)
      o.frequency.exponentialRampToValueAtTime(f * (0.8 + Math.random() * 0.5), t + d)
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.035 * level * (0.4 + Math.random() * 0.6), t + d * 0.3)
      g.gain.linearRampToValueAtTime(0, t + d)
      t += d + 0.03 + Math.random() * 0.07
    }
    o.start()
    o.stop(t + 0.05)
    o.onended = () => {
      o.disconnect()
      g.disconnect()
      pan.disconnect()
    }
  }

  /** one whistled note with a glide and a little vibrato */
  private note(o: OscillatorNode, g: GainNode, t: number, d: number, f0: number, f1: number, level: number) {
    o.frequency.setValueAtTime(f0, t)
    o.frequency.exponentialRampToValueAtTime(f1, t + d)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(level, t + Math.min(0.04, d * 0.3))
    g.gain.setValueAtTime(level, t + d * 0.75)
    g.gain.linearRampToValueAtTime(0, t + d)
  }

  private voice(pan: number) {
    const c = this.ctx!
    const p = c.createStereoPanner()
    p.pan.value = pan
    const g = c.createGain()
    g.gain.value = 0
    const o = c.createOscillator()
    o.type = 'sine'
    o.connect(g).connect(p).connect(this.worldBus)
    o.onended = () => {
      o.disconnect()
      g.disconnect()
      p.disconnect()
    }
    return { o, g }
  }

  /** the Japanese bush warbler's spring song: a long rising whistle, then ho-ke-kyo */
  private uguisu(level: number) {
    const c = this.ctx!
    const { o, g } = this.voice(Math.random() * 1.4 - 0.7)
    const v = 0.045 * level
    let t = c.currentTime + 0.05
    const s = 0.92 + Math.random() * 0.16
    this.note(o, g, t, 1.15, 1050 * s, 1260 * s, v * 0.8)
    t += 1.45
    this.note(o, g, t, 0.13, 1500 * s, 1560 * s, v)
    t += 0.17
    this.note(o, g, t, 0.09, 1750 * s, 2650 * s, v)
    t += 0.12
    this.note(o, g, t, 0.42, 2150 * s, 1880 * s, v)
    o.start()
    o.stop(t + 0.5)
  }

  /** a temple bell somewhere off in the trees: deep, slightly out-of-tune partials that hum for a long time */
  private temple(deep = 0) {
    const c = this.ctx!
    const out = c.createGain()
    out.gain.value = 0.11
    const p = c.createStereoPanner()
    p.pan.value = Math.random() * 1.2 - 0.6
    out.connect(p).connect(this.worldBus)
    const t = c.currentTime + 0.05
    // a Korean temple bell is bigger, lower, and beats slowly as it fades
    const base = deep > 0.5 ? 62 + Math.random() * 6 : 96 + Math.random() * 12
    for (const [m, a, d] of [[1, 1, 9], [1.004, 0.8, 9], [2.02, 0.5, 6], [2.94, 0.34, 4], [4.16, 0.22, 2.6], [5.43, 0.14, 1.8]] as const) {
      const o = c.createOscillator()
      o.type = 'sine'
      o.frequency.value = base * m
      const g = c.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(a, t + 0.012)
      g.gain.exponentialRampToValueAtTime(0.0008, t + d)
      o.connect(g).connect(out)
      o.start(t)
      o.stop(t + d + 0.1)
      o.onended = () => {
        o.disconnect()
        g.disconnect()
      }
    }
    setTimeout(() => {
      out.disconnect()
      p.disconnect()
    }, 10500)
  }

  /** a magpie's rattling chatter: a run of short, harsh, noisy calls */
  private magpie(level: number) {
    const c = this.ctx!
    const pan = c.createStereoPanner()
    pan.pan.value = Math.random() * 1.4 - 0.7
    pan.connect(this.worldBus)
    const n = 4 + Math.floor(Math.random() * 5)
    const t0 = c.currentTime + 0.05
    const gap = 0.12 + Math.random() * 0.04
    for (let i = 0; i < n; i++) {
      const s = c.createBufferSource()
      s.buffer = this.noise
      const f = c.createBiquadFilter()
      f.type = 'bandpass'
      f.frequency.value = 1500 + Math.random() * 400
      f.Q.value = 3.5
      const o = c.createOscillator()
      o.type = 'square'
      o.frequency.value = 900 + Math.random() * 120
      const og = c.createGain()
      og.gain.value = 0.25
      const g = c.createGain()
      const t = t0 + i * gap
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.06 * level, t + 0.008)
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.075)
      s.connect(f).connect(g)
      o.connect(og).connect(f)
      g.connect(pan)
      s.start(t, Math.random() * 2)
      s.stop(t + 0.09)
      o.start(t)
      o.stop(t + 0.09)
      s.onended = () => {
        s.disconnect()
        o.disconnect()
        og.disconnect()
        f.disconnect()
        g.disconnect()
      }
    }
    setTimeout(() => pan.disconnect(), (n * gap + 0.5) * 1000)
  }

  /** the two-tone chirp of a pedestrian crossing signal */
  private crossingChime() {
    const c = this.ctx!
    const { o, g } = this.voice(Math.random() * 0.8 - 0.4)
    let t = c.currentTime + 0.05
    for (let k = 0; k < 4; k++) {
      this.note(o, g, t, 0.09, 2900, 2800, 0.03)
      t += 0.14
      this.note(o, g, t, 0.12, 2300, 2250, 0.03)
      t += 0.42
    }
    o.start()
    o.stop(t + 0.1)
  }

  private burst(freq: number, q: number, level: number, attack: number, decay: number, when = 0) {
    const c = this.ctx
    if (!c || c.state !== 'running') return
    const s = c.createBufferSource()
    s.buffer = this.noise
    s.loop = true
    const f = c.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.value = freq
    f.Q.value = q
    const g = c.createGain()
    const t = c.currentTime + when
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(level, t + attack)
    g.gain.exponentialRampToValueAtTime(0.001, t + attack + decay)
    s.connect(f).connect(g).connect(this.worldBus)
    s.start(t, Math.random() * 3)
    s.stop(t + attack + decay + 0.1)
    s.onended = () => {
      s.disconnect()
      f.disconnect()
      g.disconnect()
    }
  }

  thunder(delay: number, power: number) {
    this.burst(180, 0.7, 0.9 * power, 0.12, 3.8, delay)
    this.burst(70, 1, 1.2 * power, 0.5, 5, delay + 0.35)
  }

  impact(speed: number) {
    const p = clamp(speed / 14, 0.1, 1)
    this.burst(260, 1.2, 1.3 * p, 0.004, 0.28)
    this.burst(2600, 0.6, 0.4 * p, 0.002, 0.16)
  }

  dispose() {
    void this.ctx?.close()
    this.ctx = null
  }
}
