import { definitionOf, optionLabel, WEIGHT_MAX, WEIGHT_MIN, type FieldDefinition } from '../script/catalog'
import { targetExists } from '../script/mobile'
import type { MobileSetup, Script, ScriptNode, Target } from '../script/types'
import { collisionProblems } from './collisions'
import { isWeight } from './encoders'
import { flowOf } from './flow'
import { isValueNode, rangeOf, valueNodeInto } from './values'
import { waitForAllProblems } from './waitForAll'

/** Which rule a problem comes from. One entry per rule of the language. */
export type ProblemKind =
  | 'noStart'
  | 'severalStarts'
  | 'emptyField'
  | 'missingTarget'
  | 'unreachable'
  /** A typed value beyond what its field accepts. */
  | 'valueOutOfRange'
  /** A Random Number whose minimum is greater than its maximum. */
  | 'minAboveMax'
  /** A Random Color with no swatches. */
  | 'emptyPalette'
  /** A Random Number whose range goes beyond what a field it is wired into accepts. */
  | 'rangeDoesNotFit'
  /** A Random Choice with no options. */
  | 'noOptions'
  /** A Wait for All that cannot be sure of one Path from every wire into it, so it could wait for ever. */
  | 'waitForAllMightNotComplete'
  /** The Animation is estimated to take more flash than the board has room for. */
  | 'overFlashBudget'
  /** More Paths can run at once than the board can keep going. */
  | 'overPathBudget'
  /** Two Nodes on parallel Paths that may act on the same property of the same Cocoon. A warning: the later command wins. */
  | 'collision'

/**
 * Something wrong with the Script, for the artist to read.
 * An error blocks export; a warning does not.
 */
export interface Problem {
  severity: 'error' | 'warning'
  kind: ProblemKind
  /** Written for the artist. */
  message: string
  /** The Node the problem belongs to, when it belongs to one. */
  nodeId?: string
  /** Other Nodes involved, marked on the canvas along with `nodeId`. */
  relatedNodeIds?: string[]
}

/** Every problem in a Script: errors first, then warnings. */
export function findProblems(script: Script): Problem[] {
  const starts = script.nodes.filter((node) => node.type === 'start')
  if (starts.length === 0) {
    return [
      {
        severity: 'error',
        kind: 'noStart',
        message: 'The Script has no Start, so the Animation has nowhere to begin.',
      },
    ]
  }
  if (starts.length > 1) {
    return starts.map((start) => ({
      severity: 'error',
      kind: 'severalStarts',
      message: 'The Script has more than one Start. Keep one and delete the others.',
      nodeId: start.id,
    }))
  }
  // Only the Nodes wired on from Start are exported, so only they must be complete.
  const flow = flowOf(script, starts[0]!)
  const reachable = flow.nodes
  const reached = new Set(reachable.map((node) => node.id))
  // A Value Node is never wired on from Start. It is exported, inlined, when a Node that is draws from it.
  const unreachable = script.nodes.filter((node) => !reached.has(node.id) && !isValueNode(node))
  // The Value Nodes that are exported: those a Node wired on from Start draws from. Like any Node that is
  // not exported, a Value Node nothing draws from need not be complete.
  const drawnFrom = new Set<ScriptNode>()
  for (const node of reachable) {
    for (const field of definitionOf(node.type).fields) {
      const source = valueNodeInto(script, node, field)
      if (source) drawnFrom.add(source)
    }
  }
  return [
    ...reachable.flatMap((node) => [...emptyFields(node, script), ...valuesOutOfRange(node, script)]),
    ...reachable.flatMap((node) => missingTargets(node, script.mobile)),
    ...reachable.flatMap(unusableOptions),
    ...waitForAllProblems(flow),
    ...[...drawnFrom].flatMap((node) => [...emptyFields(node, script), ...unusableValueNode(node)]),
    ...collisionProblems(flow, script.mobile),
    ...unreachable.map(notConnected),
  ]
}

function notConnected(node: ScriptNode): Problem {
  return {
    severity: 'warning',
    kind: 'unreachable',
    message: `${definitionOf(node.type).label} is not connected to Start, so it is left out of the Animation.`,
    nodeId: node.id,
  }
}

/**
 * Every field of a Node is required: one error for each the artist has left
 * empty. A field a Value Node is wired into is not empty, and an option that
 * is only on or off cannot be.
 */
function emptyFields(node: ScriptNode, script: Script): Problem[] {
  const definition = definitionOf(node.type)
  const fields = node.fields as Record<string, unknown>
  return definition.fields
    .filter((field) => field.kind !== 'toggle' && !valueNodeInto(script, node, field))
    .filter((field) => fields[field.name] === null || fields[field.name] === undefined)
    .map((field) => ({
      severity: 'error',
      kind: 'emptyField',
      message: `${definition.label}: "${field.label}" is empty.`,
      nodeId: node.id,
    }))
}

/** A Target must be in the Mobile Setup: one error for each Target field whose Cocoon or Branch has been removed. */
function missingTargets(node: ScriptNode, mobile: MobileSetup): Problem[] {
  const definition = definitionOf(node.type)
  const fields = node.fields as Record<string, unknown>
  return definition.fields
    .filter((field) => {
      const target = fields[field.name] as Target | null | undefined
      return field.kind === 'target' && target != null && !targetExists(mobile, target)
    })
    .map(() => ({
      severity: 'error',
      kind: 'missingTarget',
      message: `${definition.label}: Target no longer exists. Pick another Target.`,
      nodeId: node.id,
    }))
}

/**
 * A Random Choice needs something to choose from, and a weight the Mobile can
 * use on every option: one error for each option whose weight is empty or is
 * not a whole number in range, or one for having no options.
 */
function unusableOptions(node: ScriptNode): Problem[] {
  if (node.type !== 'randomChoice') return []
  const { label } = definitionOf(node.type)
  if (node.fields.options.length === 0) {
    return [
      {
        severity: 'error',
        kind: 'noOptions',
        message: `${label} has no options. Add at least one.`,
        nodeId: node.id,
      },
    ]
  }
  return node.fields.options.flatMap((option, index): Problem[] => {
    if (isWeight(option.weight)) return []
    return [
      option.weight === null || option.weight === undefined
        ? {
            severity: 'error',
            kind: 'emptyField',
            message: `${label}: the weight of ${optionLabel(index)} is empty.`,
            nodeId: node.id,
          }
        : {
            severity: 'error',
            kind: 'valueOutOfRange',
            message: `${label}: the weight of ${optionLabel(index)} must be a whole number from ${WEIGHT_MIN} to ${WEIGHT_MAX}.`,
            nodeId: node.id,
          },
    ]
  })
}

/** What makes a Value Node unable to supply a value at all, whatever it is wired into. */
function unusableValueNode(node: ScriptNode): Problem[] {
  if (node.type === 'randomNumber') {
    const { min, max } = node.fields
    if (min === null || max === null || min <= max) return []
    return [
      {
        severity: 'error',
        kind: 'minAboveMax',
        message: `Random Number: the minimum (${min}) is greater than the maximum (${max}).`,
        nodeId: node.id,
      },
    ]
  }
  if (node.type === 'randomColor' && node.fields.palette.length === 0) {
    return [
      {
        severity: 'error',
        kind: 'emptyPalette',
        message: 'Random Color: the palette is empty. Add at least one swatch.',
        nodeId: node.id,
      },
    ]
  }
  return []
}

/**
 * Every number a field can end up with must be one it accepts. A typed value
 * is checked on its own. A Random Number is checked against each field it is
 * wired into, since one can feed fields with different limits: the error
 * belongs to the field it does not fit, and marks the Random Number too.
 */
function valuesOutOfRange(node: ScriptNode, script: Script): Problem[] {
  const definition = definitionOf(node.type)
  const fields = node.fields as Record<string, unknown>
  const problems: Problem[] = []
  for (const field of definition.fields) {
    const limits = limitsOf(field)
    if (!limits) continue
    const source = valueNodeInto(script, node, field)
    if (source) {
      // A Random Number with no range yet has its own error.
      const range = rangeOf(source)
      if (!range || (limits.fits(range.min) && limits.fits(range.max))) continue
      problems.push({
        severity: 'error',
        kind: 'rangeDoesNotFit',
        message: `${definitionOf(source.type).label} (${range.min} to ${range.max}) does not fit "${field.label}" of ${definition.label}, which takes ${limits.described}.`,
        nodeId: node.id,
        relatedNodeIds: [source.id],
      })
      continue
    }
    const typed = fields[field.name]
    if (typeof typed !== 'number' || limits.fits(typed)) continue
    problems.push({
      severity: 'error',
      kind: 'valueOutOfRange',
      message: `${definition.label}: "${field.label}" must be ${limits.described}.`,
      nodeId: node.id,
    })
  }
  return problems
}

/** What numbers a field accepts, or `null` for a field that does not hold a number. */
function limitsOf(field: FieldDefinition): { fits(value: number): boolean; described: string } | null {
  switch (field.kind) {
    case 'number':
      return {
        fits: (value) => Number.isInteger(value) && value >= field.min && value <= field.max,
        described: `a whole number from ${field.min} to ${field.max}`,
      }
    case 'seconds':
      return { fits: (value) => value >= 0, described: '0 seconds or more' }
    default:
      return null
  }
}
