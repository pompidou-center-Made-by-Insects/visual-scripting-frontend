import { BODY, DONE, NEXT, repeatCountLimits, WEIGHT_MAX, WEIGHT_MIN } from '../script/catalog'
import type { Color, NodeOf, NodeType, RampFields, ScriptNode, SetFields, Target } from '../script/types'
import type {
  AnimationColor,
  AnimationColorValue,
  AnimationEasing,
  AnimationNode,
  AnimationNumber,
  AnimationOption,
  AnimationTarget,
} from './animation'
import { rangeOf } from './values'

/** What an encoder can ask of the export while turning one Node into its Animation form. */
export interface EncodeContext {
  /** Indexes of the Nodes wired to the given output port, in wire order. */
  next(output: string): number[]
  /** A Target in Animation numbering, or `null` if it is not in the Mobile Setup. */
  target(target: Target): AnimationTarget | null
  /** How many wires bring a Path to this Node: the number of times its index is referred to in the Animation. */
  arrivals(): number
  /** The Value Node wired into the named field of this Node, or `null` if the field holds a typed value. */
  valueNode(field: string): ScriptNode | null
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

  wait: (node, ctx) => {
    const duration = milliseconds(node.fields.duration, ctx.valueNode('duration'))
    if (duration === null) return null
    return { type: 'wait', duration, next: ctx.next(NEXT) }
  },

  randomChoice: (node, ctx) => {
    const options: AnimationOption[] = []
    for (const option of node.fields.options) {
      if (!isWeight(option.weight)) return null
      // An option has its own `next`, in the place of the Node's: the Nodes wired to its output.
      options.push({ weight: option.weight, next: ctx.next(option.id) })
    }
    return { type: 'randomChoice', options }
  },

  repeat: (node, ctx) => {
    const count = wholeNumber(node.fields.count, ctx.valueNode('count'), repeatCountLimits)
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

/**
 * Turns a field into its Animation form: the typed value, or what the Value
 * Node wired into the field supplies. `null` if that is not a valid value.
 */
type EncodeValue<V, E> = (typed: V | null, source: ScriptNode | null) => E | null

/** The encoder of a Set. */
function set<N extends InstantNode, V>(type: N['type'], value: EncodeValue<V, N['value']>) {
  return (node: { fields: SetFields<V> }, ctx: EncodeContext): AnimationNode | null => {
    const common = targetAndValue(node.fields, ctx, value)
    if (!common) return null
    return { type, ...common, next: ctx.next(NEXT) } as N
  }
}

/** The encoder of a Ramp: a Set's fields, plus how long it takes and how it eases. */
function ramp<N extends RampNode, V>(type: N['type'], value: EncodeValue<V, N['value']>) {
  return (node: { fields: RampFields<V> }, ctx: EncodeContext): AnimationNode | null => {
    const common = targetAndValue(node.fields, ctx, value)
    const duration = milliseconds(node.fields.duration, ctx.valueNode('duration'))
    const { easing } = node.fields
    if (!common || duration === null || !easings.includes(easing)) return null
    return { type, ...common, duration, easing, next: ctx.next(NEXT) } as N
  }
}

const easings: readonly AnimationEasing[] = ['linear', 'easeIn', 'easeOut', 'easeInOut']

/** `perCocoon` only says how a random value is drawn, so it is exported only beside one. */
function targetAndValue<V, E>(fields: SetFields<V>, ctx: EncodeContext, encodeValue: EncodeValue<V, E>) {
  if (fields.target === null) return null
  const target = ctx.target(fields.target)
  const source = ctx.valueNode('value')
  const value = encodeValue(fields.value, source)
  if (!target || value === null) return null
  return source ? { target, value, perCocoon: fields.perCocoon === true } : { target, value }
}

/** Motor Speed, White Level and Brightness: a whole number from 0 to 255, or a range of them. */
function level(typed: number | null, source: ScriptNode | null): AnimationNumber | null {
  if (source) {
    const range = rangeOf(source)
    return range && isLevel(range.min) && isLevel(range.max) ? range : null
  }
  return isLevel(typed) ? typed : null
}

function isLevel(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 255
}

/** The weight of a Random Choice option: a whole number, at least 1 so that every option can be taken. */
export function isWeight(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= WEIGHT_MIN && value <= WEIGHT_MAX
}

/**
 * A whole number within the limits of its field, or the range of the Random
 * Number wired in, which must lie within them and be whole numbers too.
 */
export function wholeNumber(
  typed: number | null,
  source: ScriptNode | null,
  limits: { min: number; max: number },
): AnimationNumber | null {
  const fits = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= limits.min && value <= limits.max
  if (source) {
    const range = rangeOf(source)
    return range && fits(range.min) && fits(range.max) ? range : null
  }
  return fits(typed) ? typed : null
}

/** A Color, or the palette of the Random Color wired in. An empty palette is not a value. */
function color(typed: Color | null, source: ScriptNode | null): AnimationColorValue | null {
  if (!source) return typed === null ? null : rgb(typed)
  if (source.type !== 'randomColor' || source.fields.palette.length === 0) return null
  const palette: AnimationColor[] = []
  for (const swatch of source.fields.palette) {
    const encoded = rgb(swatch)
    if (!encoded) return null
    palette.push(encoded)
  }
  return palette
}

function rgb(value: Color): AnimationColor | null {
  return isLevel(value.r) && isLevel(value.g) && isLevel(value.b) ? [value.r, value.g, value.b] : null
}

/**
 * Durations are typed in seconds and exported in whole milliseconds. A Random
 * Number wired in gives its range in seconds, exported as a range of
 * milliseconds. A duration cannot be negative.
 */
export function milliseconds(typed: number | null, source: ScriptNode | null): AnimationNumber | null {
  if (source) {
    const range = rangeOf(source)
    return range && range.min >= 0 ? { min: toMilliseconds(range.min), max: toMilliseconds(range.max) } : null
  }
  return typeof typed === 'number' && typed >= 0 ? toMilliseconds(typed) : null
}

function toMilliseconds(seconds: number): number {
  return Math.round(seconds * 1000)
}
