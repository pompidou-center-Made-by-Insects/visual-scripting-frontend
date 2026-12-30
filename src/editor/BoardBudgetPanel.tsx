import type { BoardBudget } from '../analyser/boardBudget'
import type { BoardProfile } from '../boards/profiles'

/**
 * The board budget, live from the Analyser: what the Script needs beside what
 * the board allows. Flash use is an estimate, and says so.
 */
export function BoardBudgetPanel(props: { board: BoardProfile; boardBudget: BoardBudget | null }) {
  const { board, boardBudget } = props

  return (
    <aside className="board-budget">
      <h2>Board budget</h2>
      {boardBudget ? (
        <>
          <dl>
            <dt>Flash use (estimate)</dt>
            <dd className={boardBudget.flash.estimatedBytes > boardBudget.flash.limitBytes ? 'over' : undefined}>
              ≈ {bytes(boardBudget.flash.estimatedBytes)} of {bytes(boardBudget.flash.limitBytes)}
            </dd>
            <dt>Most Paths at once</dt>
            <dd className={boardBudget.paths.most > boardBudget.paths.limit ? 'over' : undefined}>
              {Number.isFinite(boardBudget.paths.most) ? boardBudget.paths.most : 'no end'} of {boardBudget.paths.limit}
            </dd>
          </dl>
          <p className="hint">
            Against the limits of the {board.name}. Flash use is estimated from the {boardBudget.nodes}{' '}
            {boardBudget.nodes === 1 ? 'Node' : 'Nodes'} wired on from Start, those
            that Effects stand for included.
          </p>
        </>
      ) : (
        <p className="hint">Shown once the Script has one Start.</p>
      )}
    </aside>
  )
}

/** Bytes as the artist reads them: "640 bytes", "8 KB", "1.5 KB". */
function bytes(count: number): string {
  return count < 1024 ? `${count} bytes` : `${Number((count / 1024).toFixed(1))} KB`
}
