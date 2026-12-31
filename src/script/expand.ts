import { definitionOf, fieldsInUse, isValueNode, outputsOf } from './catalog'
import { expansionOf, isEffect, replaceEffect } from './effects'
import { nextNodeIds } from './operations'
import type { OrdinaryNode, Position, Script, ScriptNode, Size, Wire } from './types'

/**
 * Expanding an Effect: the edit that puts the Nodes it stands for on the
 * canvas in its place, for good (ADR 6). The Animation stays the same, since
 * the Analyser puts the same Nodes there with the same `replaceEffect`.
 */

/**
 * Replaces an Effect with the Nodes it stands for, under new ids, laid out
 * from where it was. Nothing else moves. An Effect that cannot be expanded
 * stays as it is.
 */
export function expandEffect(script: Script, nodeId: string): Script {
  const effect = script.nodes.find((node) => node.id === nodeId)
  if (!effect || !isEffect(effect)) return script
  const expansion = expansionOf(script, effect)
  if (!expansion.ok) return script

  const { arrangement } = expansion
  const nodes = arrangeLeftToRight(arrangement.nodes, arrangement.wires, effect.position)
  const newIds = nextNodeIds(script, nodes.length)
  const ids = new Map(nodes.map((node, i) => [node.id, newIds[i]!]))
  return replaceEffect(script, effect, { ...arrangement, nodes }, (name) => ids.get(name)!)
}

/** The width of a Node on the canvas. */
const nodeWidth = 180
/** How far apart columns are, with room for wires to bend. */
const columnWidth = nodeWidth + 80
/** The room left between a Node and the one beneath it. */
const rowGap = 40

/**
 * Lays Nodes out in columns, with the top left one at `corner`. Every Node is
 * to the right of all that lead to it, and those of a column are beneath one
 * another in the order given. The wires must not form a cycle.
 *
 * A Value Node goes one column before the first Node it feeds, beneath the
 * others there. A column that a Path passes over, on its way between Nodes on
 * either side, starts lower, so that the wire is not hidden behind its Nodes.
 */
export function arrangeLeftToRight(nodes: readonly OrdinaryNode[], wires: readonly Wire[], corner: Position): OrdinaryNode[] {
  const valueNodes = nodes.filter((node) => isValueNode(node.type))
  const steps = nodes.filter((node) => !valueNodes.includes(node))
  const byId = new Map(steps.map((node) => [node.id, node]))
  const paths = wires.filter((wire) => byId.has(wire.from.nodeId) && byId.has(wire.to.nodeId))

  const columns = new Map(steps.map((node) => [node.id, 0]))
  // Each round settles the Nodes one wire further along, and no way is longer than there are Nodes.
  for (let round = 1; round < steps.length; round++) {
    for (const { from, to } of paths) {
      columns.set(to.nodeId, Math.max(columns.get(to.nodeId)!, columns.get(from.nodeId)! + 1))
    }
  }
  for (const { id } of valueNodes) {
    const fed = wires.filter((wire) => wire.from.nodeId === id).map((wire) => columns.get(wire.to.nodeId) ?? 0)
    columns.set(id, fed.length > 0 ? Math.min(...fed) - 1 : 0)
  }
  const first = Math.min(...columns.values())

  /** How far down each column is filled. */
  const filled = new Map<number, number>()
  for (const { from, to } of paths) {
    const height = Math.max(heightOf(byId.get(from.nodeId)!), heightOf(byId.get(to.nodeId)!)) + rowGap
    for (let column = columns.get(from.nodeId)! + 1; column < columns.get(to.nodeId)!; column++) {
      filled.set(column, Math.max(filled.get(column) ?? 0, height))
    }
  }
  const positions = new Map<string, Position>()
  for (const node of [...steps, ...valueNodes]) {
    const column = columns.get(node.id)!
    const top = filled.get(column) ?? 0
    positions.set(node.id, { x: corner.x + (column - first) * columnWidth, y: corner.y + top })
    filled.set(column, top + heightOf(node) + rowGap)
  }
  return nodes.map((node) => ({ ...node, position: positions.get(node.id)! }))
}

/** About how large a Node is on the canvas, for one that is not there yet. */
export function estimatedSizeOf(node: ScriptNode): Size {
  return { width: nodeWidth, height: heightOf(node) }
}

/** About how tall a Node is on the canvas: never less than it is, so that Nodes do not overlap. */
function heightOf(node: ScriptNode): number {
  const sockets = definitionOf(node.type).inputs.length + (isValueNode(node.type) ? 1 : outputsOf(node).length)
  const options = node.type === 'randomChoice' ? node.fields.options.length : 0
  return 60 + 36 * (sockets + options) + 54 * fieldsInUse(node).length
}
