import type { Color, Easing, NodeFields, NodeType, Target } from './types'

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
  | { kind: 'color'; name: Name; label: string }
  | { kind: 'easing'; name: Name; label: string }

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

/** The four easings a Ramp can have, as the artist reads them. */
export const easingLabels: Record<Easing, string> = {
  linear: 'Linear',
  easeIn: 'Ease in',
  easeOut: 'Ease out',
  easeInOut: 'Ease in-out',
}

// The fields every Set and Ramp is built from.
const targetField = { kind: 'target', name: 'target', label: 'Target' } as const
const levelField = (label: string) => ({ kind: 'number', name: 'value', label, min: 0, max: 255 }) as const
const colorField = { kind: 'color', name: 'value', label: 'Color' } as const
const durationField = { kind: 'seconds', name: 'duration', label: 'Seconds' } as const
const easingField = { kind: 'easing', name: 'easing', label: 'Easing' } as const

const wholeMobile: Target = { kind: 'mobile' }
const white: Color = { r: 255, g: 255, b: 255 }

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
  setMotorSpeed: {
    type: 'setMotorSpeed',
    label: 'Set Motor Speed',
    category: 'motor',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, levelField('Speed')],
    defaults: { target: wholeMobile, value: 255 },
    userManaged: true,
  },
  rampMotorSpeed: {
    type: 'rampMotorSpeed',
    label: 'Ramp Motor Speed',
    category: 'motor',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, levelField('To speed'), durationField, easingField],
    defaults: { target: wholeMobile, value: 255, duration: 1, easing: 'linear' },
    userManaged: true,
  },
  rampWhiteLevel: {
    type: 'rampWhiteLevel',
    label: 'Ramp White Level',
    category: 'light',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, levelField('To level'), durationField, easingField],
    defaults: { target: wholeMobile, value: 255, duration: 1, easing: 'linear' },
    userManaged: true,
  },
  setColor: {
    type: 'setColor',
    label: 'Set Color',
    category: 'light',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, colorField],
    defaults: { target: wholeMobile, value: white },
    userManaged: true,
  },
  rampColor: {
    type: 'rampColor',
    label: 'Ramp Color',
    category: 'light',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, { ...colorField, label: 'To color' }, durationField, easingField],
    defaults: { target: wholeMobile, value: white, duration: 1, easing: 'linear' },
    userManaged: true,
  },
  setBrightness: {
    type: 'setBrightness',
    label: 'Set Brightness',
    category: 'light',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, levelField('Brightness')],
    defaults: { target: wholeMobile, value: 255 },
    userManaged: true,
  },
  rampBrightness: {
    type: 'rampBrightness',
    label: 'Ramp Brightness',
    category: 'light',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, levelField('To brightness'), durationField, easingField],
    defaults: { target: wholeMobile, value: 255, duration: 1, easing: 'linear' },
    userManaged: true,
  },
}

export function definitionOf(type: NodeType): NodeDefinition {
  return catalog[type] as NodeDefinition
}

/** The catalog as the artist browses it: every category, each with its Nodes in catalog order. */
export function catalogByCategory(): { category: NodeCategory; definitions: NodeDefinition[] }[] {
  const categories = Object.keys(categoryLabels) as NodeCategory[]
  const definitions = Object.values(catalog) as NodeDefinition[]
  return categories.map((category) => ({ category, definitions: definitions.filter((d) => d.category === category) }))
}
