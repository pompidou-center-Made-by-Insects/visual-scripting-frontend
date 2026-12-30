import type { ScriptNode } from '../script/types'
import type { Flow, FlowWire } from './flow'

/** Which Nodes of a Script can be running at the same time, on parallel Paths. */
export interface Parallel {
  /**
   * Whether the two Nodes may be running at the same time. A Node may run
   * alongside itself, when parallel Paths both lead to it.
   */
  together(a: ScriptNode, b: ScriptNode): boolean
}

/**
 * Works out which Nodes can run at the same time, from the flow alone: no
 * durations are compared, so two Nodes on parallel Paths count as running
 * together however long the Nodes before them take.
 *
 * A Path is somewhere at every moment: running a Node, or waiting at a Wait
 * for All. The answer is built up from the places Paths can be at once:
 *
 * - the wires a Node begins together put Paths in several places at once;
 * - when a Path can be in one place while another Path runs a Node, it can
 *   still be there when that Node finishes and begins what follows it;
 * - a Wait for All begins what follows it only when a Path waits on every wire
 *   into it, so a Path can be somewhere alongside what follows only if it can
 *   be there alongside every one of those waiting Paths. The Paths it joins
 *   cannot: each is itself one of the Paths waiting.
 *
 * A Repeat is alongside whatever its Body is alongside, for all its passes,
 * but its Body is not alongside the Repeat itself, so nothing in a pass is
 * taken to run with the next pass or with Done.
 *
 * It errs towards saying "together": every two Paths that can really be in
 * two places at once are found, and some that cannot may be too (two Nodes
 * that each run alongside a third are not always alongside each other).
 */
export function parallelIn(flow: Flow): Parallel {
  // --- The places a Path can be ---
  // Running a Node, or waiting at a Wait for All having arrived by one of the wires into it.
  const placeOfNode = new Map<string, number>()
  const placeOfArrival = new Map<number, number>()
  let places = 0
  for (const node of flow.nodes) {
    if (node.type === 'waitForAll') flow.wiresInto(node).forEach((wire) => placeOfArrival.set(wire.index, places++))
    else placeOfNode.set(node.id, places++)
  }
  const arrivesAt = (wire: FlowWire): number => placeOfArrival.get(wire.index) ?? placeOfNode.get(wire.to.id)!

  // --- What moves Paths on ---
  /** Paths in all of `ends` are replaced by Paths in each of `begins`. */
  interface Step {
    ends: number[]
    begins: number[]
  }
  const steps: Step[] = []
  for (const node of flow.nodes) {
    // A Wait for All ends the Paths waiting on every wire into it, all at once. Any other Node ends the Path running it.
    const ends =
      node.type === 'waitForAll'
        ? flow.wiresInto(node).map((wire) => placeOfArrival.get(wire.index)!)
        : [placeOfNode.get(node.id)!]
    // Each exit is a step of its own: a Random Choice takes one of them, and a Repeat takes Body
    // and Done at different times, so what one exit begins is not begun together with another's.
    for (const exit of flow.exits(node)) {
      if (exit.wires.length > 0) steps.push({ ends, begins: exit.wires.map(arrivesAt) })
    }
  }

  // --- Which two places can hold a Path at once ---
  const atOnce = new Uint8Array(places * places)
  const canBe = (a: number, b: number) => atOnce[a * places + b] === 1
  const note = (a: number, b: number) => {
    atOnce[a * places + b] = 1
    atOnce[b * places + a] = 1
  }

  // Everything begun together runs together. Two wires to the same place put two Paths there.
  for (const { begins } of steps) {
    begins.forEach((one, i) => begins.slice(i + 1).forEach((other) => note(one, other)))
  }
  // A Path that can be somewhere alongside everything a step ends can be there alongside what it begins.
  for (let changed = true; changed; ) {
    changed = false
    for (const step of steps) {
      for (let place = 0; place < places; place++) {
        if (!step.ends.every((end) => canBe(place, end))) continue
        for (const begun of step.begins) {
          if (canBe(place, begun)) continue
          note(place, begun)
          changed = true
        }
      }
    }
  }

  return {
    together(a, b) {
      const one = placeOfNode.get(a.id)
      const other = placeOfNode.get(b.id)
      return one !== undefined && other !== undefined && canBe(one, other)
    },
  }
}
