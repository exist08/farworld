const KEYS: Record<string, 'up' | 'down' | 'left' | 'right' | 'hand'> = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'hand',
}

export type Command = 'camera' | 'pause' | 'reset' | 'autodrive' | 'mute' | 'cars' | 'weather' | 'hud' | 'car1' | 'car2' | 'car3' | 'car4' | 'car5'
const COMMANDS: Record<string, Command> = {
  KeyC: 'camera', Escape: 'pause', KeyR: 'reset', KeyF: 'autodrive', KeyM: 'mute', KeyV: 'cars', KeyB: 'weather', KeyH: 'hud',
  Digit1: 'car1', Digit2: 'car2', Digit3: 'car3', Digit4: 'car4', Digit5: 'car5',
}

/** Keyboard, on-screen pedals and mouse drag, reduced to a few numbers. */
export class InputManager {
  readonly held = { up: false, down: false, left: false, right: false, hand: false }
  /** filled in by the on-screen controls */
  readonly touch = { up: false, down: false, left: false, right: false, hand: false }
  drag = { x: 0, y: 0 }
  dragging = false
  /** false on menus and while paused: the car coasts */
  playing = false
  onCommand: ((c: Command) => void) | null = null
  private off: (() => void)[] = []

  attach(surface: HTMLElement) {
    const on = <K extends keyof WindowEventMap>(t: Window | HTMLElement, k: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(k, f as EventListener, o)
      this.off.push(() => t.removeEventListener(k, f as EventListener, o))
    }
    on(window, 'keydown', (e) => {
      const el = e.target as HTMLElement | null
      const typing = el?.matches?.('input[type=range], select, input[type=text]')
      const k = KEYS[e.code]
      if (k && !typing) {
        // space on a focused button should still press the button
        if (k === 'hand' && el?.matches?.('button')) return
        this.held[k] = true
        e.preventDefault()
      }
      const c = COMMANDS[e.code]
      if (c && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && (!typing || c === 'pause')) this.onCommand?.(c)
    })
    on(window, 'keyup', (e) => {
      const k = KEYS[e.code]
      if (k) this.held[k] = false
    })
    on(window, 'blur', () => this.release())
    on(surface, 'pointerdown', (e) => {
      if (e.button > 0 || e.pointerType === 'touch') return
      this.dragging = true
      surface.setPointerCapture(e.pointerId)
    })
    on(surface, 'pointermove', (e) => {
      if (!this.dragging) return
      this.drag.x += e.movementX
      this.drag.y += e.movementY
    })
    const end = () => (this.dragging = false)
    on(surface, 'pointerup', end)
    on(surface, 'pointercancel', end)
  }

  release() {
    for (const k of Object.keys(this.held) as (keyof typeof this.held)[]) this.held[k] = this.touch[k] = false
    this.dragging = false
  }

  get throttle() {
    return this.held.up || this.touch.up ? 1 : 0
  }
  get brake() {
    return this.held.down || this.touch.down ? 1 : 0
  }
  get steer() {
    return (this.held.right || this.touch.right ? 1 : 0) - (this.held.left || this.touch.left ? 1 : 0)
  }
  get handbrake() {
    return this.held.hand || this.touch.hand
  }

  dispose() {
    this.off.forEach((f) => f())
    this.off = []
  }
}
export const input = new InputManager()
