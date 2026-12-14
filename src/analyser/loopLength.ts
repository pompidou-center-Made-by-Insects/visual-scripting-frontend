import { BODY, definitionOf, DONE, NEXT } from '../script/catalog'
import type { NodeOf, NodeType, Script, ScriptNode } from '../script/types'
import { isWeight, milliseconds, wholeNumber } from './encoders'
import { valueNodeInto } from './values'

/**
 * How long one pass of the Animation takes, from Start until every Path has
 * ended, in milliseconds like the Animation's durations. A range, because of
 * randomness: `shortest` and `longest` are exact, `typical` is an approximation.
 */
export interface LoopLength {
  shortest: number
  longest: number
  typical: number
}

/** What a rule can ask of the calculation while working out the Loop Length of one Node. */
export interface LoopLengthContext {
  /**
   * How long everything wired to the given output port of this Node takes.
   * Several wires start parallel Paths, which take as long as the longest.
   */
  after(output: string): LoopLength
  /** The named duration field of this Node: typed, or the range of the Random Number wired into it. */
  duration(field: string): LoopLength
  /**
   * The named whole-number field of this Node, as the least and the most it can be: the typed number
   * as both, or the range of the Random Number wired into it. Gives up, like `duration`, while the
   * field is empty or holds what it does not accept.
   */
  number(field: string): { min: number; max: number }
  /**
   * Gives up: the Loop Length of the whole Script cannot be known, because a field it depends on is
   * empty or invalid. `duration` calls this itself; the problems list says what to fix.
   */
  unknown(): never
}

/**
 * The Loop Length rule of one Node type: how long it is from the moment a Path
 * begins the Node until every Path that continues from it has ended.
 */
export type LoopLengthRule<T extends NodeType> = (node: NodeOf<T>, ctx: LoopLengthContext) => LoopLength

/** No time at all. */
export const NO_TIME: LoopLength = { shortest: 0, longest: 0, typical: 0 }

/** A fixed length of time. */
export function exactly(length: number): LoopLength {
  return { shortest: length, longest: length, typical: length }
}

/** A random length of time: typically its midpoint. */
export function between(min: number, max: number): LoopLength {
  return { shortest: min, longest: max, typical: (min + max) / 2 }
}

/** One after the other: the lengths add up. */
export function inSequence(...lengths: LoopLength[]): LoopLength {
  return lengths.reduce(
    (total, length) => ({
      shortest: total.shortest + length.shortest,
      longest: total.longest + length.longest,
      typical: total.typical + length.typical,
    }),
    NO_TIME,
  )
}

/** Side by side, as parallel Paths: as long as the longest of them. */
export function longestOf(lengths: LoopLength[]): LoopLength {
  return lengths.reduce(
    (longest, length) => ({
      shortest: Math.max(longest.shortest, length.shortest),
      longest: Math.max(longest.longest, length.longest),
      typical: Math.max(longest.typical, length.typical),
    }),
    NO_TIME,
  )
}

/**
 * Exactly one of several, picked by weighted chance: as short as the shortest,
 * as long as the longest, and typically their weighted average.
 */
export function oneOf(choices: { weight: number; length: LoopLength }[]): LoopLength {
  if (choices.length === 0) return NO_TIME
  const totalWeight = choices.reduce((total, choice) => total + choice.weight, 0)
  return {
    shortest: Math.min(...choices.map((choice) => choice.length.shortest)),
    longest: Math.max(...choices.map((choice) => choice.length.longest)),
    typical: choices.reduce((total, choice) => total + choice.weight * choice.length.typical, 0) / totalWeight,
  }
}

/** A Set takes no time: only what follows it counts. */
const instant = (_node: ScriptNode, ctx: LoopLengthContext) => ctx.after(NEXT)

/** A Wait or Ramp occupies its Path for its duration, then what follows begins. */
const timed = (_node: ScriptNode, ctx: LoopLengthContext) => inSequence(ctx.duration('duration'), ctx.after(NEXT))

/**
 * A Repeat runs Body once per pass, each pass beginning when the last has ended, then what follows
 * Done. Shortest takes the least count and the shortest Body, longest the most and the longest,
 * typical the midpoint count and the typical Body.
 */
const repeated = (_node: ScriptNode, ctx: LoopLengthContext) => {
  const count = ctx.number('count')
  const body = ctx.after(BODY)
  const passes: LoopLength = {
    shortest: count.min * body.shortest,
    longest: count.max * body.longest,
    typical: ((count.min + count.max) / 2) * body.typical,
  }
  return inSequence(passes, ctx.after(DONE))
}

/** A Value Node is never run, so it takes no time. */
const neverRun = () => NO_TIME

/** One rule per Node type. The compiler insists on an entry for each. */
export const loopLengthRules: { [T in NodeType]: LoopLengthRule<T> } = {
  start: instant,
  wait: timed,
  repeat: repeated,

  // Takes no time itself, then runs one option: what is wired to that option's output.
  randomChoice: (node, ctx) =>
    oneOf(
      node.fields.options.map((option) =>
        isWeight(option.weight) ? { weight: option.weight, length: ctx.after(option.id) } : ctx.unknown(),
      ),
    ),

  // Continues at the time of the latest of its incoming Paths. Each of those Paths is as long as its
  // own Nodes plus what follows here, and they are parallel, so the longest of them is already the
  // latest arrival plus what follows: the rule itself only has to answer for what follows.
  waitForAll: instant,

  setMotorSpeed: instant,
  rampMotorSpeed: timed,
  setWhiteLevel: instant,
  rampWhiteLevel: timed,
  setBrightness: instant,
  rampBrightness: timed,
  setColor: instant,
  rampColor: timed,

  randomNumber: neverRun,
  randomColor: neverRun,
}

/** Thrown by `unknown` and caught by `loopLengthOf`; it never leaves this module. */
const UNKNOWN = Symbol('Loop Length unknown')

/**
 * The Loop Length of a Script, calculated from the graph with no simulation
 * (ADR 3), or `null` while it cannot be known: there is not exactly one
 * Start, or a rule called `unknown`. Only Nodes wired on from Start count.
 */
export function loopLengthOf(script: Script): LoopLength | null {
  const starts = script.nodes.filter((node) => node.type === 'start')
  const start = starts[0]
  if (!start || starts.length > 1) return null

  const byId = new Map(script.nodes.map((node) => [node.id, node]))
  const unknown = (): never => {
    throw UNKNOWN
  }
  // A Node several Paths lead to is worked out once. A Node still being worked out when a wire leads
  // back to it is on a cycle, which the editor refuses but a Script file could hold.
  const known = new Map<string, LoopLength>()
  const underway = new Set<string>()

  const from = (node: ScriptNode): LoopLength => {
    const already = known.get(node.id)
    if (already) return already
    if (underway.has(node.id)) return unknown()
    underway.add(node.id)

    const context: LoopLengthContext = {
      after: (output) =>
        longestOf(
          script.wires
            .filter((wire) => wire.from.nodeId === node.id && wire.from.output === output)
            .flatMap((wire) => byId.get(wire.to.nodeId) ?? [])
            .map(from),
        ),
      duration: (fieldName) => {
        const field = definitionOf(node.type).fields.find((f) => f.name === fieldName)
        const typed = (node.fields as Record<string, unknown>)[fieldName]
        const duration = milliseconds(
          typeof typed === 'number' ? typed : null,
          field ? valueNodeInto(script, node, field) : null,
        )
        if (duration === null) return unknown()
        return typeof duration === 'number' ? exactly(duration) : between(duration.min, duration.max)
      },
      number: (fieldName) => {
        const field = definitionOf(node.type).fields.find((f) => f.name === fieldName)
        if (field?.kind !== 'number') return unknown()
        const typed = (node.fields as Record<string, unknown>)[fieldName]
        const number = wholeNumber(typeof typed === 'number' ? typed : null, valueNodeInto(script, node, field), field)
        if (number === null) return unknown()
        return typeof number === 'number' ? { min: number, max: number } : number
      },
      unknown,
    }
    const rule = loopLengthRules[node.type] as LoopLengthRule<NodeType>
    const length = rule(node, context)

    underway.delete(node.id)
    known.set(node.id, length)
    return length
  }

  try {
    return from(start)
  } catch (thrown) {
    if (thrown === UNKNOWN) return null
    throw thrown
  }
}
