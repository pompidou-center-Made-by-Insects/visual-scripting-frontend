import { definitionOf } from './catalog'
import { jsonCopy } from './jsonCopy'
import { nextNodeId } from './operations'
import type { Position, Script, ScriptNode, Wire } from './types'

/**
 * Copy and paste, as Script model operations: copying takes a fragment out of a
 * Script as plain data, pasting adds that fragment to a Script as new Nodes.
 */

/** Copied Nodes with their field values, and the wires that run between them. */
export interface ScriptFragment {
  nodes: ScriptNode[]
  wires: Wire[]
}

/**
 * Copies the given Nodes and the wires between them. Start is left out, since
 * a Script has exactly one; so are wires to anything that was not copied.
 */
export function copyNodes(script: Script, nodeIds: readonly string[]): ScriptFragment {
  const nodes = script.nodes.filter((node) => nodeIds.includes(node.id) && definitionOf(node.type).userManaged)
  const copied = new Set(nodes.map((node) => node.id))
  const wires = script.wires.filter((wire) => copied.has(wire.from.nodeId) && copied.has(wire.to.nodeId))
  return jsonCopy({ nodes, wires })
}

/**
 * Adds a fragment's Nodes to the Script under new ids, moved by `offset`, with
 * the wires between them. Pasting an empty fragment returns the Script unchanged.
 */
export function pasteNodes(script: Script, fragment: ScriptFragment, offset: Position): Script {
  let next = script
  const newIds = new Map<string, string>()
  for (const node of fragment.nodes) {
    if (!definitionOf(node.type).userManaged) continue
    const id = nextNodeId(next)
    newIds.set(node.id, id)
    const pasted = {
      ...jsonCopy(node),
      id,
      position: { x: node.position.x + offset.x, y: node.position.y + offset.y },
    } as ScriptNode
    next = { ...next, nodes: [...next.nodes, pasted] }
  }
  if (newIds.size === 0) return script

  const wires: Wire[] = []
  for (const wire of fragment.wires) {
    const from = newIds.get(wire.from.nodeId)
    const to = newIds.get(wire.to.nodeId)
    if (from && to) wires.push({ from: { ...wire.from, nodeId: from }, to: { ...wire.to, nodeId: to } })
  }
  return { ...next, wires: [...next.wires, ...wires] }
}

/** Pastes like `pasteNodes`, with the top left corner of the group at `corner`. The Nodes keep their places in the group. */
export function pasteNodesAt(script: Script, fragment: ScriptFragment, corner: Position): Script {
  const left = Math.min(...fragment.nodes.map((node) => node.position.x))
  const top = Math.min(...fragment.nodes.map((node) => node.position.y))
  return pasteNodes(script, fragment, { x: corner.x - left, y: corner.y - top })
}
