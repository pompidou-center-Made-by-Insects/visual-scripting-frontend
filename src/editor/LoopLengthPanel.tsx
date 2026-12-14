import type { LoopLength } from '../analyser/loopLength'

/**
 * The Loop Length, live from the Analyser: how long one pass of the Animation
 * takes, in seconds. Shortest and longest are exact; typical is an
 * approximation, and says so.
 */
export function LoopLengthPanel(props: { loopLength: LoopLength | null }) {
  const { loopLength } = props

  return (
    <aside className="loop-length">
      <h2>Loop Length</h2>
      {loopLength ? (
        <dl>
          <dt>Shortest</dt>
          <dd>{seconds(loopLength.shortest)}</dd>
          <dt>Longest</dt>
          <dd>{seconds(loopLength.longest)}</dd>
          <dt>Typical (approximate)</dt>
          <dd>≈ {seconds(loopLength.typical)}</dd>
        </dl>
      ) : (
        <p className="hint">Shown once the Script has one Start and every duration on the way from it is filled in.</p>
      )}
    </aside>
  )
}

/** Milliseconds as seconds, to the hundredth, without trailing zeros: "5.5 s". */
function seconds(milliseconds: number): string {
  return `${Number((milliseconds / 1000).toFixed(2))} s`
}
