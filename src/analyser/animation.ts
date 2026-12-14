/**
 * The Animation JSON: the file the firmware repo converts and the Mobile plays.
 *
 * `docs/animation-format.md` is the reference for this format. Any change to
 * these types must update that document in the same PR.
 */

export type AnimationTarget = { cocoon: number } | { branch: number } | { mobile: true }

/** A Color: its red, green and blue, each 0–255. */
export type AnimationColor = [red: number, green: number, blue: number]

/**
 * A random number: drawn by the Mobile between `min` and `max`, both included,
 * every time the Node holding it runs.
 */
export interface AnimationRange {
  min: number
  max: number
}

/** A number the artist typed, or a range a Random Number was wired in for. */
export type AnimationNumber = number | AnimationRange

/** A Color the artist picked, or the palette of a Random Color wired in: the Mobile picks one each time the Node runs. */
export type AnimationColorValue = AnimationColor | AnimationColor[]

export type AnimationEasing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut'

/** An instant change of one property of the Target. */
export interface AnimationSet<Type extends string, Value> {
  type: Type
  target: AnimationTarget
  value: Value
  /** Present exactly when `value` is random: whether each Cocoon of the Target draws its own. */
  perCocoon?: boolean
  next: number[]
}

/** A gradual change of one property of the Target, over `duration` milliseconds. */
export interface AnimationRamp<Type extends string, Value> {
  type: Type
  target: AnimationTarget
  value: Value
  /** Present exactly when `value` is random: whether each Cocoon of the Target draws its own. */
  perCocoon?: boolean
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
 * from them has ended, `count` times in all; then begins the Nodes in `done`.
 */
export interface AnimationRepeat {
  type: 'repeat'
  /** How many passes: a whole number, or a range the Mobile draws from each time the Repeat begins. */
  count: AnimationNumber
  body: number[]
  done: number[]
}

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

export type AnimationNode =
  | { type: 'start'; next: number[] }
  | { type: 'wait'; duration: AnimationNumber; next: number[] }
  | { type: 'randomChoice'; options: AnimationOption[] }
  | AnimationRepeat
  | AnimationWaitForAll
  | AnimationSet<'setMotor' | 'setWhite' | 'setBrightness', AnimationNumber>
  | AnimationRamp<'rampMotor' | 'rampWhite' | 'rampBrightness', AnimationNumber>
  | AnimationSet<'setColor', AnimationColorValue>
  | AnimationRamp<'rampColor', AnimationColorValue>

export interface Animation {
  version: 1
  mobile: {
    cocoons: number
    branches: number[][]
  }
  start: number
  nodes: AnimationNode[]
}
