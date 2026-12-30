import type { BoardProfile } from '../boards/profiles'
import type { Script } from '../script/types'
import type { Animation } from './animation'
import { boardBudgetOf, budgetProblems, type BoardBudget } from './boardBudget'
import { isStandIn, onEffects, replaceEffects } from './effects'
import { exportAnimation } from './exportAnimation'
import { flowOf, singleStart } from './flow'
import { loopLengthOf, type LoopLength } from './loopLength'
import { findProblems, startProblems, unexplainedRefusals, type Problem } from './problems'

/** Everything the editor knows about a Script. */
export interface Analysis {
  /** The Animation to export, or `null` while the Script cannot be exported: `problems` then holds at least one error. */
  animation: Animation | null
  /** What is wrong with the Script: errors first, then warnings. Any error blocks export. */
  problems: Problem[]
  /** How long one pass of the Animation takes, or `null` while that cannot be known. */
  loopLength: LoopLength | null
  /** Whether the Script fits on the board, or `null` while there is not exactly one Start to count from. */
  boardBudget: BoardBudget | null
}

/**
 * The Analyser: one pure function from a Script and a board profile to its
 * results. Every rule of the language lives behind this function.
 */
export function analyse(edited: Script, board: BoardProfile): Analysis {
  // Every rule runs on the Nodes the Effects stand for, and none ever sees an Effect (ADR 6).
  const script = replaceEffects(edited)
  const start = singleStart(script)
  if (!start) return { animation: null, problems: startProblems(script), loopLength: null, boardBudget: null }

  // Every rule about Paths reasons over the one flow.
  const flow = flowOf(script, start)
  const boardBudget = boardBudgetOf(flow, board)
  const found = onEffects(findProblems(script, flow), script)
  const exported = exportAnimation(script, flow)
  // Errors first, then warnings: going over the board budget is an error.
  const errors = [...found.filter((problem) => problem.severity === 'error'), ...budgetProblems(boardBudget, board)]
  // Whatever the export refused has an error, so a blocked export always says why.
  errors.push(...unexplainedRefusals(exported.refused, errors, script))
  const problems = [...errors, ...found.filter((problem) => problem.severity === 'warning')]
  return {
    animation: errors.length > 0 ? null : exported.animation,
    problems,
    // A pass that may never end has no length, nor has one with an Effect whose Nodes are not known.
    loopLength: flow.nodes.some(isStandIn) || problems.some((problem) => problem.kind === 'waitForAllMightNotComplete')
      ? null
      : loopLengthOf(script, flow),
    boardBudget,
  }
}
