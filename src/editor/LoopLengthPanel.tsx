import type { LoopLength } from '../analyser/loopLength'

/**
 * The Loop Length, live from the Analyser: how long one pass of the Animation
 * takes, in seconds. Shortest and longest are exact, except that
 * with a Repeat that runs for some seconds the longest is a bound that may not
 * quite be reached; typical is an approximation, and says so.
 */
export function LoopLengthPanel(props: { loopLength: LoopLength | null }) {
  const { loopLength } = props

  return (
    <aside className="loop-length">
      <h2>Loop Length</h2>
      {loopLength ? (
        <dl>
          <dt>Shortest</dt>
          <dd>{formatSeconds(loopLength.shortest)}</dd>
          <dt>Longest</dt>
          <dd>{formatSeconds(loopLength.longest)}</dd>
          <dt>Typical (approximate)</dt>
          <dd>≈ {formatSeconds(loopLength.typical)}</dd>
        </dl>
      ) : (
        <p className="hint">Not known yet. It is shown once the errors in the problems list are fixed.</p>
      )}
    </aside>
  )
}

/** Seconds to the hundredth, without trailing zeros: "5.5 s". */
function formatSeconds(seconds: number): string {
  return `${Number(seconds.toFixed(2))} s`
}
