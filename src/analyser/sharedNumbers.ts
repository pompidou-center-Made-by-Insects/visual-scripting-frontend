import { BODY, definitionOf, NEXT } from '../script/catalog'
import type { NumberRange, Script, ScriptNode } from '../script/types'
import type { Flow } from './flow'
import { rangeOf, valueNodeInto } from './values'

/**
 * A shared number: what a Random Number that does not vary per use gives to
 * every Node wired to it. The Mobile keeps it in a slot, and a `draw` step in
 * the Animation puts a new number there.
 */
export interface SharedNumber {
  /** Which slot holds it, numbered from 0. */
  slot: number
  range: NumberRange
  /** The Mobile draws in steps this size from the minimum: whole numbers if any field reading it needs one. */
  step: 1 | 0.5
}

/** Which shared numbers a Script uses, and where the Animation has to draw them. */
export interface SharedNumbers {
  /** The shared number the named field of a Node reads, or `null` when it is typed, varies per use, or has no range yet. */
  readBy(node: ScriptNode, fieldName: string): SharedNumber | null
  /** The shared numbers to draw when a Node fires the given output, before anything wired to it begins. */
  drawnAt(node: ScriptNode, output: string): SharedNumber[]
}

/**
 * A shared number is drawn again when the Animation restarts, and at the start
 * of every pass of a Repeat with a Node in its Body that reads it (ADR 5). So
 * it is drawn after Start and at the start of a Body, but only where a Node
 * can read it before some deeper Body draws it again.
 *
 * Every Node that reads one is reached from Start either without entering a
 * Body or through one, so a slot is never read before it is drawn.
 */
export function sharedNumbersOf(script: Script, flow: Flow): SharedNumbers {
  const numbers = new Map<string, SharedNumber>()
  const sourcesOf = (node: ScriptNode) =>
    definitionOf(node.type).fields.flatMap((field) => {
      const source = valueNodeInto(script, node, field)
      return source ? [{ field, source }] : []
    })

  for (const node of flow.nodes) {
    for (const { field, source } of sourcesOf(node)) {
      const range = rangeOf(source)
      if (source.type !== 'randomNumber' || source.fields.varyPerUse || !range) continue
      const number = numbers.get(source.id) ?? { slot: numbers.size, range, step: 0.5 }
      numbers.set(source.id, field.kind === 'seconds' ? number : { ...number, step: 1 })
    }
  }

  return {
    readBy: (node, fieldName) => {
      const read = sourcesOf(node).find(({ field }) => field.name === fieldName)
      return (read && numbers.get(read.source.id)) ?? null
    },
    drawnAt: (node, output) => {
      const begins = (node.type === 'start' && output === NEXT) || (node.type === 'repeat' && output === BODY)
      if (!begins) return []
      const read = new Set(
        nodesBeforeADeeperBody(flow, node, output).flatMap((reached) => sourcesOf(reached).map(({ source }) => source.id)),
      )
      return [...numbers].filter(([id]) => read.has(id)).map(([, number]) => number)
    },
  }
}

/** The Nodes that Paths leaving by the given output can reach without entering the Body of a Repeat on the way. */
function nodesBeforeADeeperBody(flow: Flow, from: ScriptNode, output: string): ScriptNode[] {
  const reached = new Set(flow.wiresFrom(from, output).map((wire) => wire.to))
  // A Set goes on to visit what is added to it on the way.
  for (const node of reached) {
    for (const exit of flow.exits(node)) {
      if (node.type === 'repeat' && exit.output === BODY) continue
      for (const wire of exit.wires) reached.add(wire.to)
    }
  }
  return [...reached]
}
