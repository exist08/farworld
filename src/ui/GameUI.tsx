import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { BIOME_ABOUT, BIOME_LABEL, COUNTRIES, COUNTRY_BIOMES, COUNTRY_LABEL, HAS_SEASONS, SEASONS, SEASON_LABEL, type Country, type Season } from '../config/biomes'
import { CARS, CAR_IDS } from '../config/cars'
import { WEATHERS, WEATHER_LABEL } from '../config/weather'
import { engine } from '../game/GameScene'
import { input } from '../game/InputManager'
import { telemetry } from '../game/telemetry'
import { CAMERA_LABEL, useGame, type Panel } from '../store/useGameStore'
import { ArrowIcon, CameraIcon, CarIcon, GearIcon, MapIcon, PauseIcon, ResetIcon, SoundIcon, WeatherIcon, WheelIcon } from './icons'
import { LoadingScreen } from './LoadingScreen'
import { SettingsPanel } from './SettingsPanel'

const km = (m: number) => (m < 950 ? `${Math.round(m / 50) * 50} m` : `${(m / 1000).toFixed(1)} km`)

/** Moves every frame, so it writes to the page directly instead of going through React. */
function Readouts() {
  const speed = useRef<HTMLSpanElement>(null)
  const revs = useRef<HTMLDivElement>(null)
  const gear = useRef<HTMLSpanElement>(null)
  const trip = useRef<HTMLSpanElement>(null)
  const here = useRef<HTMLSpanElement>(null)
  const next = useRef<HTMLSpanElement>(null)
  const dist = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let id = 0
    const put = (r: { current: HTMLElement | null }, s: string) => {
      if (r.current && r.current.textContent !== s) r.current.textContent = s
    }
    const tick = () => {
      const t = telemetry
      put(speed, String(Math.round(t.kmh)))
      put(gear, t.reverse ? 'R' : CARS[useGame.getState().car].voice.kind === 'electric' ? 'D' : String(t.gear))
      put(trip, `${(t.metres / 1000).toFixed(1)} km`)
      put(here, BIOME_LABEL[t.biome])
      put(next, BIOME_LABEL[t.next])
      put(dist, km(t.nextMetres))
      if (revs.current) {
        revs.current.style.transform = `scaleX(${Math.min(1, t.rpm).toFixed(3)})`
        revs.current.dataset.hot = String(t.rpm > 0.86)
      }
      id = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(id)
  }, [])
  return (
    <>
      <div className="sign" aria-live="off">
        <span ref={here} className="sign-here" />
        <span className="sign-next">
          <span ref={next} />
          <span ref={dist} className="sign-km" />
        </span>
      </div>
      <div className="dash">
        <div className="speed">
          <span ref={speed} className="speed-num">0</span>
          <span className="speed-side">
            <span ref={gear} className="gear">1</span>
            <span>km/h</span>
          </span>
        </div>
        <div className="revs"><div ref={revs} /></div>
        <div className="trip"><span ref={trip} /> driven</div>
      </div>
    </>
  )
}

function Dock() {
  const { car, weather, camera, autodrive, panel, set, cycleCamera } = useGame()
  const toggle = (p: Panel) => () => set({ panel: panel === p ? null : p })
  return (
    <nav className="dock" aria-label="Driving options">
      <button type="button" aria-expanded={panel === 'cars'} onClick={toggle('cars')} title="Change car (V)">
        <CarIcon /><span className="dock-label">Car</span><span className="dock-value">{CARS[car].name}</span>
      </button>
      <button type="button" aria-expanded={panel === 'weather'} onClick={toggle('weather')} title="Change weather (B)">
        {WeatherIcon[weather]}<span className="dock-label">Weather</span><span className="dock-value">{WEATHER_LABEL[weather]}</span>
      </button>
      <button type="button" onClick={cycleCamera} title="Change camera (C)">
        <CameraIcon /><span className="dock-label">Camera</span><span className="dock-value">{CAMERA_LABEL[camera]}</span>
      </button>
      <button type="button" aria-expanded={panel === 'places'} onClick={toggle('places')} title="Go somewhere else">
        <MapIcon /><span className="dock-label">Scenery</span><span className="dock-value">Go to</span>
      </button>
      <button type="button" aria-pressed={autodrive} onClick={() => set({ autodrive: !autodrive })} title="Let the car drive itself (F)">
        <WheelIcon /><span className="dock-label">Autodrive</span><span className="dock-value">{autodrive ? 'On' : 'Off'}</span>
      </button>
    </nav>
  )
}

function VehiclePanel() {
  const { car, previews, set } = useGame()
  return (
    <section className="tray tray-cars" aria-label="Choose a car">
      {CAR_IDS.map((id, i) => {
        const on = id === car
        return (
          <article key={id} className="car-card" data-on={on}>
            <div className="car-shot">{previews[id] && <img src={previews[id]} alt="" draggable={false} />}</div>
            <h3>{CARS[id].name}</h3>
            <p>{CARS[id].blurb}</p>
            <button type="button" aria-pressed={on} aria-label={on ? `${CARS[id].name}, selected` : `Select ${CARS[id].name}`} onClick={() => set({ car: id })}>
              {on ? 'Driving' : 'Select'}
              <kbd>{i + 1}</kbd>
            </button>
          </article>
        )
      })}
    </section>
  )
}

function WeatherPanel() {
  const { weather, set } = useGame()
  return (
    <section className="tray tray-weather" aria-label="Choose the weather">
      {WEATHERS.map((w) => (
        <button key={w} type="button" aria-pressed={w === weather} onClick={() => set({ weather: w })}>
          {WeatherIcon[w]}
          <span>{WEATHER_LABEL[w]}</span>
        </button>
      ))}
    </section>
  )
}

const PREVIEW = `${import.meta.env.BASE_URL}assets/previews/`

function PlacesPanel() {
  const { country, season } = useGame()
  const [tab, setTab] = useState<Country>(country)
  const [pick, setPick] = useState<Season>(season)
  const here = tab === country ? telemetry.biome : null
  const seasons = HAS_SEASONS[tab]
  const chooseSeason = (s: Season) => {
    setPick(s)
    // in the country you are in, the season changes around you; elsewhere it waits for you to pick a place
    if (tab === country && s !== season) void engine?.go(country, s)
  }
  return (
    <section className={`tray tray-places tray-places-${COUNTRY_BIOMES[tab].length}`} aria-label="Go to">
      <div className="places-head">
        <div className="country-tabs" role="tablist" aria-label="Country">
          {COUNTRIES.map((c) => (
            <button key={c} type="button" role="tab" aria-selected={tab === c} onClick={() => setTab(c)}>
              {COUNTRY_LABEL[c]}
            </button>
          ))}
        </div>
        {seasons && (
          <div className="seasons" role="group" aria-label="Season">
            {SEASONS.map((s) => (
              <button key={s} type="button" aria-pressed={(tab === country ? season : pick) === s} onClick={() => chooseSeason(s)}>
                {SEASON_LABEL[s]}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="places-grid">
        {COUNTRY_BIOMES[tab].map((b) => (
          <button
            key={b}
            type="button"
            className="place"
            data-on={here === b}
            onClick={() => void engine?.go(tab, tab === country ? season : pick, b)}
          >
            <span className={`place-shot place-${b}`}>
              {tab !== 'farworld' && <img src={`${PREVIEW}${b}.webp`} alt="" loading="lazy" decoding="async" />}
            </span>
            <span className="place-name">{BIOME_LABEL[b]}</span>
            {BIOME_ABOUT[b] && <span className="place-about">{BIOME_ABOUT[b]}</span>}
            {here === b && <span className="place-here">You are here</span>}
          </button>
        ))}
      </div>
    </section>
  )
}

/** Pedals and steering for phones and tablets. */
function TouchControls() {
  const hold = (k: 'up' | 'down' | 'left' | 'right') => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      input.touch[k] = true
    },
    onPointerUp: () => (input.touch[k] = false),
    onPointerCancel: () => (input.touch[k] = false),
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
  })
  return (
    <div className="touch">
      <div>
        <button type="button" aria-label="Steer left" {...hold('left')}><ArrowIcon turn={-90} /></button>
        <button type="button" aria-label="Steer right" {...hold('right')}><ArrowIcon turn={90} /></button>
      </div>
      <div>
        <button type="button" aria-label="Brake or reverse" {...hold('down')}><ArrowIcon turn={180} /></button>
        <button type="button" aria-label="Accelerate" {...hold('up')}><ArrowIcon turn={0} /></button>
      </div>
    </div>
  )
}

function Hud() {
  const { panel, paused, settings, notice, set, setSettings } = useGame()
  // give the space bar back to the handbrake after a mouse click on a button
  const release = (e: MouseEvent<HTMLDivElement>) => {
    if (e.detail > 0) (document.activeElement as HTMLElement | null)?.blur?.()
  }
  return (
    <div className="hud" data-hidden={!settings.hud} data-paused={paused} onClick={release}>
      <Readouts />
      <div className="corner">
        <button type="button" aria-label="Back onto the road" title="Back onto the road (R)" onClick={() => engine?.reset()}><ResetIcon /></button>
        <button type="button" aria-label={settings.muted ? 'Turn sound on' : 'Mute'} title="Sound (M)" aria-pressed={settings.muted} onClick={() => setSettings({ muted: !settings.muted })}><SoundIcon off={settings.muted} /></button>
        <button type="button" aria-label="Settings" title="Settings" onClick={() => set({ paused: true, panel: null, sheet: 'settings' })}><GearIcon /></button>
        <button type="button" aria-label="Pause" title="Pause (Esc)" onClick={() => set({ paused: true, panel: null, sheet: 'controls' })}><PauseIcon /></button>
      </div>
      <div className="deck">
        {panel === 'cars' && <VehiclePanel />}
        {panel === 'weather' && <WeatherPanel />}
        {panel === 'places' && <PlacesPanel />}
        <Dock />
      </div>
      <TouchControls />
      <p className="notice" role="status" data-show={!!notice}>{notice}</p>
    </div>
  )
}

export function GameUI() {
  const { phase, paused, travelling, settings } = useGame()
  return (
    <>
      {phase === 'playing' && <Hud />}
      {phase === 'playing' && !settings.hud && !paused && <p className="hud-hint">Press H to show the controls</p>}
      {phase === 'playing' && paused && <SettingsPanel />}
      <div className="curtain" data-on={!!travelling} aria-hidden={!travelling}>
        <p>{travelling ?? ''}</p>
      </div>
      {phase !== 'playing' && <LoadingScreen />}
    </>
  )
}
