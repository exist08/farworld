import { useEffect, useRef, type ReactNode } from 'react'
import { CARS, CAR_IDS } from '../config/cars'
import { QUALITIES, SHADOWS } from '../config/quality'
import { DEFAULTS, useGame, type Settings, type Sheet } from '../store/useGameStore'

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void }) {
  return (
    <fieldset className="row">
      <legend>{label}</legend>
      <div className="choice">
        {options.map((o) => (
          <button key={o} type="button" aria-pressed={o === value} onClick={() => onChange(o)}>{cap(o)}</button>
        ))}
      </div>
    </fieldset>
  )
}

type NumberSetting = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings]
type FlagSetting = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings]

function Slider({ k, label, min, max, step, show }: { k: NumberSetting; label: string; min: number; max: number; step: number; show: (v: number) => string }) {
  const v = useGame((s) => s.settings[k])
  const set = useGame((s) => s.setSettings)
  return (
    <label className="row">
      <span>{label}</span>
      <output>{show(v)}</output>
      <input type="range" min={min} max={max} step={step} value={v} style={{ '--f': `${((v - min) / (max - min)) * 100}%` } as React.CSSProperties} onChange={(e) => set({ [k]: Number(e.target.value) })} />
    </label>
  )
}

function Toggle({ k, label, note, flip }: { k: FlagSetting; label: string; note?: string; flip?: boolean }) {
  const raw = useGame((s) => s.settings[k])
  const set = useGame((s) => s.setSettings)
  const v = flip ? !raw : raw
  return (
    <label className="row row-toggle">
      <span>{label}{note && <small>{note}</small>}</span>
      <input type="checkbox" role="switch" checked={v} onChange={(e) => set({ [k]: flip ? !e.target.checked : e.target.checked })} />
    </label>
  )
}

const pct = (v: number) => `${Math.round(v * 100)}%`

const KEYS: [string[], string][] = [
  [['W', '↑'], 'Accelerate'],
  [['S', '↓'], 'Brake, then reverse'],
  [['A', 'D', '←', '→'], 'Steer'],
  [['Space'], 'Handbrake'],
  [['C'], 'Change camera'],
  [['1', '–', '5'], 'Switch car'],
  [['V'], 'Car menu'],
  [['B'], 'Weather menu'],
  [['F'], 'Autodrive. W raises its speed, braking or steering takes over'],
  [['R'], 'Back onto the road'],
  [['M'], 'Mute'],
  [['H'], 'Hide the display'],
  [['Esc'], 'Pause and settings'],
]

function SettingsPage() {
  const { settings: s, setSettings } = useGame()
  return (
    <>
      <Section title="Picture">
        <Choice label="Graphics quality" value={s.quality} options={QUALITIES} onChange={(quality) => setSettings({ quality })} />
        <Choice label="Shadows" value={s.shadows} options={SHADOWS} onChange={(shadows) => setSettings({ shadows })} />
        <Slider k="renderDistance" label="Render distance" min={1200} max={7000} step={100} show={(v) => `${(v / 1000).toFixed(1)} km`} />
        <Toggle k="adaptive" label="Adapt resolution" note="Lowers sharpness when the frame rate drops" />
      </Section>
      <Section title="Driving">
        <Toggle k="assist" label="Lane assist" note="Follows the bend when you let go of the wheel" />
        <Slider k="cameraFollow" label="Camera sensitivity" min={0.4} max={2} step={0.1} show={pct} />
        <Slider k="mouse" label="Mouse sensitivity" min={0.2} max={2.5} step={0.1} show={pct} />
      </Section>
      <Section title="Sound">
        <Toggle k="muted" label="Sound" flip />
        <Slider k="master" label="Overall volume" min={0} max={1} step={0.05} show={pct} />
        <Slider k="engine" label="Engine" min={0} max={1} step={0.05} show={pct} />
        <Slider k="ambience" label="Road and weather" min={0} max={1} step={0.05} show={pct} />
      </Section>
      <Section title="Display">
        <Toggle k="hud" label="Show speed and controls" note="H brings them back while driving" />
      </Section>
      <button type="button" className="quiet" onClick={() => setSettings(DEFAULTS)}>Restore default settings</button>
    </>
  )
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="sheet-section">
    <h3>{title}</h3>
    {children}
  </section>
)

function ControlsPage() {
  return (
    <dl className="keys">
      {KEYS.map(([k, what]) => (
        <div key={what}>
          <dt>{k.map((x) => <kbd key={x}>{x}</kbd>)}</dt>
          <dd>{what}</dd>
        </div>
      ))}
      <div><dt>Drag</dt><dd>Look around</dd></div>
    </dl>
  )
}

function CreditsPage() {
  return (
    <div className="credits">
      <p>The cars are the work of these artists, used under Creative Commons Attribution. They were resized, compressed and had their wheels separated for the game.</p>
      <ul>
        {CAR_IDS.map((id) => {
          const c = CARS[id].credit
          return (
            <li key={id}>
              <a href={c.url} target="_blank" rel="noreferrer">{c.title}</a> by {c.author}, <a href={c.licenceUrl} target="_blank" rel="noreferrer">{c.licence}</a>
            </li>
          )
        })}
      </ul>
      <p>The landscape, textures and sounds were made for this game.</p>
      <p><a href="about/" target="_blank" rel="noopener">About Farworld</a> has the full credits, the controls and answers to common questions.</p>
    </div>
  )
}

const PAGES: [Sheet, string][] = [['settings', 'Settings'], ['controls', 'Controls'], ['credits', 'Credits']]

/** The pause sheet. It sits to one side so changes to the picture show straight away in the world behind it. */
export function SettingsPanel() {
  const { sheet, set } = useGame()
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => ref.current?.focus({ preventScroll: true }), [])
  return (
    <aside className="sheet" role="dialog" aria-label="Paused">
      <header>
        <h2>Paused</h2>
        <button ref={ref} type="button" className="go" onClick={() => set({ paused: false })}>Keep driving</button>
      </header>
      <div className="tabs" role="tablist">
        {PAGES.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={k === sheet} onClick={() => set({ sheet: k })}>{label}</button>
        ))}
      </div>
      <div className="sheet-body" role="tabpanel">
        {sheet === 'settings' ? <SettingsPage /> : sheet === 'controls' ? <ControlsPage /> : <CreditsPage />}
      </div>
    </aside>
  )
}
