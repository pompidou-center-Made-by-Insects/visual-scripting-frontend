import { definitionOf, VALUE, wiredValueKind } from './catalog'
import { pieceMobileSetup } from './mobile'
import type { FieldValue, NodeType, Position, Script, ScriptNode, Wire } from './types'

/**
 * Edits to a Script. Each takes a Script and returns a new one; none mutates.
 * An edit that is not allowed returns the Script it was given, unchanged, so
 * callers can compare by identity.
 */

/** A new Script: one Start, and this piece's Mobile Setup. */
export function newScript(): Script {
  return {
    mobile: pieceMobileSetup(),
    nodes: [{ id: 'n1', type: 'start', position: { x: 80, y: 160 }, fields: {} }],
    wires: [],
  }
}

/** Adds a Node with its default fields. Start cannot be added: a Script has exactly one. */
export function addNode(script: Script, type: NodeType, position: Position): Script {
  const definition = definitionOf(type)
  if (!definition.userManaged) return script
  const node = {
    id: nextNodeId(script),
    type,
    position,
    fields: structuredCloneOf(definition.defaults),
  } as ScriptNode
  return { ...script, nodes: [...script.nodes, node] }
}

/** Removes a Node and its wires. Start cannot be removed. */
export function removeNode(script: Script, nodeId: string): Script {
  const node = script.nodes.find((n) => n.id === nodeId)
  if (!node || !definitionOf(node.type).userManaged) return script
  return {
    ...script,
    nodes: script.nodes.filter((n) => n.id !== nodeId),
    wires: script.wires.filter((w) => w.from.nodeId !== nodeId && w.to.nodeId !== nodeId),
  }
}

export function moveNode(script: Script, nodeId: string, position: Position): Script {
  const node = script.nodes.find((n) => n.id === nodeId)
  if (!node || (node.position.x === position.x && node.position.y === position.y)) return script
  return { ...script, nodes: script.nodes.map((n) => (n.id === nodeId ? { ...n, position } : n)) }
}

/** Sets one field of a Node. `null` empties the field. */
export function setField(script: Script, nodeId: string, field: string, value: FieldValue): Script {
  const node = script.nodes.find((n) => n.id === nodeId)
  if (!node || !definitionOf(node.type).fields.some((f) => f.name === field)) return script
  return {
    ...script,
    nodes: script.nodes.map((n) =>
      n.id === nodeId ? ({ ...n, fields: { ...n.fields, [field]: value } } as ScriptNode) : n,
    ),
  }
}

/**
 * Whether a wire may be added. Rules about what may be wired to what belong here.
 *
 * A data wire runs from a Value Node to a field that accepts what it supplies;
 * a control-flow wire from a control-flow output to a control-flow input. The
 * two never join: a Value Node has no control-flow ports, and a field is not one.
 */
export function canConnect(script: Script, wire: Wire): boolean {
  const from = script.nodes.find((n) => n.id === wire.from.nodeId)
  const to = script.nodes.find((n) => n.id === wire.to.nodeId)
  if (!from || !to || from.id === to.id) return false
  if (script.wires.some((w) => sameWire(w, wire))) return false
  const supplies = definitionOf(from.type).supplies
  if (supplies) {
    const field = definitionOf(to.type).fields.find((f) => f.name === wire.to.input)
    return wire.from.output === VALUE && field !== undefined && wiredValueKind(field) === supplies
  }
  if (!definitionOf(from.type).outputs.some((p) => p.name === wire.from.output)) return false
  if (!definitionOf(to.type).inputs.some((p) => p.name === wire.to.input)) return false
  // The graph stays acyclic: no wire may lead back to a Node that already leads here.
  return !leadsTo(script, to.id, from.id)
}

/** Whether following wires forward from `fromId` arrives at `toId`. */
function leadsTo(script: Script, fromId: string, toId: string): boolean {
  const seen = new Set([fromId])
  const pending = [fromId]
  for (const id of pending) {
    if (id === toId) return true
    for (const wire of script.wires) {
      if (wire.from.nodeId !== id || seen.has(wire.to.nodeId)) continue
      seen.add(wire.to.nodeId)
      pending.push(wire.to.nodeId)
    }
  }
  return false
}

/** Adds a wire. A field draws from one Value Node, so a data wire takes the place of one already into its field. */
export function connect(script: Script, wire: Wire): Script {
  if (!canConnect(script, wire)) return script
  const kept = isDataWire(script, wire)
    ? script.wires.filter((w) => !(isDataWire(script, w) && sameEnd(w, wire)))
    : script.wires
  return { ...script, wires: [...kept, wire] }
}

/** Whether a wire carries a value from a Value Node into a field, rather than control flow. */
export function isDataWire(script: Script, wire: Wire): boolean {
  const from = script.nodes.find((n) => n.id === wire.from.nodeId)
  return from !== undefined && definitionOf(from.type).supplies !== undefined
}

function sameEnd(a: Wire, b: Wire): boolean {
  return a.to.nodeId === b.to.nodeId && a.to.input === b.to.input
}

export function disconnect(script: Script, wire: Wire): Script {
  if (!script.wires.some((w) => sameWire(w, wire))) return script
  return { ...script, wires: script.wires.filter((w) => !sameWire(w, wire)) }
}

export function sameWire(a: Wire, b: Wire): boolean {
  return (
    a.from.nodeId === b.from.nodeId &&
    a.from.output === b.from.output &&
    a.to.nodeId === b.to.nodeId &&
    a.to.input === b.to.input
  )
}

/** Ids are `n1`, `n2`, …: the next one is past the highest in use. */
export function nextNodeId(script: Script): string {
  const highest = script.nodes.reduce((max, node) => {
    const n = Number(node.id.slice(1))
    return Number.isInteger(n) && n > max ? n : max
  }, 0)
  return `n${highest + 1}`
}

/** Fields are plain JSON data, so a JSON round trip is a faithful deep copy. */
function structuredCloneOf<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
