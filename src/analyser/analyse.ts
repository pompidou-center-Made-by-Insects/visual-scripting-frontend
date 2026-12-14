import type { BoardProfile } from '../boards/profiles'
import type { Script } from '../script/types'
import type { Animation } from './animation'
import { boardBudgetOf, budgetProblems, type BoardBudget } from './boardBudget'
import { exportAnimation } from './exportAnimation'
import { loopLengthOf, type LoopLength } from './loopLength'
import { findProblems, type Problem } from './problems'

/** Everything the editor knows about a Script. */
export interface Analysis {
  /** The Animation to export, or `null` while the Script cannot be exported. */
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
 * results. Every rule of the language lives behind this function, and it is
 * the only thing the tests call.
 */
export function analyse(script: Script, board: BoardProfile): Analysis {
  const boardBudget = boardBudgetOf(script, board)
  const found = findProblems(script)
  // Errors first, then warnings: going over the board budget is an error.
  const problems = [
    ...found.filter((problem) => problem.severity === 'error'),
    ...budgetProblems(boardBudget, board),
    ...found.filter((problem) => problem.severity === 'warning'),
  ]
  const blocked = problems.some((problem) => problem.severity === 'error')
  return {
    animation: blocked ? null : exportAnimation(script),
    problems,
    // A pass that may never end has no length.
    loopLength: problems.some((problem) => problem.kind === 'waitForAllMightNotComplete') ? null : loopLengthOf(script),
    boardBudget,
  }
}
