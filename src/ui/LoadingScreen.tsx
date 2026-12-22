import { useGame } from '../store/useGameStore'

/** Title and progress. The progress bar is a centre line being painted down the road. */
export function LoadingScreen() {
  const { phase, progress, loadingLabel, error, set } = useGame()
  const start = () => {
    set({ phase: 'playing', notice: 'W A S D to drive. F for autodrive.' })
    setTimeout(() => useGame.getState().notice?.startsWith('W A') && set({ notice: null }), 7000)
  }
  return (
    <div className="title" data-phase={phase}>
      <div className="title-inner">
        <h1>Farworld</h1>
        {phase === 'error' ? (
          <div role="alert">
            <p className="title-sub">The game could not start. {error}</p>
            <button type="button" className="go" onClick={() => location.reload()}>Reload</button>
          </div>
        ) : phase === 'ready' ? (
          <>
            <p className="title-sub">A road that never ends, five cars and whatever weather you like.</p>
            <button type="button" className="go" autoFocus onClick={start}>Start driving</button>
          </>
        ) : (
          <>
            <p className="title-sub" aria-live="polite">{loadingLabel}</p>
            <div className="paint" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
              <div style={{ width: `${progress * 100}%` }} />
            </div>
          </>
        )}
        <a className="title-link" href="about/">About Farworld</a>
      </div>
    </div>
  )
}
