import { definitionOf, VALUE, wiredValueKind, type FieldDefinition } from '../script/catalog'
import type { Color, NumberRange, Script, ScriptNode } from '../script/types'
import { acceptedBy, anyNumber, isColor } from './limits'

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

/**
 * The range of a Random Number, or `null` while it has none: a bound is empty
 * or not a number, or the minimum is above the maximum.
 */
export function rangeOf(node: ScriptNode): NumberRange | null {
  if (node.type !== 'randomNumber') return null
  const { min, max } = node.fields
  if (!anyNumber.fits(min) || !anyNumber.fits(max) || min > max) return null
  return { min, max }
}

/** The palette of a Random Color, or `null` while it has none to draw from: it is empty, or a swatch is not a Color. */
export function paletteOf(node: ScriptNode): Color[] | null {
  if (node.type !== 'randomColor') return null
  const { palette } = node.fields
  return Array.isArray(palette) && palette.length > 0 && palette.every(isColor) ? palette : null
}

function fieldNamed(node: ScriptNode, name: string): FieldDefinition | undefined {
  return definitionOf(node.type).fields.find((field) => field.name === name)
}

function typedIn(node: ScriptNode, name: string): unknown {
  return (node.fields as Record<string, unknown>)[name]
}

/**
 * The number the named field of a Node ends up with: the typed number, or the
 * range of the Random Number wired into the field. `null` while that is not
 * something the field accepts (`acceptedBy`), so everything that reads a
 * number field agrees on what is valid.
 */
export function numberOf(script: Script, node: ScriptNode, fieldName: string): number | NumberRange | null {
  const field = fieldNamed(node, fieldName)
  const accepts = field && acceptedBy(field)
  if (!accepts) return null
  const source = valueNodeInto(script, node, field)
  if (source) {
    const range = rangeOf(source)
    return range && accepts.fits(range.min) && accepts.fits(range.max) ? range : null
  }
  const typed = typedIn(node, fieldName)
  return accepts.fits(typed) ? typed : null
}

/**
 * The Color the named field of a Node ends up with: the typed Color, or the
 * palette of the Random Color wired into the field. `null` while it has neither.
 */
export function colorOf(script: Script, node: ScriptNode, fieldName: string): Color | Color[] | null {
  const field = fieldNamed(node, fieldName)
  if (field?.kind !== 'color') return null
  const source = valueNodeInto(script, node, field)
  if (source) return paletteOf(source)
  const typed = typedIn(node, fieldName)
  return isColor(typed) ? typed : null
}

/** Whether a Value Node is wired into the named field of a Node. */
export function isWired(script: Script, node: ScriptNode, fieldName: string): boolean {
  const field = fieldNamed(node, fieldName)
  return field !== undefined && valueNodeInto(script, node, field) !== null
}
