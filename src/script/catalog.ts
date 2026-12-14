import type { Color, Easing, NodeFields, NodeType, NumberRange, ScriptNode, Target } from './types'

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
  /** An on/off option. */
  | { kind: 'toggle'; name: Name; label: string }
  /** A bound of a Random Number: any number, since what it may be depends on the fields it is wired into. */
  | { kind: 'bound'; name: Name; label: string }
  /** The swatches of a Random Color. */
  | { kind: 'palette'; name: Name; label: string }
  /** The options of a Random Choice, each with its weight. Every option is also an output of the Node. */
  | { kind: 'options'; name: Name; label: string }

/** What a data wire carries. */
export type ValueKind = 'number' | 'color'

/**
 * The kind of value a field accepts from a Value Node over a data wire, or
 * `null` for a field that can only be typed. Every number, duration and Color
 * field of a Node that acts can be wired.
 */
export function wiredValueKind(field: FieldDefinition): ValueKind | null {
  switch (field.kind) {
    case 'number':
    case 'seconds':
      return 'number'
    case 'color':
      return 'color'
    default:
      return null
  }
}

export interface NodeDefinition<T extends NodeType = NodeType> {
  type: T
  label: string
  category: NodeCategory
  /** Control-flow inputs: a Path arriving here begins the Node. */
  inputs: PortDefinition[]
  /**
   * Control-flow outputs: fired when the Node finishes. A Random Choice has
   * one per option instead, so ask `outputsOf` for the outputs of a Node.
   */
  outputs: PortDefinition[]
  /**
   * Set on a Value Node: what its one data output, named `VALUE`, supplies.
   * A Value Node has no control-flow ports. It never runs; the Nodes it is
   * wired into each draw from it when they do.
   */
  supplies?: ValueKind
  fields: FieldDefinition<keyof NodeFields[T] & string>[]
  /** The fields of a freshly added Node. */
  defaults: NodeFields[T]
  /** False for Start: every Script has exactly one, which cannot be added, deleted or duplicated. */
  userManaged: boolean
}

/** The control-flow port names shared by ordinary Nodes. */
export const IN = 'in'
export const NEXT = 'next'
/** The data output of every Value Node. */
export const VALUE = 'value'
/** The two control-flow outputs of a Repeat: Body begins every pass, Done begins once the count is reached. */
export const BODY = 'body'
export const DONE = 'done'

/**
 * What a Repeat count may be: at least one pass, since a Repeat begins by
 * firing Body, and at most what fits in one byte on the board.
 */
export const repeatCountLimits: NumberRange = { min: 1, max: 255 }

/** What the weight of a Random Choice option may be: a whole number in this range. */
export const weightLimits: NumberRange = { min: 1, max: 255 }

/** What Motor Speed, White Level, Brightness and each channel of a Color may be: a whole number in this range. */
export const levelLimits: NumberRange = { min: 0, max: 255 }

/** The four easings a Ramp can have, as the artist reads them. */
export const easingLabels: Record<Easing, string> = {
  linear: 'Linear',
  easeIn: 'Ease in',
  easeOut: 'Ease out',
  easeInOut: 'Ease in-out',
}

// The fields every Set and Ramp is built from.
const targetField = { kind: 'target', name: 'target', label: 'Target' } as const
const levelField = (label: string) => ({ kind: 'number', name: 'value', label, ...levelLimits }) as const
const colorField = { kind: 'color', name: 'value', label: 'Color' } as const
const durationField = { kind: 'seconds', name: 'duration', label: 'Seconds' } as const
const easingField = { kind: 'easing', name: 'easing', label: 'Easing' } as const
const perCocoonField = { kind: 'toggle', name: 'perCocoon', label: 'Vary per Cocoon' } as const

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
    fields: [durationField],
    defaults: { duration: 1 },
    userManaged: true,
  },
  randomChoice: {
    type: 'randomChoice',
    label: 'Random Choice',
    category: 'flow',
    inputs: [{ name: IN }],
    // One output per option: see `outputsOf`.
    outputs: [],
    fields: [{ kind: 'options', name: 'options', label: 'Weights' }],
    defaults: {
      options: [
        { id: 'o1', weight: 1 },
        { id: 'o2', weight: 1 },
      ],
    },
    userManaged: true,
  },
  repeat: {
    type: 'repeat',
    label: 'Repeat',
    category: 'flow',
    inputs: [{ name: IN }],
    outputs: [
      { name: BODY, label: 'Body' },
      { name: DONE, label: 'Done' },
    ],
    fields: [{ kind: 'number', name: 'count', label: 'Count', ...repeatCountLimits }],
    defaults: { count: 2 },
    userManaged: true,
  },
  waitForAll: {
    type: 'waitForAll',
    label: 'Wait for All',
    category: 'flow',
    // The one input takes several wires: the Node waits for a Path from each.
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [],
    defaults: {},
    userManaged: true,
  },
  setWhiteLevel: {
    type: 'setWhiteLevel',
    label: 'Set White Level',
    category: 'light',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, levelField('Level'), perCocoonField],
    defaults: { target: wholeMobile, value: 255, perCocoon: false },
    userManaged: true,
  },
  setMotorSpeed: {
    type: 'setMotorSpeed',
    label: 'Set Motor Speed',
    category: 'motor',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, levelField('Speed'), perCocoonField],
    defaults: { target: wholeMobile, value: 255, perCocoon: false },
    userManaged: true,
  },
  rampMotorSpeed: {
    type: 'rampMotorSpeed',
    label: 'Ramp Motor Speed',
    category: 'motor',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, levelField('To speed'), perCocoonField, durationField, easingField],
    defaults: { target: wholeMobile, value: 255, perCocoon: false, duration: 1, easing: 'linear' },
    userManaged: true,
  },
  rampWhiteLevel: {
    type: 'rampWhiteLevel',
    label: 'Ramp White Level',
    category: 'light',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, levelField('To level'), perCocoonField, durationField, easingField],
    defaults: { target: wholeMobile, value: 255, perCocoon: false, duration: 1, easing: 'linear' },
    userManaged: true,
  },
  setColor: {
    type: 'setColor',
    label: 'Set Color',
    category: 'light',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, colorField, perCocoonField],
    defaults: { target: wholeMobile, value: white, perCocoon: false },
    userManaged: true,
  },
  rampColor: {
    type: 'rampColor',
    label: 'Ramp Color',
    category: 'light',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, { ...colorField, label: 'To color' }, perCocoonField, durationField, easingField],
    defaults: { target: wholeMobile, value: white, perCocoon: false, duration: 1, easing: 'linear' },
    userManaged: true,
  },
  setBrightness: {
    type: 'setBrightness',
    label: 'Set Brightness',
    category: 'light',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, levelField('Brightness'), perCocoonField],
    defaults: { target: wholeMobile, value: 255, perCocoon: false },
    userManaged: true,
  },
  rampBrightness: {
    type: 'rampBrightness',
    label: 'Ramp Brightness',
    category: 'light',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, levelField('To brightness'), perCocoonField, durationField, easingField],
    defaults: { target: wholeMobile, value: 255, perCocoon: false, duration: 1, easing: 'linear' },
    userManaged: true,
  },
  randomNumber: {
    type: 'randomNumber',
    label: 'Random Number',
    category: 'values',
    inputs: [],
    outputs: [],
    supplies: 'number',
    fields: [
      { kind: 'bound', name: 'min', label: 'Minimum' },
      { kind: 'bound', name: 'max', label: 'Maximum' },
    ],
    defaults: { min: 0, max: 255 },
    userManaged: true,
  },
  randomColor: {
    type: 'randomColor',
    label: 'Random Color',
    category: 'values',
    inputs: [],
    outputs: [],
    supplies: 'color',
    fields: [{ kind: 'palette', name: 'palette', label: 'Palette' }],
    defaults: {
      palette: [
        { r: 255, g: 0, b: 0 },
        { r: 0, g: 0, b: 255 },
      ],
    },
    userManaged: true,
  },
}

export function definitionOf(type: NodeType): NodeDefinition {
  return catalog[type] as NodeDefinition
}

/**
 * The control-flow outputs of a Node. They are the ones its catalog definition
 * lists, except on a Random Choice, which has one output per option, named by
 * the option's id.
 */
export function outputsOf(node: ScriptNode): PortDefinition[] {
  if (node.type === 'randomChoice') {
    return node.fields.options.map((option, index) => ({ name: option.id, label: optionLabel(index) }))
  }
  return definitionOf(node.type).outputs
}

/** What the artist calls an option of a Random Choice: by its place, counted from 1. */
export function optionLabel(index: number): string {
  return `Option ${index + 1}`
}

/** The catalog as the artist browses it: every category, each with its Nodes in catalog order. */
export function catalogByCategory(): { category: NodeCategory; definitions: NodeDefinition[] }[] {
  const categories = Object.keys(categoryLabels) as NodeCategory[]
  const definitions = Object.values(catalog) as NodeDefinition[]
  return categories.map((category) => ({ category, definitions: definitions.filter((d) => d.category === category) }))
}
