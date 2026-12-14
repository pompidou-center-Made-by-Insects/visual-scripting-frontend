import { BODY, DONE, NEXT } from '../script/catalog'
import type { Color, NodeOf, NodeType, NumberRange, RampFields, SetFields, Target } from '../script/types'
import type {
  AnimationColor,
  AnimationColorValue,
  AnimationNode,
  AnimationNumber,
  AnimationOption,
  AnimationTarget,
} from './animation'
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
  /** The named Color field of this Node: the typed Color, or the palette of the Random Color wired in. `null` while it has neither. */
  color(field: string): Color | Color[] | null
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
    const duration = milliseconds(ctx.number('duration'))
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

  setMotorSpeed: set('setMotor', level),
  rampMotorSpeed: ramp('rampMotor', level),
  setWhiteLevel: set('setWhite', level),
  rampWhiteLevel: ramp('rampWhite', level),
  setBrightness: set('setBrightness', level),
  rampBrightness: ramp('rampBrightness', level),
  setColor: set('setColor', color),
  rampColor: ramp('rampColor', color),

  randomNumber: inlined,
  randomColor: inlined,
}

type SetNode = Extract<AnimationNode, { target: AnimationTarget; value: unknown }>
type RampNode = Extract<SetNode, { duration: unknown }>
type InstantNode = Exclude<SetNode, RampNode>

/** Reads the `value` field of a Set or Ramp in its Animation form, or `null` while it holds no valid value. */
type EncodeValue<E> = (ctx: EncodeContext) => E | null

/** The encoder of a Set. */
function set<N extends InstantNode>(type: N['type'], value: EncodeValue<N['value']>) {
  return (node: { fields: SetFields<unknown> }, ctx: EncodeContext): AnimationNode | null => {
    const common = targetAndValue(node.fields, ctx, value)
    if (!common) return null
    return { type, ...common, next: ctx.next(NEXT) } as N
  }
}

/** The encoder of a Ramp: a Set's fields, plus how long it takes and how it eases. */
function ramp<N extends RampNode>(type: N['type'], value: EncodeValue<N['value']>) {
  return (node: { fields: RampFields<unknown> }, ctx: EncodeContext): AnimationNode | null => {
    const common = targetAndValue(node.fields, ctx, value)
    const duration = milliseconds(ctx.number('duration'))
    const { easing } = node.fields
    if (!common || duration === null || !isEasing(easing)) return null
    return { type, ...common, duration, easing, next: ctx.next(NEXT) } as N
  }
}

/** `perCocoon` only says how a random value is drawn, so it is exported only beside one. */
function targetAndValue<E>(fields: SetFields<unknown>, ctx: EncodeContext, encodeValue: EncodeValue<E>) {
  if (fields.target === null) return null
  const target = ctx.target(fields.target)
  const value = encodeValue(ctx)
  if (!target || value === null) return null
  return ctx.wired('value') ? { target, value, perCocoon: fields.perCocoon === true } : { target, value }
}

/** Motor Speed, White Level and Brightness: a whole number from 0 to 255, or a range of them. */
function level(ctx: EncodeContext): AnimationNumber | null {
  return ctx.number('value')
}

/** A Color, or the palette of the Random Color wired in. */
function color(ctx: EncodeContext): AnimationColorValue | null {
  const value = ctx.color('value')
  if (value === null) return null
  return Array.isArray(value) ? value.map(rgb) : rgb(value)
}

function rgb(value: Color): AnimationColor {
  return [value.r, value.g, value.b]
}

/**
 * Durations are typed in seconds and exported in whole milliseconds. A Random
 * Number wired in gives its range in seconds, exported as a range of
 * milliseconds.
 */
export function milliseconds(seconds: number | NumberRange | null): AnimationNumber | null {
  if (seconds === null) return null
  return typeof seconds === 'number'
    ? toMilliseconds(seconds)
    : { min: toMilliseconds(seconds.min), max: toMilliseconds(seconds.max) }
}

function toMilliseconds(seconds: number): number {
  return Math.round(seconds * 1000)
}
