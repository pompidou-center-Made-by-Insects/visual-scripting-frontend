import { BODY, definitionOf, DONE, levelLimits, NEXT } from '../script/catalog'
import type { MobileSetup, NodeOf, NumberRange, Script, ScriptNode } from '../script/types'
import { actsOf, describeCocoons, type Act } from './collisions'
import { fieldLabelOf, idOnCanvas, labelOf, type AnalysedNode } from './effects'
import { exportedSeconds } from './encoders'
import type { Flow, FlowWire } from './flow'
import { isDirection } from './limits'
import { passLengthOf } from './loopLength'
import { parallelIn, type Parallel } from './parallel'
import type { Problem } from './problems'
import { sharedNumbersOf, type SharedNumbers } from './sharedNumbers'
import { numberOf } from './values'

/**
 * The limit warning: one for every Change whose amount could take a Cocoon
 * past 0 or 255, where it would stop short of the full amount (ADR 7).
 *
 * For each property of each Cocoon it follows the flow from Start, and works
 * out the least and the most the level can be whenever a Path begins each
 * Change. Nodes that act on the level one after the other are the only ones it
 * has to reason about, so the Paths can be followed one at a time, whichever
 * really runs first: a level is unknown, which gives no warning,
 *
 * - until a Set in the same loop, on every way to the Change, makes it known;
 * - once Nodes that may run at the same time have acted on it, until a Set
 *   that nothing runs beside.
 *
 * It errs towards a range that is too wide, never too narrow: a level is
 * always within what is worked out here. Durations are only compared to count
 * the passes of a Repeat, so some of the ways it takes in may never have time
 * to happen.
 */
export function changeLimitProblems(script: Script, flow: Flow, mobile: MobileSetup): Problem[] {
  const acts = actsOf(flow, mobile)
  if (!acts.some(isChange) || acts.every(isChange)) return []
  const order = inOrder(flow)
  // A cycle, which the editor refuses but a Script file could hold: nothing in it comes before anything else.
  if (!order) return []
  const context: Context = { script, flow, order, parallel: parallelIn(flow), shared: sharedNumbersOf(script, flow), passes: new Map() }

  const past = new Map<Act, Set<string>>()
  for (const property of new Set(acts.map((act) => act.property))) {
    for (const { id } of mobile.cocoons) {
      const onIt = acts.filter((act) => act.property === property && act.cocoons.has(id))
      for (const act of changesPastLimit(onIt, context)) past.set(act, new Set(past.get(act)).add(id))
    }
  }
  // In the order of the flow, like the other problems. The Changes one amount of an Effect feeds are
  // warned about together, so that the artist reads one warning about that field.
  const warnings = new Map<string, Act[]>()
  for (const act of acts.filter((candidate) => past.has(candidate))) {
    const key = JSON.stringify([idOnCanvas(act.node), amountLabelOf(act.node), goesUp(act.node)])
    warnings.set(key, [...(warnings.get(key) ?? []), act])
  }
  return [...warnings.values()].map((together) => {
    const cocoons = new Set(together.flatMap((act) => [...past.get(act)!]))
    return mightReachLimit(together[0]!.node, describeCocoons(mobile, together, cocoons))
  })
}

const isChange = ({ node }: Act) => 'amount' in node.fields

const goesUp = (node: AnalysedNode) => 'direction' in node.fields && node.fields.direction === 'up'

const amountLabelOf = (node: AnalysedNode) =>
  fieldLabelOf(node, definitionOf(node.type).fields.find(({ name }) => name === 'amount')!)

function mightReachLimit(node: AnalysedNode, where: string): Problem {
  const upwards = goesUp(node)
  const limit = upwards ? levelLimits.max : levelLimits.min
  return {
    severity: 'warning',
    kind: 'changeMightReachLimit',
    message: `${labelOf(node)}: "${amountLabelOf(node)}" could take ${where} ${upwards ? 'above' : 'below'} ${limit}. It would stop at ${limit}, before it has moved by the full amount.`,
    nodeId: node.id,
  }
}

interface Context {
  script: Script
  flow: Flow
  /** The Nodes of the flow, each after every Node that leads to it. */
  order: ScriptNode[]
  parallel: Parallel
  shared: SharedNumbers
  /** How many passes each Repeat already asked about can run. */
  passes: Map<string, NumberRange | null>
}

// --- Following the Paths -----------------------------------------------------

/**
 * One way the Paths can stand at some moment: the wires they are about to
 * begin, or wait at a Wait for All by, and the level of the Cocoon then.
 */
interface Standing {
  wires: Set<number>
  level: Level | null
}

/** Past this many ways the Paths can stand at once, the levels are taken as unknown, to keep a tangle of Random Choices from multiplying. */
const MOST_STANDINGS = 1024

/** The Changes, of the Nodes that act on one property of one Cocoon, that could take it past a limit. */
function changesPastLimit(acts: Act[], { script, flow, order, parallel, shared, passes }: Context): Act[] {
  if (!acts.some(isChange) || acts.every(isChange)) return []
  const actOf = new Map(acts.map((act) => [act.node.id, act]))
  const contested = new Set(acts.filter((act) => acts.some((other) => parallel.together(act.node, other.node))))
  const past = new Set<Act>()
  const unknown = new Set<Act>()
  let tangled = false

  // What a slot holds is the same number for every Node reading it until it is drawn again. It cannot be
  // relied on where a Repeat beside one of those Nodes draws it.
  const drawnBy = new Map(
    order.filter((node) => node.type === 'repeat').map((node) => [node.id, shared.drawnAt(node, BODY).map(({ slot }) => slot)]),
  )
  const holdsStill = (slot: number) => {
    const readers = acts.filter(({ node }) => ['value', 'amount'].some((field) => shared.readBy(node, field)?.slot === slot))
    return !order.some((node) => drawnBy.get(node.id)?.includes(slot) && readers.some((reader) => parallel.together(node, reader.node)))
  }

  /** What a value or an amount can be, or `null` while its field holds nothing it accepts. */
  const read = (node: ScriptNode, field: string): Level | null => {
    const number = numberOf(script, node, field)
    if (number === null) return null
    if (typeof number === 'number') return between({ min: number, max: number })
    const slot = shared.readBy(node, field)?.slot
    if (slot === undefined || number.min === number.max || !holdsStill(slot)) return between(number)
    return { min: 0, max: 0, shared: new Map([[slot, { range: number, times: 1 }]]) }
  }

  const given = new Map(acts.map((act) => [act, read(act.node, isChange(act) ? 'amount' : 'value')]))

  /** The level that a Set or a Change begun at the given one ends at. */
  const after = (act: Act, level: Level | null): Level | null => {
    const { fields } = act.node
    const number = contested.has(act) ? null : given.get(act)!
    if (!('direction' in fields)) return number
    if (!level || !number || !isDirection(fields.direction)) {
      unknown.add(act)
      return null
    }
    const end = plus(level, number, fields.direction === 'up' ? 1 : -1)
    const { min, max } = spanOf(end)
    if (min >= levelLimits.min && max <= levelLimits.max) return end
    past.add(act)
    return between({ min: held(min), max: held(max) })
  }

  /** The level once everything the wires begin, together, has ended. */
  const along = (wires: FlowWire[], level: Level | null): Level | null => {
    // The Nodes are begun in order, so each is begun once every Path that leads to it has got there.
    let standings = new Map<string, Standing>()
    const stand = (standing: Standing) => {
      const key = [...standing.wires].sort((a, b) => a - b).join()
      const same = standings.get(key)
      standings.set(key, same ? { ...same, level: either(same.level, standing.level) } : standing)
    }
    stand({ wires: new Set(wires.map((wire) => wire.index)), level })
    for (const node of order) {
      const into = flow.wiresInto(node).map((wire) => wire.index)
      const before = standings
      standings = new Map()
      for (const standing of before.values()) {
        const arrived = into.filter((wire) => standing.wires.has(wire))
        if (arrived.length === 0) {
          stand(standing)
          continue
        }
        const left = [...standing.wires].filter((wire) => !into.includes(wire))
        const goOn = (output: string, reached: Level | null) =>
          stand({ wires: new Set([...left, ...flow.wiresFrom(node, output).map((wire) => wire.index)]), level: reached })
        const act = actOf.get(node.id)
        if (node.type === 'randomChoice' && node.fields.options.length > 0) {
          for (const { output } of flow.exits(node)) goOn(output, standing.level)
        } else if (node.type === 'waitForAll' && arrived.length < into.length) {
          // It would wait for ever, which is an error of its own.
          stand({ ...standing, wires: new Set(left) })
        } else if (node.type === 'repeat') {
          goOn(DONE, afterPasses(node, standing.level))
        } else {
          goOn(NEXT, act ? after(act, standing.level) : standing.level)
        }
      }
      if (standings.size > MOST_STANDINGS) tangled = true
      if (tangled) return null
    }
    return [...standings.values()].map((standing) => standing.level).reduce(either)
  }

  const known = new Map<string, Level | null>()
  /** The level once every pass of a Repeat has ended. */
  const afterPasses = (repeat: NodeOf<'repeat'>, level: Level | null): Level | null => {
    const key = `${repeat.id} ${keyOf(level)}`
    const already = known.get(key)
    if (already !== undefined) return already

    if (!passes.has(repeat.id)) passes.set(repeat.id, passesOf(script, flow, repeat))
    const count = passes.get(repeat.id)!
    const body = flow.wiresFrom(repeat, BODY)
    /** A pass begins by drawing its shared numbers: what the level owes to those they held is a range from then on. */
    const entering = (reached: Level | null) => reached && settled(reached, drawnBy.get(repeat.id)!)

    let ended: Level | null = null
    if (!count) {
      // How many passes there are has its own error. Anything can have happened in those before.
      ended = along(body, null)
    } else {
      let from = entering(level)
      for (let pass = 1; pass <= count.max; pass++) {
        const reached = along(body, from)
        ended = pass <= count.min ? reached : either(ended, reached)
        const next = entering(reached)
        // Every pass from here on goes like this one. A level that only moves one way gets here at a limit at the latest.
        if (keyOf(next) === keyOf(from)) break
        from = next
      }
    }
    known.set(key, ended)
    return ended
  }

  along(flow.wiresFrom(flow.start, NEXT), null)
  return tangled ? [] : [...past].filter((act) => !unknown.has(act))
}

/** The fewest and the most passes a Repeat can run, or `null` while that cannot be known. There is always one. */
function passesOf(script: Script, flow: Flow, repeat: NodeOf<'repeat'>): NumberRange | null {
  if (repeat.fields.runsFor !== 'seconds') return rangeOfNumber(numberOf(script, repeat, 'count'))
  const time = rangeOfNumber(exportedSeconds(numberOf(script, repeat, 'seconds')))
  const pass = passLengthOf(script, flow, repeat)
  if (!time || !pass) return null
  // Another pass begins while less than the time has gone by. In whole milliseconds, so that decimals divide exactly.
  const milliseconds = (seconds: number) => Math.round(seconds * 1000)
  const passesIn = (seconds: number, each: number) => Math.max(1, Math.ceil(milliseconds(seconds) / milliseconds(each)))
  if (milliseconds(pass.shortest) === 0) return null
  return { min: passesIn(time.min, pass.longest), max: passesIn(time.max, pass.shortest) }
}

const rangeOfNumber = (number: number | NumberRange | null): NumberRange | null =>
  typeof number === 'number' ? { min: number, max: number } : number

/** The Nodes of the flow, each after every Node that leads to it, or `null` if some lead back round. */
function inOrder(flow: Flow): ScriptNode[] | null {
  const done: ScriptNode[] = []
  const seen = new Map<ScriptNode, 'underway' | 'done'>()
  const visit = (node: ScriptNode): boolean => {
    if (seen.has(node)) return seen.get(node) === 'done'
    seen.set(node, 'underway')
    if (!flow.exits(node).every((exit) => exit.wires.every((wire) => visit(wire.to)))) return false
    seen.set(node, 'done')
    done.push(node)
    return true
  }
  // Depth first, so that what follows one option or one Path is over before the next is begun, and few stand side by side.
  return visit(flow.start) ? done.reverse() : null
}

// --- What a level can be -----------------------------------------------------

/**
 * What a level can be: a number between `min` and `max`, plus so many times
 * each of some shared numbers. Those are kept apart because a Change up and a
 * Change down that read the same number cancel out, whatever it is.
 */
interface Level extends NumberRange {
  /** By slot, how many times the number in it is part of the level. Never 0 times. */
  shared: Map<number, { range: NumberRange; times: number }>
}

const between = ({ min, max }: NumberRange): Level => ({ min, max, shared: new Map() })

/** The level with some of the shared numbers in it, or all, taken as anything in their range. */
function settled(level: Level, slots: number[] = [...level.shared.keys()]): Level {
  const { shared, ...span } = level
  const kept = new Map(shared)
  for (const slot of slots) {
    const part = shared.get(slot)
    if (!part) continue
    const ends = [part.times * part.range.min, part.times * part.range.max]
    span.min += Math.min(...ends)
    span.max += Math.max(...ends)
    kept.delete(slot)
  }
  return { ...span, shared: kept }
}

/** The least and the most a level can be. */
const spanOf = (level: Level): NumberRange => settled(level)

/** Where a level that would go past a limit stops. */
const held = (level: number) => Math.min(levelLimits.max, Math.max(levelLimits.min, level))

/** A level moved by an amount, up (`sign` 1) or down (-1). */
function plus(level: Level, amount: Level, sign: 1 | -1): Level {
  const shared = new Map(level.shared)
  for (const [slot, { range, times }] of amount.shared) {
    const total = (shared.get(slot)?.times ?? 0) + sign * times
    if (total === 0) shared.delete(slot)
    else shared.set(slot, { range, times: total })
  }
  const ends = [sign * amount.min, sign * amount.max]
  return { min: level.min + Math.min(...ends), max: level.max + Math.max(...ends), shared }
}

/** The level when it may have gone one way or the other: unknown if either is. */
function either(one: Level | null, other: Level | null): Level | null {
  if (!one || !other) return null
  const slots = [...new Set([...one.shared.keys(), ...other.shared.keys()])]
  const differing = slots.filter((slot) => one.shared.get(slot)?.times !== other.shared.get(slot)?.times)
  const [a, b] = [settled(one, differing), settled(other, differing)]
  return { min: Math.min(a.min, b.min), max: Math.max(a.max, b.max), shared: a.shared }
}

/** The same text for two levels that can be the same. */
const keyOf = (level: Level | null): string =>
  level
    ? JSON.stringify([level.min, level.max, [...level.shared].map(([slot, { times }]) => [slot, times]).sort((a, b) => a[0]! - b[0]!)])
    : 'unknown'
