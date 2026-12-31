import { BODY, DONE } from '../script/catalog'
import { labelOf, type AnalysedNode } from './effects'
import type { Flow, FlowWire } from './flow'
import type { Problem } from './problems'

/**
 * The never-completes check. A Wait for All waits for one Path from each wire
 * into it, and the Mobile only counts arrivals, so the Wait for All is safe
 * exactly when its wires deliver all together or not at all:
 *
 * - every time the Animation runs from Start, either each wire into it brings
 *   exactly one Path, or none brings any; or
 * - the same holds for every pass of one Repeat Body, and no Path reaches the
 *   Wait for All from outside that Body.
 *
 * Anything else is an error: a wire that may bring no Path while others do
 * (it would wait for ever), a wire that may bring two (it would stop counting
 * true), or wires on different sides of a Repeat Body (a pass brings some of
 * them again and again). The check is strict on purpose. It may refuse a
 * Script that would have worked, such as one that reaches the same Wait for
 * All a second time once it has completed, but it never accepts one that can hang.
 */
export function waitForAllProblems(flow: Flow): Problem[] {
  return flow.nodes.flatMap((node) => {
    if (node.type !== 'waitForAll') return []
    const inputs = flow.wiresInto(node)
    // With no wire that can bring a Path it never begins, so nothing waits at it.
    if (inputs.length === 0) return []
    const deliveries = deliveriesTo(flow, node, inputs)
    if ([...deliveries.from(flow.start).values()].every(isSafe)) return []
    return [mightNotComplete(node, reasonFor(flow, node, inputs, deliveries))]
  })
}

function mightNotComplete(node: AnalysedNode, reason: { why: string; nodes: AnalysedNode[] }): Problem {
  const problem: Problem = {
    severity: 'error',
    kind: 'waitForAllMightNotComplete',
    message: `${labelOf(node)} might never complete: ${reason.why}`,
    nodeId: node.id,
  }
  if (reason.nodes.length > 0) problem.relatedNodeIds = reason.nodes.map((related) => related.id)
  return problem
}

// --- What can arrive ---------------------------------------------------------

/**
 * One way things can turn out for a Wait for All, after some Node has run and
 * everything it began has ended.
 */
interface Tally {
  /** For each wire into the Wait for All, how many Paths it brought: 0, 1, or 2 for "more than one". */
  arrived: number[]
  /**
   * How many Repeats ran with the Wait for All wholly inside their Body, each
   * pass complete in itself: 0, 1, or 2 for "more than one".
   */
  enclosed: number
}

/** Every way things can turn out, by `keyOf`. Random Choices are what make it more than one. */
type Tallies = Map<string, Tally>

const keyOf = (tally: Tally) => `${tally.arrived.join('')}/${tally.enclosed}`
const tallies = (...all: Tally[]): Tallies => new Map(all.map((tally) => [keyOf(tally), tally]))
const untouched = (tally: Tally) => tally.arrived.every((count) => count === 0)
const complete = (tally: Tally) => tally.arrived.every((count) => count === 1)

/**
 * Whether a run that ends like this leaves the Wait for All sound: every wire
 * brought its one Path and nothing else came near it, or all that happened
 * was inside one Repeat that encloses it, or nothing happened at all.
 */
function isSafe(tally: Tally): boolean {
  return (untouched(tally) && tally.enclosed <= 1) || (complete(tally) && tally.enclosed === 0)
}

/**
 * In a Script the check accepts, no Node has more than three ways to turn out
 * (untouched, complete, enclosed), because every way a Node can turn out is
 * part of a way its whole run can. Past this many the Script is refused
 * without being followed further, which keeps a tangle of Random Choices from
 * multiplying.
 */
const MOST_TALLIES = 16

interface Deliveries {
  /** Every way things can turn out once the Node has run and all it began has ended. */
  from(node: AnalysedNode): Tallies
  /** Every way things can turn out once the wires, begun together, have run their course. */
  along(wires: FlowWire[]): Tallies
  /** Whether a Path arriving by the wire is one that the Node at its end carries on from. */
  carriesOn(wire: FlowWire): boolean
}

function deliveriesTo(flow: Flow, join: AnalysedNode, inputs: FlowWire[]): Deliveries {
  const none: Tally = { arrived: inputs.map(() => 0), enclosed: 0 }
  // More than one Path on every wire: never safe, whatever is added to it.
  const spoilt: Tally = { arrived: inputs.map(() => 2), enclosed: 0 }
  const inputNumber = new Map(inputs.map((wire, number) => [wire.index, number]))

  const add = (a: Tally, b: Tally): Tally => ({
    arrived: a.arrived.map((count, i) => Math.min(2, count + b.arrived[i]!)),
    enclosed: Math.min(2, a.enclosed + b.enclosed),
  })
  const capped = (all: Tallies): Tallies => (all.size > MOST_TALLIES ? tallies(spoilt) : all)
  /** Both happen: every way the one can turn out with every way the other can. */
  const together = (a: Tallies, b: Tallies): Tallies => {
    const sums: Tallies = new Map()
    for (const x of a.values()) {
      for (const y of b.values()) {
        const sum = add(x, y)
        sums.set(keyOf(sum), sum)
      }
    }
    return capped(sums)
  }
  /** One or the other happens. */
  const either = (all: Tallies[]): Tallies => capped(new Map(all.flatMap((each) => [...each])))

  /**
   * A pass of a Repeat Body, seen from outside the Repeat. Passes come one
   * after another, so a Body that leaves the Wait for All sound every pass
   * only encloses it; a Body that brings some of its Paths, or too many,
   * does so on every pass and can never be put right from outside.
   */
  const passOf = (body: Tally): Tally => {
    if (untouched(body) && body.enclosed === 0) return none
    return isSafe(body) ? { arrived: none.arrived, enclosed: 1 } : spoilt
  }

  // Another Wait for All on the way turns the Paths it joins into one. That one is counted as
  // carrying on from the first wire into it, which is right whenever that Wait for All is itself
  // sound: it then continues exactly when its first wire has brought a Path.
  const carriesOn = (wire: FlowWire): boolean => {
    if (wire.to === join) return false
    return wire.to.type !== 'waitForAll' || flow.wiresInto(wire.to)[0]?.index === wire.index
  }

  const known = new Map<string, Tallies>()
  const underway = new Set<string>()

  const over = (wire: FlowWire): Tallies => {
    const number = inputNumber.get(wire.index)
    if (number !== undefined) return tallies({ arrived: none.arrived.map((_, i) => (i === number ? 1 : 0)), enclosed: 0 })
    return carriesOn(wire) ? from(wire.to) : tallies(none)
  }
  const along = (wires: FlowWire[]): Tallies => wires.map(over).reduce(together, tallies(none))

  const from = (node: AnalysedNode): Tallies => {
    const already = known.get(node.id)
    if (already) return already
    // A cycle, which the editor refuses but a Script file could hold: never safe.
    if (underway.has(node.id)) return tallies(spoilt)
    underway.add(node.id)

    let result: Tallies
    if (node.type === 'randomChoice') {
      const options = flow.exits(node).map((exit) => along(exit.wires))
      result = options.length === 0 ? tallies(none) : either(options)
    } else if (node.type === 'repeat') {
      const passes = tallies(...[...along(flow.wiresFrom(node, BODY)).values()].map(passOf))
      result = together(passes, along(flow.wiresFrom(node, DONE)))
    } else {
      result = flow
        .exits(node)
        .map((exit) => along(exit.wires))
        .reduce(together, tallies(none))
    }

    underway.delete(node.id)
    known.set(node.id, result)
    return result
  }

  return { from, along, carriesOn }
}

// --- Why it is refused -------------------------------------------------------

/**
 * What to tell the artist about a Wait for All the check refuses, and which
 * Nodes to mark with it. The three reasons are the spec's; the first that
 * applies is given.
 *
 * A Wait for All inside an Effect is one the artist cannot see. A single Path
 * into the Effect always completes it, so what is wrong is that several lead
 * there, and that is said of the Effect, whichever one it is.
 */
function reasonFor(flow: Flow, node: AnalysedNode, inputs: FlowWire[], deliveries: Deliveries): { why: string; nodes: AnalysedNode[] } {
  const inputIndexes = new Set(inputs.map((wire) => wire.index))

  /** The Nodes Paths can go on to from the given wires, and the wires into the Wait for All they can arrive by. */
  const reachedBy = (wires: FlowWire[], skip?: (wire: FlowWire) => boolean) => {
    const arrivals = new Set<number>()
    const nodes = new Set<AnalysedNode>()
    const pending = [...wires]
    for (const wire of pending) {
      if (skip?.(wire)) continue
      if (inputIndexes.has(wire.index)) arrivals.add(wire.index)
      if (!deliveries.carriesOn(wire) || nodes.has(wire.to)) continue
      nodes.add(wire.to)
      pending.push(...flow.exits(wire.to).flatMap((exit) => exit.wires))
    }
    return { arrivals, nodes }
  }
  const wiresOutOf = (node: AnalysedNode) => flow.exits(node).flatMap((exit) => exit.wires)

  // A Repeat Body boundary between the fork and the Wait for All: some Path arrives from inside a
  // Body, and some Path arrives without going through that Body.
  const straddled = flow.nodes.find((node) => {
    if (node.type !== 'repeat') return false
    const isBody = (wire: FlowWire) => wire.from === node && wire.output === BODY
    return (
      reachedBy(flow.wiresFrom(node, BODY)).arrivals.size > 0 &&
      reachedBy(wiresOutOf(flow.start), isBody).arrivals.size > 0
    )
  })
  if (straddled) {
    return {
      why: node.effect
        ? `a Path inside the Body of a Repeat leads to it, and so does one outside. Keep them on the same side of the Body, and bring parallel Paths together at a Wait for All before the ${labelOf(node)}.`
        : 'one of the Paths it waits for runs inside the Body of a Repeat and another does not. Keep the Wait for All and the place where its Paths split on the same side of the Body.',
      nodes: [straddled],
    }
  }

  // A fork that delivers two Paths to the same input: two wires begun together that both lead to it.
  const fork = flow.nodes.find((node) =>
    flow.exits(node).some((exit) => {
      const arrivals = exit.wires.map((wire) => reachedBy([wire]).arrivals)
      return arrivals.some((one, i) => arrivals.slice(i + 1).some((other) => [...one].some((wire) => other.has(wire))))
    }),
  )
  if (fork) {
    return {
      why: node.effect
        ? `two Paths that split at ${labelOf(fork)} can both lead to it, and it takes one Path at a time. Bring them together at a Wait for All before the ${labelOf(node)}.`
        : `two Paths that split at ${labelOf(fork)} can arrive by the same wire, and it waits for one Path from each wire. Give each of those Paths its own wire into the Wait for All.`,
      nodes: [fork],
    }
  }

  if (node.effect) {
    return {
      why: `it cannot be sure that only one Path at a time leads to it. Bring them together at a Wait for All before the ${labelOf(node)}.`,
      nodes: [],
    }
  }

  // A Random Choice whose exits do not all lead to the same input: its options turn out differently,
  // and not simply as "all of the Wait for All" against "none of it".
  const choices = flow.nodes.filter((node) => {
    if (node.type !== 'randomChoice') return false
    const outcomes = [...deliveries.from(node).values()]
    return outcomes.length > 1 && outcomes.some((tally) => !untouched(tally) && !complete(tally))
  })
  if (choices.length > 0) {
    // Mark the ones nearest the Wait for All: a Random Choice further back only leads to them.
    const nearest = choices.filter((choice) => {
      const after = reachedBy(wiresOutOf(choice)).nodes
      return !choices.some((other) => other !== choice && after.has(other))
    })
    return {
      why: 'a Random Choice can send its Path another way while other Paths wait here. Bring every option of the Random Choice back together before the Wait for All.',
      nodes: nearest,
    }
  }

  return {
    why: 'it cannot be sure that every wire into it brings exactly one Path each time. Split its Paths from one place and bring each to it by its own wire.',
    nodes: [],
  }
}
