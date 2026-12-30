import { BODY, DONE, NEXT } from '../script/catalog'
import type { NodeOf, NumberRange, OrdinaryNodeType, Script, ScriptNode } from '../script/types'
import { isStandIn, type AnalysedNode } from './effects'
import { exportedSeconds } from './encoders'
import type { Flow } from './flow'
import { weights } from './limits'
import { numberOf } from './values'

/**
 * How long one pass of the Animation takes, from Start until every Path has
 * ended, in seconds like the Animation's durations. A range, because of
 * randomness: `shortest` and `longest` are exact, `typical` is an approximation.
 * One exception: with a Repeat that runs for some seconds, `longest` is a bound
 * that may not quite be reached.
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
  /**
   * The named duration field of this Node as the Animation holds it: the typed seconds, or the range
   * of the Random Number wired into it. A typed one is rounded to three decimals.
   */
  duration(field: string): LoopLength
  /**
   * The named whole-number field of this Node, as the least and the most it can be: the typed number
   * as both, or the range of the Random Number wired into it. Gives up, like `duration`, while the
   * field is empty or holds what it does not accept.
   */
  number(field: string): NumberRange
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
export type LoopLengthRule<T extends OrdinaryNodeType> = (node: NodeOf<T>, ctx: LoopLengthContext) => LoopLength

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

/** A Node that takes no time itself: only what follows it counts. */
const instant = (_node: ScriptNode, ctx: LoopLengthContext) => ctx.after(NEXT)

/** A Wait, Set or Change occupies its Path for its duration, then what follows begins. A duration of 0 adds no time. */
const timed = (_node: ScriptNode, ctx: LoopLengthContext) => inSequence(ctx.duration('duration'), ctx.after(NEXT))

/** A Repeat runs Body once per pass, each pass beginning when the last has ended, then what follows Done. */
const repeated = ({ fields }: NodeOf<'repeat'>, ctx: LoopLengthContext) => {
  const passes = passesOf(fields.runsFor, ctx)
  return inSequence(passes, ctx.after(DONE))
}

function passesOf(runsFor: NodeOf<'repeat'>['fields']['runsFor'], ctx: LoopLengthContext): LoopLength {
  const pass = ctx.after(BODY)
  switch (runsFor) {
    // Shortest takes the least count and the shortest pass, longest the most and the longest, typical
    // the midpoint count and the typical pass.
    case undefined:
    case 'times': {
      const count = ctx.number('count')
      return {
        shortest: count.min * pass.shortest,
        longest: count.max * pass.longest,
        typical: ((count.min + count.max) / 2) * pass.typical,
      }
    }
    // The last pass begins before the time is up and is finished, so it runs over by less than a pass,
    // typically half of one. There is always one pass, however short the time.
    case 'seconds': {
      if (couldTakeNoTime(pass)) return ctx.unknown()
      const time = ctx.duration('seconds')
      return {
        shortest: Math.max(time.shortest, pass.shortest),
        longest: time.longest + pass.longest,
        typical: time.typical + pass.typical / 2,
      }
    }
    default:
      return ctx.unknown()
  }
}

/** Whether a pass could end the moment it begins. A Repeat that runs for some seconds could then never get past that moment. */
const couldTakeNoTime = (pass: LoopLength) => pass.shortest === 0

/** A Value Node is never run, so it takes no time. */
const neverRun = () => NO_TIME

/** One rule per Node type. The compiler insists on an entry for each. */
export const loopLengthRules: { [T in OrdinaryNodeType]: LoopLengthRule<T> } = {
  start: instant,
  wait: timed,
  repeat: repeated,

  // Takes no time itself, then runs one option: what is wired to that option's output.
  randomChoice: (node, ctx) =>
    oneOf(
      node.fields.options.map((option) =>
        weights.fits(option.weight) ? { weight: option.weight, length: ctx.after(option.id) } : ctx.unknown(),
      ),
    ),

  // Continues at the time of the latest of its incoming Paths. Each of those Paths is as long as its
  // own Nodes plus what follows here, and they are parallel, so the longest of them is already the
  // latest arrival plus what follows: the rule itself only has to answer for what follows.
  waitForAll: instant,

  setMotorSpeed: timed,
  changeMotorSpeed: timed,
  setBrightness: timed,
  changeBrightness: timed,

  randomNumber: neverRun,
}

/** Thrown by `unknown` and caught by `loopLengthOf`; it never leaves this module. */
const UNKNOWN = Symbol('Loop Length unknown')

/**
 * The Loop Length of a Script, calculated from its flow with no simulation
 * (ADR 3), or `null` while it cannot be known: a rule called `unknown`. Only
 * Nodes wired on from Start count.
 */
export function loopLengthOf(script: Script, flow: Flow): LoopLength | null {
  return lengthWith(script, flow, (from) => from(flow.start))
}

/** The Repeats that run for some seconds with a pass that could take no time. One whose pass is of unknown length is not said to be. */
export function repeatsThatCouldStick(script: Script, flow: Flow): AnalysedNode[] {
  return flow.nodes.filter((node) => {
    if (node.type !== 'repeat' || node.fields.runsFor !== 'seconds') return false
    const pass = passLengthOf(script, flow, node)
    return pass !== null && couldTakeNoTime(pass)
  })
}

/** How long one pass of a Repeat takes, or `null` while that cannot be known. */
export function passLengthOf(script: Script, flow: Flow, repeat: ScriptNode): LoopLength | null {
  return lengthWith(script, flow, (from) => longestOf(flow.wiresFrom(repeat, BODY).map((wire) => from(wire.to))))
}

/** What `ask` works out from the length of Nodes, each with everything after it, or `null` if any it asks for is unknown. */
function lengthWith(script: Script, flow: Flow, ask: (from: (node: AnalysedNode) => LoopLength) => LoopLength): LoopLength | null {
  const unknown = (): never => {
    throw UNKNOWN
  }
  // A Node several Paths lead to is worked out once. A Node still being worked out when a wire leads
  // back to it is on a cycle, which the editor refuses but a Script file could hold.
  const known = new Map<string, LoopLength>()
  const underway = new Set<string>()

  const from = (node: AnalysedNode): LoopLength => {
    // How long an Effect takes is not known until it can be expanded.
    if (isStandIn(node)) return unknown()
    const already = known.get(node.id)
    if (already) return already
    if (underway.has(node.id)) return unknown()
    underway.add(node.id)

    const context: LoopLengthContext = {
      after: (output) => longestOf(flow.wiresFrom(node, output).map((wire) => from(wire.to))),
      duration: (fieldName) => {
        const duration = exportedSeconds(numberOf(script, node, fieldName))
        if (duration === null) return unknown()
        return typeof duration === 'number' ? exactly(duration) : between(duration.min, duration.max)
      },
      number: (fieldName) => {
        const number = numberOf(script, node, fieldName)
        if (number === null) return unknown()
        return typeof number === 'number' ? { min: number, max: number } : number
      },
      unknown,
    }
    const rule = loopLengthRules[node.type] as LoopLengthRule<OrdinaryNodeType>
    const length = rule(node, context)

    underway.delete(node.id)
    known.set(node.id, length)
    return length
  }

  try {
    return ask(from)
  } catch (thrown) {
    if (thrown === UNKNOWN) return null
    throw thrown
  }
}
