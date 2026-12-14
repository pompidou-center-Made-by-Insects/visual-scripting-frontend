import type { NodeFields, NodeType } from './types'

/**
 * The Node catalog: what each Node type is called, where it is found, which
 * ports it has and which fields the artist fills in. The canvas renders every
 * Node from its definition here, so a new Node type needs no canvas code
 * unless it needs a new kind of field.
 */

export type NodeCategory = 'flow' | 'motor' | 'light' | 'values'

export const categoryLabels: Record<NodeCategory, string> = {
  flow: 'Flow',
  motor: 'Motor',
  light: 'Light',
  values: 'Values',
}

export interface PortDefinition {
  /** The name wires refer to. */
  name: string
  /** Shown beside the socket; leave out for a Node with one obvious port. */
  label?: string
}

export type FieldDefinition<Name extends string = string> =
  | { kind: 'target'; name: Name; label: string }
  | { kind: 'number'; name: Name; label: string; min: number; max: number }
  | { kind: 'seconds'; name: Name; label: string }

export interface NodeDefinition<T extends NodeType = NodeType> {
  type: T
  label: string
  category: NodeCategory
  /** Control-flow inputs: a Path arriving here begins the Node. */
  inputs: PortDefinition[]
  /** Control-flow outputs: fired when the Node finishes. */
  outputs: PortDefinition[]
  fields: FieldDefinition<keyof NodeFields[T] & string>[]
  /** The fields of a freshly added Node. */
  defaults: NodeFields[T]
  /** False for Start: every Script has exactly one, which cannot be added, deleted or duplicated. */
  userManaged: boolean
}

/** The control-flow port names shared by ordinary Nodes. */
export const IN = 'in'
export const NEXT = 'next'

export const catalog: { [T in NodeType]: NodeDefinition<T> } = {
  start: {
    type: 'start',
    label: 'Start',
    category: 'flow',
    inputs: [],
    outputs: [{ name: NEXT }],
    fields: [],
    defaults: {},
    userManaged: false,
  },
  wait: {
    type: 'wait',
    label: 'Wait',
    category: 'flow',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [{ kind: 'seconds', name: 'duration', label: 'Seconds' }],
    defaults: { duration: 1 },
    userManaged: true,
  },
  setWhiteLevel: {
    type: 'setWhiteLevel',
    label: 'Set White Level',
    category: 'light',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [
      { kind: 'target', name: 'target', label: 'Target' },
      { kind: 'number', name: 'value', label: 'Level', min: 0, max: 255 },
    ],
    defaults: { target: { kind: 'mobile' }, value: 255 },
    userManaged: true,
  },
}

export function definitionOf(type: NodeType): NodeDefinition {
  return catalog[type] as NodeDefinition
}

/** The catalog as the artist browses it: by category, in catalog order. */
export function catalogByCategory(): { category: NodeCategory; definitions: NodeDefinition[] }[] {
  const categories = Object.keys(categoryLabels) as NodeCategory[]
  const definitions = Object.values(catalog) as NodeDefinition[]
  return categories
    .map((category) => ({ category, definitions: definitions.filter((d) => d.category === category) }))
    .filter((group) => group.definitions.length > 0)
}
