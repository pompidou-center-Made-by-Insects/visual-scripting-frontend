import { definitionOf, fieldsInUse, VALUE, wiredValueKind, type FieldDefinition } from './catalog'
import type { NumberRange, Script, ScriptNode, Wire } from './types'
import { acceptedBy, acceptedWhenRandom, anyNumber } from './limits'

/** What is asked of a Script here. The Value Nodes found in it are of whatever type its Nodes are. */
interface Holding<Held extends ScriptNode> {
  nodes: Held[]
  wires: Wire[]
}

/**
 * The Value Node a field of a Node draws from, or `null` when the field holds
 * a typed value. A data wire counts only if it comes from a Value Node that
 * supplies what the field accepts; the editor makes no other kind.
 */
export function valueNodeConnectedToField<Held extends ScriptNode>(
  script: Holding<Held>,
  node: ScriptNode,
  field: FieldDefinition,
): Held | null {
  const accepts = wiredValueKind(field)
  if (!accepts) return null
  for (const wire of script.wires) {
    if (wire.to.nodeId !== node.id || wire.to.input !== field.name || wire.from.output !== VALUE) continue
    const source = script.nodes.find((candidate) => candidate.id === wire.from.nodeId)
    if (source && definitionOf(source.type).supplies === accepts) return source
  }
  return null
}

/** Every Value Node the fields of a Node that are in use draw from, each with the field. */
export function connectedValueNodes<Held extends ScriptNode>(
  script: Holding<Held>,
  node: ScriptNode,
): { field: FieldDefinition; source: Held }[] {
  return fieldsInUse(node).flatMap((field) => {
    const source = valueNodeConnectedToField(script, node, field)
    return source ? [{ field, source }] : []
  })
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

function fieldNamed(node: ScriptNode, name: string): FieldDefinition | undefined {
  return definitionOf(node.type).fields.find((field) => field.name === name)
}

function typedIn(node: ScriptNode, name: string): unknown {
  return (node.fields as Record<string, unknown>)[name]
}

/**
 * The number the named field of a Node ends up with: the typed number, or the
 * range of the Random Number wired into the field. `null` while that is not
 * something the field accepts (`acceptedBy`, `acceptedWhenRandom`), so everything that reads a
 * number field agrees on what is valid.
 */
export function numberOf(script: Script, node: ScriptNode, fieldName: string): number | NumberRange | null {
  const field = fieldNamed(node, fieldName)
  const accepts = field && acceptedBy(field)
  const acceptsRandom = field && acceptedWhenRandom(field)
  if (!accepts || !acceptsRandom) return null
  const source = valueNodeConnectedToField(script, node, field)
  if (source) {
    const range = rangeOf(source)
    return range && acceptsRandom.fits(range.min) && acceptsRandom.fits(range.max) ? range : null
  }
  const typed = typedIn(node, fieldName)
  return accepts.fits(typed) ? typed : null
}

/** The least and the most a number can be: a typed one is both. What is not known, `null`, stays so. */
export function asRange(number: number | NumberRange | null): NumberRange | null {
  return typeof number === 'number' ? { min: number, max: number } : number
}
