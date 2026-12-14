import type { BoardProfile } from '../boards/profiles'
import type { Script } from '../script/types'
import type { Animation } from './animation'
import { exportAnimation } from './exportAnimation'

/** Everything the editor knows about a Script. Later results (problems, Loop Length, board budget) join here. */
export interface Analysis {
  /** The Animation to export, or `null` while the Script cannot be exported. */
  animation: Animation | null
}

/**
 * The Analyser: one pure function from a Script and a board profile to its
 * results. Every rule of the language lives behind this function, and it is
 * the only thing the tests call.
 */
export function analyse(script: Script, _board: BoardProfile): Analysis {
  return { animation: exportAnimation(script) }
}
