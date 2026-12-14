/**
 * The Animation JSON: the file the firmware repo converts and the Mobile plays.
 *
 * `docs/animation-format.md` is the reference for this format. Any change to
 * these types must update that document in the same PR.
 */

export type AnimationTarget = { cocoon: number } | { branch: number } | { mobile: true }

/** A Color: its red, green and blue, each 0–255. */
export type AnimationColor = [red: number, green: number, blue: number]

export type AnimationEasing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut'

/** An instant change of one property of the Target. */
export interface AnimationSet<Type extends string, Value> {
  type: Type
  target: AnimationTarget
  value: Value
  next: number[]
}

/** A gradual change of one property of the Target, over `duration` milliseconds. */
export interface AnimationRamp<Type extends string, Value> {
  type: Type
  target: AnimationTarget
  value: Value
  duration: number
  easing: AnimationEasing
  next: number[]
}

export type AnimationNode =
  | { type: 'start'; next: number[] }
  | { type: 'wait'; duration: number; next: number[] }
  | AnimationSet<'setMotor' | 'setWhite' | 'setBrightness', number>
  | AnimationRamp<'rampMotor' | 'rampWhite' | 'rampBrightness', number>
  | AnimationSet<'setColor', AnimationColor>
  | AnimationRamp<'rampColor', AnimationColor>

export interface Animation {
  version: 1
  mobile: {
    cocoons: number
    branches: number[][]
  }
  start: number
  nodes: AnimationNode[]
}
