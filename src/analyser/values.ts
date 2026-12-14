import { definitionOf, VALUE, wiredValueKind, type FieldDefinition } from '../script/catalog'
import type { Script, ScriptNode } from '../script/types'

/**
 * The Value Node a field of a Node draws from, or `null` when the field holds
 * a typed value. A data wire counts only if it comes from a Value Node that
 * supplies what the field accepts; the editor makes no other kind.
 */
export function valueNodeInto(script: Script, node: ScriptNode, field: FieldDefinition): ScriptNode | null {
  const accepts = wiredValueKind(field)
  if (!accepts) return null
  for (const wire of script.wires) {
    if (wire.to.nodeId !== node.id || wire.to.input !== field.name || wire.from.output !== VALUE) continue
    const source = script.nodes.find((candidate) => candidate.id === wire.from.nodeId)
    if (source && definitionOf(source.type).supplies === accepts) return source
  }
  return null
}

/** Whether a Node is a Value Node: it supplies values and is never run itself. */
export function isValueNode(node: ScriptNode): boolean {
  return definitionOf(node.type).supplies !== undefined
}

/** The range of a Random Number, or `null` while it has none: a bound is empty, or the minimum is above the maximum. */
export function rangeOf(node: ScriptNode): { min: number; max: number } | null {
  if (node.type !== 'randomNumber') return null
  const { min, max } = node.fields
  if (typeof min !== 'number' || typeof max !== 'number' || !(min <= max)) return null
  return { min, max }
}
