import { NEXT } from '../script/catalog'
import type { Color, NodeOf, NodeType, RampFields, SetFields, Target } from '../script/types'
import type { AnimationColor, AnimationEasing, AnimationNode, AnimationTarget } from './animation'

/** What an encoder can ask of the export while turning one Node into its Animation form. */
export interface EncodeContext {
  /** Indexes of the Nodes wired to the given output port, in wire order. */
  next(output: string): number[]
  /** A Target in Animation numbering, or `null` if it is not in the Mobile Setup. */
  target(target: Target): AnimationTarget | null
}

/**
 * Turns one Node into its Animation form.
 * Returns `null` while the Node cannot be exported (an empty or invalid field).
 */
export type Encoder<T extends NodeType> = (node: NodeOf<T>, ctx: EncodeContext) => AnimationNode | null

/** One encoder per Node type. The compiler insists on an entry for each. */
export const encoders: { [T in NodeType]: Encoder<T> } = {
  start: (_node, ctx) => ({ type: 'start', next: ctx.next(NEXT) }),

  wait: (node, ctx) => {
    if (node.fields.duration === null) return null
    return { type: 'wait', duration: milliseconds(node.fields.duration), next: ctx.next(NEXT) }
  },

  setMotorSpeed: set('setMotor', level),
  rampMotorSpeed: ramp('rampMotor', level),
  setWhiteLevel: set('setWhite', level),
  rampWhiteLevel: ramp('rampWhite', level),
  setBrightness: set('setBrightness', level),
  rampBrightness: ramp('rampBrightness', level),
  setColor: set('setColor', color),
  rampColor: ramp('rampColor', color),
}

type SetNode = Extract<AnimationNode, { target: AnimationTarget; value: unknown }>
type RampNode = Extract<SetNode, { duration: number }>
type InstantNode = Exclude<SetNode, RampNode>

/** The encoder of a Set: `value` turns the field into its Animation form, or `null` if it is not a valid value. */
function set<N extends InstantNode, V>(type: N['type'], value: (field: V) => N['value'] | null) {
  return (node: { fields: SetFields<V> }, ctx: EncodeContext): AnimationNode | null => {
    const common = targetAndValue(node.fields, ctx, value)
    if (!common) return null
    return { type, ...common, next: ctx.next(NEXT) } as N
  }
}

/** The encoder of a Ramp: a Set's fields, plus how long it takes and how it eases. */
function ramp<N extends RampNode, V>(type: N['type'], value: (field: V) => N['value'] | null) {
  return (node: { fields: RampFields<V> }, ctx: EncodeContext): AnimationNode | null => {
    const common = targetAndValue(node.fields, ctx, value)
    const { duration, easing } = node.fields
    if (!common || typeof duration !== 'number' || !(duration >= 0) || !easings.includes(easing)) return null
    return { type, ...common, duration: milliseconds(duration), easing, next: ctx.next(NEXT) } as N
  }
}

const easings: readonly AnimationEasing[] = ['linear', 'easeIn', 'easeOut', 'easeInOut']

function targetAndValue<V, E>(fields: SetFields<V>, ctx: EncodeContext, encodeValue: (field: V) => E | null) {
  if (fields.target === null || fields.value === null) return null
  const target = ctx.target(fields.target)
  const value = encodeValue(fields.value)
  if (!target || value === null) return null
  return { target, value }
}

/** Motor Speed, White Level and Brightness: a whole number from 0 to 255. */
function level(value: number): number | null {
  return Number.isInteger(value) && value >= 0 && value <= 255 ? value : null
}

function color(value: Color): AnimationColor | null {
  const [red, green, blue] = [level(value.r), level(value.g), level(value.b)]
  if (red === null || green === null || blue === null) return null
  return [red, green, blue]
}

/** Durations are typed in seconds and exported in whole milliseconds. */
function milliseconds(seconds: number): number {
  return Math.round(seconds * 1000)
}
