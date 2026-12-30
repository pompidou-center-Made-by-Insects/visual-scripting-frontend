import { jsonCopy } from './jsonCopy'
import type { CocoonProperty, Direction, Easing, FieldValue, MobileSetup, NodeFields, NodeType, NumberRange, Script, ScriptNode, Target } from './types'

/**
 * The Node catalog: what each Node type is called, where it is found, which
 * ports it has and which fields the artist fills in. The canvas renders every
 * Node from its definition here, so a new Node type needs no canvas code
 * unless it needs a new kind of field.
 */

export type NodeCategory = 'flow' | 'motor' | 'light' | 'values' | 'effects'

export const categoryLabels: Record<NodeCategory, string> = {
  flow: 'Flow',
  motor: 'Motor',
  light: 'Light',
  values: 'Values',
  effects: 'Effects',
}

export interface PortDefinition {
  /** The name wires refer to. */
  name: string
  /** Shown beside the socket; leave out for a Node with one obvious port. */
  label?: string
}

export type FieldDefinition<Name extends string = string> = FieldShape<Name> & {
  /**
   * When the field is shown, as a condition on the Node's other fields and the
   * data wires into them. Left out, the field is always shown. A hidden field
   * keeps its value, is validated and is exported like any other; only the
   * canvas leaves it out, by reading a Node's fields with `fieldsOf`. A
   * condition sees whether a field is wired, so it need never hide one that is.
   */
  shownWhen?: (node: FieldView) => boolean
  /** Set on a number or seconds field no Random Number may be wired into, because an Effect calculates with it. */
  typedOnly?: true
  /**
   * When the field is in use, as a condition on the Node's other fields. Left
   * out, the field is always in use. One that is not keeps its value and is
   * otherwise as if it were not there: not shown, not checked, not exported,
   * and with nothing wired into it. Read the fields in use with `fieldsInUse`.
   */
  usedWhen?: (fields: FieldView['fields']) => boolean
}

/** What a field's `shownWhen` condition sees of its Node. */
export interface FieldView {
  /** The Node's fields, by name. */
  fields: Readonly<Record<string, FieldValue>>
  /** Whether a Value Node is wired into the named field. */
  wired(field: string): boolean
}

type FieldShape<Name extends string> =
  | { kind: 'target'; name: Name; label: string }
  | ({ kind: 'number'; name: Name; label: string } & NumberRange)
  | { kind: 'seconds'; name: Name; label: string }
  | { kind: 'easing'; name: Name; label: string }
  /** One of a few names, listed in `labels` with how the artist reads each. Left out of a Node, it is the catalog default. */
  | { kind: 'choice'; name: Name; label: string; labels: Readonly<Record<string, string>> }
  | { kind: 'direction'; name: Name; label: string }
  /** An on/off option. */
  | { kind: 'toggle'; name: Name; label: string }
  /** A bound of a Random Number: any number, since what it may be depends on the fields it is wired into. */
  | { kind: 'bound'; name: Name; label: string }
  /** The places of an Effect: a list of Targets, in the order the artist gives them. */
  | { kind: 'places'; name: Name; label: string }
  /** The options of a Random Choice, each with its weight. Every option is also an output of the Node. */
  | { kind: 'options'; name: Name; label: string }

/** What a data wire carries: only numbers. */
export type ValueKind = 'number'

/**
 * The kind of value a field accepts from a Value Node over a data wire, or
 * `null` for a field that can only be typed. Every number and duration
 * field of a Node that acts can be wired, unless it is `typedOnly`.
 */
export function wiredValueKind(field: FieldDefinition): ValueKind | null {
  if (field.typedOnly) return null
  switch (field.kind) {
    case 'number':
    case 'seconds':
      return 'number'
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
   * wired into each take a number from it when they do.
   */
  supplies?: ValueKind
  fields: FieldDefinition<keyof NodeFields[T] & string>[]
  /** The fields of a freshly added Node: read them with `newFieldsOf`. */
  defaults: NodeFields[T]
  /** Those fields of a freshly added Node that depend on the Mobile Setup, in place of the ones in `defaults`. */
  defaultsFor?: (mobile: MobileSetup) => Partial<NodeFields[T]>
  /** False for Start: every Script has exactly one, which cannot be added, deleted or duplicated. */
  userManaged: boolean
}

/** The control-flow port names shared by ordinary Nodes. */
export const IN = 'in'
export const NEXT = 'next'
/** The data output of every Value Node. */
export const VALUE = 'value'
/** The two control-flow outputs of a Repeat: Body begins every pass, Done begins once the last has ended. */
export const BODY = 'body'
export const DONE = 'done'

/**
 * What a Repeat count may be: at least one pass, since a Repeat begins by
 * firing Body, and at most what fits in one byte on the board.
 */
export const repeatCountLimits: NumberRange = { min: 1, max: 255 }

/** What the weight of a Random Choice option may be: a whole number in this range. */
export const weightLimits: NumberRange = { min: 1, max: 255 }

/** What Motor Speed and Brightness may be: a whole number in this range. */
export const levelLimits: NumberRange = { min: 0, max: 255 }

/** The four easings a Set or a Change can have, as the artist reads them. */
export const easingLabels: Record<Easing, string> = {
  linear: 'Linear',
  easeIn: 'Ease in',
  easeOut: 'Ease out',
  easeInOut: 'Ease in-out',
}

/** The properties of a Cocoon, as the artist reads them. */
export const propertyLabels: Record<CocoonProperty, string> = {
  brightness: 'Brightness',
  motorSpeed: 'Motor Speed',
}

/** The two ways a Change can go, as the artist reads them. */
export const directionLabels: Record<Direction, string> = {
  up: 'Up',
  down: 'Down',
}

// The fields every Set and Change is built from, and the Wait's duration.
const targetField = { kind: 'target', name: 'target', label: 'Target' } as const
const levelField = (label: string) => ({ kind: 'number', name: 'value', label, ...levelLimits }) as const
const directionField = { kind: 'direction', name: 'direction', label: 'Direction' } as const
/** How far a Change moves a level: the direction says which way, so it is never negative. */
const amountField = { kind: 'number', name: 'amount', label: 'Amount', ...levelLimits } as const
const secondsField = (label: string) => ({ kind: 'seconds', name: 'duration', label }) as const
const durationField = secondsField('Seconds')
/** A Set's or a Change's duration reads as "over this many seconds"; 0 is instant. */
const overField = secondsField('Over seconds')
/** Easing makes a difference only to a Set or a Change that takes time, so it is shown only while the duration is not 0 or is wired. */
const easingField = {
  kind: 'easing',
  name: 'easing',
  label: 'Easing',
  shownWhen: ({ fields, wired }: FieldView) => wired('duration') || fields.duration !== 0,
} as const

const wholeMobile: Target = { kind: 'mobile' }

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
    fields: [
      {
        kind: 'choice',
        name: 'runsFor',
        label: 'Runs for',
        labels: { times: 'A number of times', seconds: 'Some seconds' },
      },
      {
        kind: 'number',
        name: 'count',
        label: 'Count',
        ...repeatCountLimits,
        usedWhen: ({ runsFor }) => runsFor !== 'seconds',
      },
      { kind: 'seconds', name: 'seconds', label: 'Seconds', usedWhen: ({ runsFor }) => runsFor === 'seconds' },
    ],
    defaults: { runsFor: 'times', count: 2, seconds: 5 },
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
  setMotorSpeed: {
    type: 'setMotorSpeed',
    label: 'Set Motor Speed',
    category: 'motor',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, levelField('Speed'), overField, easingField],
    defaults: { target: wholeMobile, value: 255, duration: 0, easing: 'linear' },
    userManaged: true,
  },
  changeMotorSpeed: {
    type: 'changeMotorSpeed',
    label: 'Change Motor Speed',
    category: 'motor',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, directionField, amountField, overField, easingField],
    defaults: { target: wholeMobile, direction: 'up', amount: 50, duration: 0, easing: 'linear' },
    userManaged: true,
  },
  setBrightness: {
    type: 'setBrightness',
    label: 'Set Brightness',
    category: 'light',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, levelField('Brightness'), overField, easingField],
    defaults: { target: wholeMobile, value: 255, duration: 0, easing: 'linear' },
    userManaged: true,
  },
  changeBrightness: {
    type: 'changeBrightness',
    label: 'Change Brightness',
    category: 'light',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [targetField, directionField, amountField, overField, easingField],
    defaults: { target: wholeMobile, direction: 'up', amount: 50, duration: 0, easing: 'linear' },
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
      { kind: 'toggle', name: 'varyPerUse', label: 'Vary per use' },
    ],
    defaults: { min: 0, max: 255, varyPerUse: false },
    userManaged: true,
  },
  drain: {
    type: 'drain',
    label: 'Drain',
    category: 'effects',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [
      { kind: 'places', name: 'from', label: 'From' },
      { kind: 'places', name: 'to', label: 'To' },
      { kind: 'toggle', name: 'brightness', label: propertyLabels.brightness },
      {
        kind: 'number',
        name: 'brightnessAmount',
        label: 'Brightness amount',
        ...levelLimits,
        usedWhen: ({ brightness }) => brightness === true,
      },
      { kind: 'toggle', name: 'motorSpeed', label: propertyLabels.motorSpeed },
      {
        kind: 'number',
        name: 'speedAmount',
        label: 'Speed amount',
        ...levelLimits,
        usedWhen: ({ motorSpeed }) => motorSpeed === true,
      },
      { kind: 'seconds', name: 'seconds', label: 'Seconds' },
    ],
    defaults: {
      from: [],
      to: [],
      brightness: true,
      brightnessAmount: 50,
      motorSpeed: false,
      speedAmount: 50,
      seconds: 5,
    },
    userManaged: true,
  },
  flicker: {
    type: 'flicker',
    label: 'Flicker',
    category: 'effects',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [
      { kind: 'places', name: 'places', label: 'Places' },
      { kind: 'number', name: 'lowest', label: 'Lowest', ...levelLimits, typedOnly: true },
      { kind: 'number', name: 'highest', label: 'Highest', ...levelLimits, typedOnly: true },
      { kind: 'seconds', name: 'seconds', label: 'Seconds', typedOnly: true },
      { kind: 'seconds', name: 'beat', label: 'Beat' },
    ],
    defaults: { places: [wholeMobile], lowest: 0, highest: 255, seconds: 5, beat: 0.1 },
    userManaged: true,
  },
  pulse: {
    type: 'pulse',
    label: 'Pulse',
    category: 'effects',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [
      { kind: 'places', name: 'places', label: 'Places' },
      { kind: 'choice', name: 'property', label: 'Property', labels: propertyLabels },
      { kind: 'number', name: 'low', label: 'Low', ...levelLimits },
      { kind: 'number', name: 'high', label: 'High', ...levelLimits },
      { kind: 'seconds', name: 'seconds', label: 'Seconds per pulse', typedOnly: true },
      { kind: 'number', name: 'pulses', label: 'Number of pulses', ...repeatCountLimits },
    ],
    defaults: { places: [wholeMobile], property: 'brightness', low: 0, high: 255, seconds: 2, pulses: 3 },
    userManaged: true,
  },
  wave: {
    type: 'wave',
    label: 'Wave',
    category: 'effects',
    inputs: [{ name: IN }],
    outputs: [{ name: NEXT }],
    fields: [
      { kind: 'places', name: 'places', label: 'Places' },
      { kind: 'choice', name: 'property', label: 'Property', labels: propertyLabels },
      { kind: 'number', name: 'low', label: 'Low', ...levelLimits },
      { kind: 'number', name: 'high', label: 'High', ...levelLimits },
      { kind: 'seconds', name: 'seconds', label: 'Seconds per Cocoon' },
    ],
    defaults: { places: [], property: 'brightness', low: 0, high: 255, seconds: 1 },
    defaultsFor: ({ cocoons }) => ({ places: cocoons.map(({ id }) => ({ kind: 'cocoon', cocoonId: id })) }),
    userManaged: true,
  },
}

export function definitionOf(type: NodeType): NodeDefinition {
  return catalog[type] as NodeDefinition
}

/** The fields of a Node of this type freshly added to a Script with this Mobile Setup: the Node's own to change. */
export function newFieldsOf(type: NodeType, mobile: MobileSetup): ScriptNode['fields'] {
  const { defaults, defaultsFor } = definitionOf(type)
  return jsonCopy({ ...defaults, ...defaultsFor?.(mobile) })
}

/** Whether a Node type is a Value Node: it supplies values over data wires and is never run itself. */
export function isValueNode(type: NodeType): boolean {
  return definitionOf(type).supplies !== undefined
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

/**
 * The fields of a Node that are in use: those its catalog definition lists, in
 * order, except any whose `usedWhen` condition does not hold. Everything that
 * validates, wires or exports a Node reads these.
 */
export function fieldsInUse(node: ScriptNode): FieldDefinition[] {
  const fields = node.fields as Record<string, FieldValue>
  return definitionOf(node.type).fields.filter((field) => field.usedWhen?.(fields) ?? true)
}

/**
 * The fields a Node shows: those in use, in order, except any whose
 * `shownWhen` condition does not hold. Only the canvas reads this; everything
 * that validates or exports a Node reads every field in use, shown or not.
 */
export function fieldsOf(script: Script, node: ScriptNode): FieldDefinition[] {
  const view: FieldView = {
    fields: node.fields as Record<string, FieldValue>,
    wired: (field) =>
      script.wires.some(
        (wire) =>
          wire.to.nodeId === node.id &&
          wire.to.input === field &&
          script.nodes.some((from) => from.id === wire.from.nodeId && isValueNode(from.type)),
      ),
  }
  return fieldsInUse(node).filter((field) => field.shownWhen?.(view) ?? true)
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
