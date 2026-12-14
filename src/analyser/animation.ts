/**
 * The Animation JSON: the file the firmware repo converts and the Mobile plays.
 *
 * `docs/animation-format.md` is the reference for this format. Any change to
 * these types must update that document in the same PR.
 */

export type AnimationTarget = { cocoon: number } | { branch: number } | { mobile: true }

export type AnimationNode =
  | { type: 'start'; next: number[] }
  | { type: 'setWhite'; target: AnimationTarget; value: number; next: number[] }
  | { type: 'wait'; duration: number; next: number[] }

export interface Animation {
  version: 1
  mobile: {
    cocoons: number
    branches: number[][]
  }
  start: number
  nodes: AnimationNode[]
}
