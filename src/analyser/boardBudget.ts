import type { BoardProfile } from '../boards/profiles'
import { isStandIn } from './effects'
import type { Flow } from './flow'
import { mostPathsAtOnce } from './pathCount'
import type { Problem } from './problems'

/**
 * Whether the Script fits on the board: what it needs, beside what the board
 * profile allows. Only the Nodes wired on from Start count, since only they
 * are exported.
 */
export interface BoardBudget {
  /**
   * The flash the Animation takes, in bytes. An estimate: the number of
   * exported Nodes times the profile's per-Node size, leaving out the `draw`
   * steps the export adds for shared numbers (ADR 5), because the real byte
   * layout belongs to the firmware repo (ADR 2).
   */
  flash: { estimatedBytes: number; limitBytes: number }
  /**
   * How many Nodes are exported, `draw` steps not counted: what the flash estimate is counted from. An Effect
   * counts as the Nodes it stands for, and not at all while it cannot be expanded.
   */
  nodes: number
  /**
   * The most Paths that can be running at once, worked out from the graph. Never fewer than can really
   * happen. Infinite when wires lead back round to a Node, which only a Script file could hold.
   */
  paths: { most: number; limit: number }
}

/** The board budget of a Script, counted from its flow. */
export function boardBudgetOf(flow: Flow, board: BoardProfile): BoardBudget {
  const nodes = flow.nodes.filter((node) => !isStandIn(node)).length
  return {
    nodes,
    flash: { estimatedBytes: nodes * board.flashBytesPerNode, limitBytes: board.animationFlashBytes },
    paths: { most: mostPathsAtOnce(flow), limit: board.maxPaths },
  }
}

/** Going over a limit of the board is an error: one for each limit the Script is over. */
export function budgetProblems(budget: BoardBudget, board: BoardProfile): Problem[] {
  const problems: Problem[] = []
  const { flash, paths } = budget
  if (flash.estimatedBytes > flash.limitBytes) {
    problems.push({
      severity: 'error',
      kind: 'overFlashBudget',
      message: `The Script is too large for the ${board.name}: its ${budget.nodes} Nodes take an estimated ${flash.estimatedBytes} bytes of flash, and the board has room for ${flash.limitBytes}. Remove Nodes to fit.`,
    })
  }
  if (paths.most > paths.limit) {
    problems.push({
      severity: 'error',
      kind: 'overPathBudget',
      message: Number.isFinite(paths.most)
        ? `The Script can have ${paths.most} Paths running at once, and the ${board.name} can run ${paths.limit}. Run fewer Paths side by side.`
        : `Wires lead back round to a Node that has already run, so there is no end to the Paths that can be running at once, and the ${board.name} can run ${paths.limit}. Remove the wire that leads back; use a Repeat to run Nodes again.`,
    })
  }
  return problems
}
