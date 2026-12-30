/**
 * The Animation JSON: the file the firmware repo converts and the Mobile plays.
 *
 * `docs/animation-format.md` is the reference for this format. Any change to
 * these types must update that document in the same PR.
 */

export type AnimationTarget = { cocoon: number } | { branch: number } | { mobile: true }

/**
 * A random number that varies per use: drawn by the Mobile between `min` and
 * `max`, both included, every time the Node holding it runs, and as the `value`
 * of a Set or the `amount` of a Change once for each Cocoon of the Target. A level or a count is a whole number; a
 * duration is in steps of 0.05 seconds, and so are its ends.
 */
export interface AnimationRange {
  min: number
  max: number
}

/** A shared number: whatever an `AnimationDraw` last put in the slot with this number. */
export interface AnimationShared {
  shared: number
}

/** A number the artist typed, or what a Random Number wired in gives: a range, or a slot to read. */
export type AnimationNumber = number | AnimationRange | AnimationShared

export type AnimationEasing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut'

/**
 * A change of one property of the Target to `value` over `duration` seconds.
 * Every Set has the same fields, so that the firmware has one record shape: a
 * `duration` of 0 is an instant change, and `easing` is then ignored.
 */
export interface AnimationSet<Type extends string, Value> {
  type: Type
  target: AnimationTarget
  value: Value
  duration: AnimationNumber
  easing: AnimationEasing
  next: number[]
}

/**
 * A move of one property of the Target up or down by `amount` over `duration`
 * seconds, from the level each Cocoon has when it begins, held to 0–255 (ADR 7).
 * But for that it is an `AnimationSet`.
 */
export interface AnimationChange {
  type: 'changeMotor' | 'changeBrightness'
  target: AnimationTarget
  direction: 'up' | 'down'
  /** Never negative: `direction` says which way. */
  amount: AnimationNumber
  duration: AnimationNumber
  easing: AnimationEasing
  next: number[]
}

/** One option of a Random Choice. */
export interface AnimationOption {
  /** The option's share of the chance: it is taken `weight` times out of the sum of all the options' weights. */
  weight: number
  /** The Nodes to begin when this option is the one taken: several are parallel Paths, none ends the Path. */
  next: number[]
}

/**
 * A Repeat: begins the Nodes in `body`, and again each time every Path started
 * from them has ended, `count` times in all or until `seconds` have gone by;
 * then begins the Nodes in `done`. It holds exactly one of the two, settled
 * each time the Repeat begins.
 */
export type AnimationRepeat = {
  type: 'repeat'
  body: number[]
  done: number[]
} & (
  | {
      /** How many passes: a whole number, or a random one. */
      count: AnimationNumber
      seconds?: never
    }
  | {
      /** How long to go on beginning passes: a duration. A pass under way is finished, and there is always one. */
      seconds: AnimationNumber
      count?: never
    }
)

/**
 * A Wait for All: every Path that begins it ends there, and once `arrivals`
 * of them have, it begins the Nodes in `next`.
 */
export interface AnimationWaitForAll {
  type: 'waitForAll'
  /** How many Paths to wait for: one for each reference to this Node in the file. */
  arrivals: number
  next: number[]
}

/**
 * A step the editor adds where a shared number has to change: draws a number
 * from `min` to `max`, both included, in steps of `step`, and keeps it in `slot`.
 */
export interface AnimationDraw {
  type: 'draw'
  slot: number
  min: number
  max: number
  step: 1 | 0.05
  next: number[]
}

export type AnimationNode =
  | { type: 'start'; next: number[] }
  | { type: 'wait'; duration: AnimationNumber; next: number[] }
  | { type: 'randomChoice'; options: AnimationOption[] }
  | AnimationRepeat
  | AnimationWaitForAll
  | AnimationDraw
  | AnimationSet<'setMotor' | 'setBrightness', AnimationNumber>
  | AnimationChange

export interface Animation {
  version: 1
  mobile: {
    cocoons: number
    branches: number[][]
  }
  start: number
  nodes: AnimationNode[]
}
