import { BODY, DONE } from '../script/catalog'
import type { ScriptNode } from '../script/types'
import type { Flow, FlowWire } from './flow'

/**
 * The most Paths that can be running at once, worked out from the flow with
 * no simulation (ADR 3). It may count more than can really happen, never
 * fewer: the board must be able to run whatever it says fits.
 *
 * How long anything takes is not looked at, so Paths begun together are taken
 * to be at their busiest at the same moment:
 *
 * - wires begun together are parallel Paths: their counts add up;
 * - a Random Choice runs one option: the busiest of them;
 * - a Repeat runs its Body one pass after another, then Done: the busier of
 *   the two, never both;
 * - a Wait for All ends every Path that arrives and carries on as one, so what
 *   follows it runs beside only the Paths that were never on their way to it.
 *
 * Infinite when wires lead back round to a Node, which the editor refuses but
 * a Script file could hold: there is then no end to what may run.
 */
export function mostPathsAtOnce(flow: Flow): number {
  if (hasCycle(flow)) return Infinity

  const wireCount = new Map(flow.nodes.map((node) => [node.id, flow.wiresInto(node).length]))

  /** Carries on from every Wait for All whose wires have all been gathered into the run. */
  const settle = (run: Run): Run => {
    for (;;) {
      const ready = [...run.waiting.values()].find((held) => held.wires.size >= wireCount.get(held.at.id)!)
      if (!ready) return run
      run = carryOn(run, ready)
    }
  }

  /** Carries on from every Wait for All the run reached, gathered or not, so that nothing is left out of the count. */
  const finish = (run: Run): Run => {
    for (;;) {
      const [held] = run.waiting.values()
      if (!held) return run
      run = carryOn(run, held)
    }
  }

  /**
   * The run with a Wait for All it reached carried on from. What follows the
   * Wait for All runs beside whatever of the run can still be going by then.
   */
  const carryOn = (run: Run, held: Held): Run => {
    const after = from(held.at)
    const waiting = new Map<string, Held>()
    for (const [id, other] of run.waiting) {
      if (other === held) continue
      // Once this other Wait for All carries on, what is left of the run is no more than was left
      // beside either of the two, if the first has carried on by then too.
      const left = Math.min(other.beside, held.beside)
      const also = after.waiting.get(id)
      waiting.set(
        id,
        also
          ? { at: other.at, wires: union(other.wires, also.wires), beside: left + also.beside }
          : { ...other, beside: Math.max(other.beside, left + after.peak) },
      )
    }
    for (const [id, reached] of after.waiting) {
      if (!waiting.has(id)) waiting.set(id, { ...reached, beside: held.beside + reached.beside })
    }
    return { peak: Math.max(run.peak, held.beside + after.peak), waiting }
  }

  /** Runs begun together: parallel Paths. */
  const together = (runs: Run[]): Run => {
    const waiting = new Map<string, Held>()
    for (const id of new Set(runs.flatMap((run) => [...run.waiting.keys()]))) {
      const reaching = runs.flatMap((run) => run.waiting.get(id) ?? [])
      waiting.set(id, {
        at: reaching[0]!.at,
        wires: union(...reaching.map((held) => held.wires)),
        // A run on its way to the Wait for All leaves what it says beside it; any other run may be at its busiest.
        beside: sum(runs.map((run) => run.waiting.get(id)?.beside ?? run.peak)),
      })
    }
    return settle({ peak: sum(runs.map((run) => run.peak)), waiting })
  }

  /** Exactly one of the runs happens. */
  const oneOf = (runs: Run[]): Run => {
    const waiting = new Map<string, Held>()
    for (const id of new Set(runs.flatMap((run) => [...run.waiting.keys()]))) {
      const reaching = runs.flatMap((run) => run.waiting.get(id) ?? [])
      waiting.set(id, {
        at: reaching[0]!.at,
        wires: union(...reaching.map((held) => held.wires)),
        beside: Math.max(...runs.map((run) => run.waiting.get(id)?.beside ?? run.peak)),
      })
    }
    return settle({ peak: Math.max(0, ...runs.map((run) => run.peak)), waiting })
  }

  /** What a Path does by going down a wire: ends at a Wait for All, or runs the Node at the end. */
  const over = (wire: FlowWire): Run =>
    wire.to.type === 'waitForAll'
      ? settle({ peak: 0, waiting: new Map([[wire.to.id, { at: wire.to, wires: new Set([wire.index]), beside: 0 }]]) })
      : from(wire.to)
  const along = (wires: FlowWire[]): Run => together(wires.map(over))

  // A Node several Paths lead to is worked out once, and counted for each of them.
  const known = new Map<string, Run>()

  /** One Path beginning the Node, and everything it goes on to begin. */
  const from = (node: ScriptNode): Run => {
    const already = known.get(node.id)
    if (already) return already

    let then: Run
    if (node.type === 'randomChoice') {
      then = oneOf(flow.exits(node).map((exit) => along(exit.wires)))
    } else if (node.type === 'repeat') {
      // A pass is over when every Path begun from Body has ended, so nothing of Body runs beside the
      // next pass or beside Done.
      const body = finish(along(flow.wiresFrom(node, BODY)))
      const done = along(flow.wiresFrom(node, DONE))
      then = { peak: Math.max(body.peak, done.peak), waiting: done.waiting }
    } else {
      then = together(flow.exits(node).map((exit) => along(exit.wires)))
    }
    // The Path that begins the Node is itself one, even when it goes on to nothing.
    const run = { peak: Math.max(1, then.peak), waiting: then.waiting }

    known.set(node.id, run)
    return run
  }

  return finish(from(flow.start)).peak
}

/**
 * What one Path, or several begun together, comes to: from the moment it
 * begins until everything it began has ended, except that it stops at each
 * Wait for All it reaches, to be carried on from once all the wires into that
 * Wait for All are part of the run.
 */
interface Run {
  /** The most Paths running at once. */
  peak: number
  /** The Wait for Alls reached and not yet carried on from, by Node id. */
  waiting: Map<string, Held>
}

/** A Wait for All that Paths of a run end at. */
interface Held {
  at: ScriptNode
  /** Which wires into it the run arrives by, as `FlowWire.index`. */
  wires: Set<number>
  /**
   * The most Paths of the run that can still be running once the Wait for All
   * carries on: those that were never on their way to it.
   */
  beside: number
}

const sum = (numbers: number[]) => numbers.reduce((total, number) => total + number, 0)
const union = (...sets: Set<number>[]) => new Set(sets.flatMap((set) => [...set]))

/** Whether any wire leads back round to a Node it can be reached from. */
function hasCycle(flow: Flow): boolean {
  const done = new Set<string>()
  const underway = new Set<string>()
  const visit = (node: ScriptNode): boolean => {
    if (done.has(node.id)) return false
    if (underway.has(node.id)) return true
    underway.add(node.id)
    const found = flow.exits(node).some((exit) => exit.wires.some((wire) => visit(wire.to)))
    underway.delete(node.id)
    done.add(node.id)
    return found
  }
  return visit(flow.start)
}
