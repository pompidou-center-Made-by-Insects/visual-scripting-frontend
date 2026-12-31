import { catalog, definitionOf, fieldsInUse, isValueNode, newFieldsOf, outputsOf, VALUE, wiredValueKind } from './catalog'
import { defaultMobileSetup } from './mobile'
import { forgetInSections } from './sections'
import type { ChoiceOption, FieldValue, NodeType, Position, Script, ScriptNode, Wire } from './types'

/**
 * Edits to a Script. Each takes a Script and returns a new one; none mutates.
 * An edit that is not allowed returns the Script it was given, unchanged, so
 * callers can compare by identity.
 */

/** A new Script: one Start, and the Mobile Setup of the Mobile as built. */
export function newScript(): Script {
  return {
    mobile: defaultMobileSetup(),
    nodes: [{ id: 'n1', type: 'start', position: { x: 80, y: 160 }, fields: {} }],
    wires: [],
  }
}

/** Adds a Node with its default fields. Start cannot be added: a Script has exactly one. */
export function addNode(script: Script, type: NodeType, position: Position): Script {
  if (!definitionOf(type).userManaged) return script
  const node = {
    id: nextNodeId(script),
    type,
    position,
    fields: newFieldsOf(type, script.mobile),
  } as ScriptNode
  return { ...script, nodes: [...script.nodes, node] }
}

/** Removes a Node and its wires. Start cannot be removed. */
export function removeNode(script: Script, nodeId: string): Script {
  const node = script.nodes.find((n) => n.id === nodeId)
  if (!node || !definitionOf(node.type).userManaged) return script
  const without = {
    ...script,
    nodes: script.nodes.filter((n) => n.id !== nodeId),
    wires: script.wires.filter((w) => w.from.nodeId !== nodeId && w.to.nodeId !== nodeId),
  }
  return forgetInSections(without, [nodeId])
}

export function moveNode(script: Script, nodeId: string, position: Position): Script {
  const node = script.nodes.find((n) => n.id === nodeId)
  if (!node || (node.position.x === position.x && node.position.y === position.y)) return script
  return { ...script, nodes: script.nodes.map((n) => (n.id === nodeId ? { ...n, position } : n)) }
}

/**
 * Sets one field of a Node. `null` empties the field.
 *
 * The options of a Random Choice are its outputs, so setting them also removes
 * the wires that left by an option that is no longer there. Setting a field that
 * puts another out of use removes the data wire into that other one.
 */
export function setField(script: Script, nodeId: string, field: string, value: FieldValue): Script {
  const node = script.nodes.find((n) => n.id === nodeId)
  const definition = node && definitionOf(node.type).fields.find((f) => f.name === field)
  if (!node || !definition) return script
  const changed = { ...node, fields: { ...node.fields, [field]: value } } as ScriptNode
  const nodes = script.nodes.map((n) => (n.id === nodeId ? changed : n))
  if (definition.kind !== 'options') {
    const inUse = new Set(fieldsInUse(changed).map((f) => f.name))
    const wires = script.wires.filter((w) => w.to.nodeId !== nodeId || inUse.has(w.to.input) || !isDataWire(script, w))
    return { ...script, nodes, wires: wires.length === script.wires.length ? script.wires : wires }
  }
  const outputs = new Set(outputsOf(changed).map((port) => port.name))
  return { ...script, nodes, wires: script.wires.filter((w) => w.from.nodeId !== nodeId || outputs.has(w.from.output)) }
}

/** A new option to add to those a Random Choice has, under an id none of them uses. Ids are `o1`, `o2`, …. */
export function newChoiceOption(options: readonly ChoiceOption[]): ChoiceOption {
  const highest = options.reduce((max, option) => {
    const n = Number(option.id.slice(1))
    return Number.isInteger(n) && n > max ? n : max
  }, 0)
  return { id: `o${highest + 1}`, weight: 1 }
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
    const field = fieldsInUse(to).find((f) => f.name === wire.to.input)
    return wire.from.output === VALUE && field !== undefined && wiredValueKind(field) === supplies
  }
  if (!outputsOf(from).some((p) => p.name === wire.from.output)) return false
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

/** A wire with one end in place and the other still to be wired to something. */
export type LooseWire = Pick<Wire, 'from'> | Pick<Wire, 'to'>

/**
 * Adds a Node at the loose end of a wire, wired on, as one edit. Where the wire
 * could go to several places on the Node, it goes to the first: the first field
 * that takes a number, or the first output. A Node it cannot be wired to is not added.
 */
export function addWiredNode(script: Script, type: NodeType, position: Position, loose: LooseWire): Script {
  const added = addNode(script, type, position)
  if (added === script) return script
  const node = added.nodes.at(-1)
  const wire = node && wiresTo(node, loose).find((candidate) => canConnect(added, candidate))
  return wire ? connect(added, wire) : script
}

/** The Node types that can be added at the loose end of a wire (`addWiredNode`), in catalog order. */
export function nodeTypesFitting(script: Script, loose: LooseWire): NodeType[] {
  const types = Object.keys(catalog) as NodeType[]
  return types.filter((type) => addWiredNode(script, type, { x: 0, y: 0 }, loose) !== script)
}

/** Every wire that would join the loose end to a port or field of the Node, allowed or not, in catalog order. */
function wiresTo(node: ScriptNode, loose: LooseWire): Wire[] {
  if ('from' in loose) {
    return [...definitionOf(node.type).inputs, ...fieldsInUse(node)].map(({ name }) => ({ from: loose.from, to: { nodeId: node.id, input: name } }))
  }
  const outputs = [...outputsOf(node).map(({ name }) => name), VALUE]
  return outputs.map((output) => ({ from: { nodeId: node.id, output }, to: loose.to }))
}

/** Whether a wire carries a value from a Value Node into a field, rather than control flow. */
export function isDataWire(script: Script, wire: Wire): boolean {
  const from = script.nodes.find((n) => n.id === wire.from.nodeId)
  return from !== undefined && isValueNode(from.type)
}

function sameEnd(a: Wire, b: Wire): boolean {
  return a.to.nodeId === b.to.nodeId && a.to.input === b.to.input
}

export function disconnect(script: Script, wire: Wire): Script {
  if (!script.wires.some((w) => sameWire(w, wire))) return script
  return { ...script, wires: script.wires.filter((w) => !sameWire(w, wire)) }
}

/** Moves the end of a wire to another input, as one edit. Not allowed where the wire could not be added (`canConnect`). */
export function moveWire(script: Script, wire: Wire, to: Wire['to']): Script {
  const moved = { from: wire.from, to }
  if (sameWire(wire, moved)) return script
  const without = disconnect(script, wire)
  // A wire the Script does not have cannot be moved.
  if (without === script) return script
  const after = connect(without, moved)
  return after === without ? script : after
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
  return nextNodeIds(script, 1)[0]!
}

/** The ids to give this many new Nodes. */
export function nextNodeIds(script: Script, count: number): string[] {
  const highest = script.nodes.reduce((max, node) => {
    const n = Number(node.id.slice(1))
    return Number.isInteger(n) && n > max ? n : max
  }, 0)
  return Array.from({ length: count }, (_, i) => `n${highest + 1 + i}`)
}
