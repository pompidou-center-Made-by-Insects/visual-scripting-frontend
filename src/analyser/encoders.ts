import { BODY, DONE, NEXT } from '../script/catalog'
import { exportedSeconds, isDirection, isEasing, weights } from '../script/limits'
import type { ChangeFields, NodeOf, OrdinaryNodeType, SetFields, Target } from '../script/types'
import type { AnimationChange, AnimationNode, AnimationNumber, AnimationOption, AnimationTarget } from './animation'

/** What an encoder can ask of the export while turning one Node into its Animation form. */
export interface EncodeContext {
  /** Indexes of the Nodes wired to the given output port, in wire order. */
  next(output: string): number[]
  /** A Target in Animation numbering, or `null` if it is not in the Mobile Setup. */
  target(target: Target): AnimationTarget | null
  /** How many wires bring a Path to this Node: the number of times its index is referred to in the Animation. */
  arrivals(): number
  /**
   * The named number field of this Node, as it ends up: the typed number, or what the Random Number
   * wired into the field gives, a range or the slot of a shared number. `null` while that is not
   * something the field accepts. A duration is in seconds, as the artist types it.
   */
  number(field: string): AnimationNumber | null
}

/**
 * Turns one Node into its Animation form.
 * Returns `null` while the Node cannot be exported (an empty or invalid field).
 */
export type Encoder<T extends OrdinaryNodeType> = (node: NodeOf<T>, ctx: EncodeContext) => AnimationNode | null

/** A Value Node is never encoded: the fields it is wired into say what it gives them, and it is not reachable from Start. */
const notExported = () => null

/** One encoder per Node type; Effects are gone by now. The compiler insists on an entry for each. */
export const encoders: { [T in OrdinaryNodeType]: Encoder<T> } = {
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

  repeat: (node, ctx) => {
    const passes = { body: ctx.next(BODY), done: ctx.next(DONE) }
    switch (node.fields.runsFor) {
      case undefined:
      case 'times': {
        const count = ctx.number('count')
        return count === null ? null : { type: 'repeat', count, ...passes }
      }
      case 'seconds': {
        const seconds = exportedSeconds(ctx.number('seconds'))
        return seconds === null ? null : { type: 'repeat', seconds, ...passes }
      }
      default:
        // Neither, which only a Script file could hold.
        return null
    }
  },

  waitForAll: (_node, ctx) => ({ type: 'waitForAll', arrivals: ctx.arrivals(), next: ctx.next(NEXT) }),

  setMotorSpeed: set('setMotor'),
  changeMotorSpeed: change('changeMotor'),
  setBrightness: set('setBrightness'),
  changeBrightness: change('changeBrightness'),

  randomNumber: notExported,
}

type SetNode = Extract<AnimationNode, { target: AnimationTarget; value: unknown }>

/**
 * The encoder of a Set: the property it changes is in its type, the rest of
 * its form is the same for every Set. `duration` and `easing` are always
 * present, so that a duration of 0 is an ordinary Set that happens to be
 * instant.
 */
function set(type: SetNode['type']) {
  return (node: { fields: SetFields<number> }, ctx: EncodeContext): AnimationNode | null => {
    // Motor Speed and Brightness: a whole number from 0 to 255, or a random one.
    const value = ctx.number('value')
    const move = value === null ? null : moveOf(node.fields, ctx, { value })
    return move && { type, ...move }
  }
}

/** The encoder of a Change: that of a Set, with a direction and an amount in the place of the value. */
function change(type: AnimationChange['type']) {
  return (node: { fields: ChangeFields }, ctx: EncodeContext): AnimationChange | null => {
    const { direction } = node.fields
    const amount = ctx.number('amount')
    const move = !isDirection(direction) || amount === null ? null : moveOf(node.fields, ctx, { direction, amount })
    return move && { type, ...move }
  }
}

/**
 * What a Set and a Change have in common: a Target, a duration and an easing, around `where`, which
 * says where the level goes. `null` while any of it cannot be exported.
 */
function moveOf<Where extends object>(fields: Pick<ChangeFields, 'target' | 'easing'>, ctx: EncodeContext, where: Where) {
  const target = fields.target && ctx.target(fields.target)
  const duration = exportedSeconds(ctx.number('duration'))
  if (!target || duration === null || !isEasing(fields.easing)) return null
  return { target, ...where, duration, easing: fields.easing, next: ctx.next(NEXT) }
}
