import { BODY, DONE, NEXT } from '../script/catalog'
import type { NodeOf, NodeType, NumberRange, SetFields, Target } from '../script/types'
import type { AnimationNode, AnimationNumber, AnimationOption, AnimationTarget } from './animation'
import { isEasing, weights } from './limits'

/** What an encoder can ask of the export while turning one Node into its Animation form. */
export interface EncodeContext {
  /** Indexes of the Nodes wired to the given output port, in wire order. */
  next(output: string): number[]
  /** A Target in Animation numbering, or `null` if it is not in the Mobile Setup. */
  target(target: Target): AnimationTarget | null
  /** How many wires bring a Path to this Node: the number of times its index is referred to in the Animation. */
  arrivals(): number
  /**
   * The named number field of this Node, as it ends up: the typed number, or the range of the Random
   * Number wired into the field. `null` while that is not something the field accepts. A duration is
   * in seconds, as the artist types it.
   */
  number(field: string): number | NumberRange | null
  /** Whether a Value Node is wired into the named field of this Node, so that its value is random. */
  wired(field: string): boolean
}

/**
 * Turns one Node into its Animation form.
 * Returns `null` while the Node cannot be exported (an empty or invalid field).
 */
export type Encoder<T extends NodeType> = (node: NodeOf<T>, ctx: EncodeContext) => AnimationNode | null

/** A Value Node is never encoded: it is inlined into the Nodes it is wired into, and is not reachable from Start. */
const inlined = () => null

/** One encoder per Node type. The compiler insists on an entry for each. */
export const encoders: { [T in NodeType]: Encoder<T> } = {
  start: (_node, ctx) => ({ type: 'start', next: ctx.next(NEXT) }),

  wait: (_node, ctx) => {
    const duration = exportedSeconds(ctx.number('duration'))
    if (duration === null) return null
    return { type: 'wait', duration, next: ctx.next(NEXT) }
  },

  randomChoice: (node, ctx) => {
    const options: AnimationOption[] = []
    for (const option of node.fields.options) {
      if (!weights.fits(option.weight)) return null
      // An option has its own `next`, in the place of the Node's: the Nodes wired to its output.
      options.push({ weight: option.weight, next: ctx.next(option.id) })
    }
    return { type: 'randomChoice', options }
  },

  repeat: (_node, ctx) => {
    const count = ctx.number('count')
    if (count === null) return null
    return { type: 'repeat', count, body: ctx.next(BODY), done: ctx.next(DONE) }
  },

  waitForAll: (_node, ctx) => ({ type: 'waitForAll', arrivals: ctx.arrivals(), next: ctx.next(NEXT) }),

  setMotorSpeed: set('setMotor'),
  setBrightness: set('setBrightness'),

  randomNumber: inlined,
}

type SetNode = Extract<AnimationNode, { target: AnimationTarget; value: unknown }>

/**
 * The encoder of a Set: the property it changes is in its type, the rest of
 * its form is the same for every Set. `duration` and `easing` are always
 * present, so that a duration of 0 is an ordinary Set that happens to be
 * instant; `perCocoon` only says how a random value is drawn, so it is
 * exported only beside one.
 */
function set(type: SetNode['type']) {
  return (node: { fields: SetFields<number> }, ctx: EncodeContext): AnimationNode | null => {
    const { target, perCocoon, easing } = node.fields
    if (target === null) return null
    const animationTarget = ctx.target(target)
    // Motor Speed and Brightness: a whole number from 0 to 255, or a range of them.
    const value = ctx.number('value')
    const duration = exportedSeconds(ctx.number('duration'))
    if (!animationTarget || value === null || duration === null || !isEasing(easing)) return null
    const common = ctx.wired('value')
      ? { target: animationTarget, value, perCocoon: perCocoon === true }
      : { target: animationTarget, value }
    return { type, ...common, duration, easing, next: ctx.next(NEXT) }
  }
}

/**
 * A duration as the Animation holds it: seconds, as the artist types them,
 * rounded to three decimals so that a thousandfold of it is a whole number,
 * which is what the firmware counts in. A Random Number wired in gives its
 * range in seconds, each end rounded the same way.
 */
export function exportedSeconds(duration: number | NumberRange | null): AnimationNumber | null {
  if (duration === null) return null
  return typeof duration === 'number'
    ? threeDecimals(duration)
    : { min: threeDecimals(duration.min), max: threeDecimals(duration.max) }
}

function threeDecimals(number: number): number {
  return Math.round(number * 1000) / 1000
}
