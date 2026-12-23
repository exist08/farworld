import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { COUNTRIES, SEASONS, type Country, type Season } from '../config/biomes'
import { CAR_IDS, type CarId } from '../config/cars'
import type { Quality, ShadowQuality } from '../config/quality'
import { WEATHERS, type Weather } from '../config/weather'

export const CAMERAS = ['chase', 'close', 'cockpit'] as const
export type CameraMode = (typeof CAMERAS)[number]
export const CAMERA_LABEL: Record<CameraMode, string> = { chase: 'Chase', close: 'Close', cockpit: 'First person' }

export type Panel = 'cars' | 'weather' | 'places' | null

export type Sheet = 'settings' | 'controls' | 'credits'

export interface Settings {
  quality: Quality
  /** metres */
  renderDistance: number
  shadows: ShadowQuality
  adaptive: boolean
  mouse: number
  cameraFollow: number
  master: number
  engine: number
  ambience: number
  muted: boolean
  hud: boolean
  assist: boolean
}

export const DEFAULTS: Settings = {
  quality: 'high',
  renderDistance: 4500,
  shadows: 'medium',
  adaptive: true,
  mouse: 1,
  cameraFollow: 1,
  master: 0.8,
  engine: 0.7,
  ambience: 0.8,
  muted: false,
  hud: true,
  assist: true,
}

interface GameState {
  phase: 'loading' | 'ready' | 'playing' | 'error'
  progress: number
  loadingLabel: string
  error: string | null
  paused: boolean
  panel: Panel
  /** which page the pause sheet opens on */
  sheet: Sheet
  car: CarId
  weather: Weather
  camera: CameraMode
  autodrive: boolean
  country: Country
  season: Season
  /** what the travel curtain says while it is down */
  travelling: string | null
  notice: string | null
  previews: Partial<Record<CarId, string>>
  settings: Settings
  set: (p: Partial<Omit<GameState, 'set' | 'setSettings' | 'cycleCamera'>>) => void
  setSettings: (p: Partial<Settings>) => void
  cycleCamera: () => void
}

/**
 * Choices the player makes. Anything that changes every frame (speed, position) lives in game/telemetry.ts
 * instead, so driving never causes a React render.
 */
export const useGame = create<GameState>()(
  persist(
    (set) => ({
      phase: 'loading',
      progress: 0,
      loadingLabel: 'Starting',
      error: null,
      paused: false,
      panel: null,
      sheet: 'controls',
      car: 'cyberpunk',
      weather: 'sunny',
      camera: 'chase',
      autodrive: false,
      country: 'farworld',
      season: 'spring',
      travelling: null,
      notice: null,
      previews: {},
      settings: DEFAULTS,
      set,
      setSettings: (p) => set((s) => ({ settings: { ...s.settings, ...p } })),
      cycleCamera: () => set((s) => ({ camera: CAMERAS[(CAMERAS.indexOf(s.camera) + 1) % CAMERAS.length] })),
    }),
    {
      name: 'farworld',
      version: 1,
      partialize: (s) => ({ settings: s.settings, car: s.car, weather: s.weather, camera: s.camera, country: s.country, season: s.season }),
      merge: (saved, now) => {
        const s = (saved ?? {}) as Partial<GameState>
        return {
          ...now,
          // ignore saved choices this version no longer has
          car: CAR_IDS.includes(s.car as CarId) ? (s.car as CarId) : now.car,
          weather: WEATHERS.includes(s.weather as Weather) ? (s.weather as Weather) : now.weather,
          camera: CAMERAS.includes(s.camera as CameraMode) ? (s.camera as CameraMode) : now.camera,
          country: COUNTRIES.includes(s.country as Country) ? (s.country as Country) : now.country,
          season: SEASONS.includes(s.season as Season) ? (s.season as Season) : now.season,
          settings: { ...now.settings, ...s.settings },
        }
      },
    },
  ),
)
