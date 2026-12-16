import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useState } from 'react'
import * as THREE from 'three'
import { useGame } from '../store/useGameStore'
import { GameEngine } from './GameEngine'
import { input } from './InputManager'

/** Set while the game is running, for UI actions that are verbs rather than settings (travel, reset). */
export let engine: GameEngine | null = null

/** Development helper: open /?test to step frames by hand from the console through window.game */
const MANUAL = import.meta.env.DEV && new URLSearchParams(location.search).has('test')

function Engine() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const setDpr = useThree((s) => s.setDpr)
  const [e, setE] = useState<GameEngine | null>(null)

  useEffect(() => {
    const g = new GameEngine(gl, scene, camera)
    g.setDpr = setDpr
    input.attach(gl.domElement)
    engine = g
    if (import.meta.env.DEV) Object.assign(window, { game: g, store: useGame })
    g.init()
      .then(() => setE(g))
      .catch((err: unknown) => {
        console.error('[engine] could not start:', err)
        useGame.setState({ phase: 'error', error: err instanceof Error ? err.message : String(err) })
      })
    const lost = (ev: Event) => {
      ev.preventDefault()
      useGame.setState({ phase: 'error', error: 'The graphics driver reset. Reload the page to carry on.' })
    }
    gl.domElement.addEventListener('webglcontextlost', lost)
    return () => {
      gl.domElement.removeEventListener('webglcontextlost', lost)
      input.dispose()
      g.dispose()
      engine = null
    }
  }, [gl, scene, camera, setDpr])

  // a priority above 0 hands drawing over to the engine
  useFrame((_, dt) => {
    if (!MANUAL) e?.frame(dt)
  }, 1)
  return null
}

export function GameScene() {
  return (
    <Canvas
      className="stage"
      frameloop={MANUAL ? 'never' : 'always'}
      camera={{ fov: 56, near: 0.25, far: 9000 }}
      gl={{ antialias: true, powerPreference: 'high-performance', stencil: false, alpha: false }}
      onCreated={({ gl }) => gl.setClearColor(0x9fb7c9)}
    >
      <Engine />
    </Canvas>
  )
}
