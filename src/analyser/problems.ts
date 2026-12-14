import { definitionOf, easingLabels, optionLabel } from '../script/catalog'
import { targetExists } from '../script/mobile'
import type { MobileSetup, Script, ScriptNode, Target } from '../script/types'
import { collisionProblems } from './collisions'
import type { Flow } from './flow'
import { acceptedBy, colorDescribed, isColor, isEasing, weights } from './limits'
import { isValueNode, rangeOf, valueNodeInto } from './values'
import { waitForAllProblems } from './waitForAll'

/** Which rule a problem comes from. One entry per rule of the language. */
export type ProblemKind =
  | 'noStart'
  | 'severalStarts'
  | 'emptyField'
  | 'missingTarget'
  | 'unreachable'
  /** A typed value that is not one its field accepts. */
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
  /** A Node the export refuses for a reason no other rule reports. It should never be seen: see `unexplainedRefusals`. */
  | 'cannotExport'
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

/** What is wrong with a Script that does not have exactly one Start: nothing else can be said of it. */
export function startProblems(script: Script): Problem[] {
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
  if (starts.length === 1) return []
  return starts.map((start) => ({
    severity: 'error',
    kind: 'severalStarts',
    message: 'The Script has more than one Start. Keep one and delete the others.',
    nodeId: start.id,
  }))
}

/** Every problem in a Script with one Start, from its flow: errors first, then warnings. */
export function findProblems(script: Script, flow: Flow): Problem[] {
  // Only the Nodes wired on from Start are exported, so only they must be complete.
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
    ...reachable.flatMap((node) => [...emptyFields(node, script), ...unacceptedValues(node, script)]),
    ...reachable.flatMap((node) => missingTargets(node, script.mobile)),
    ...reachable.flatMap(unusableOptions),
    ...waitForAllProblems(flow),
    ...[...drawnFrom].flatMap((node) => [
      ...emptyFields(node, script),
      ...unacceptedValues(node, script),
      ...unusableValueNode(node),
    ]),
    ...collisionProblems(flow, script.mobile),
    ...unreachable.map(notConnected),
  ]
}

/**
 * The guarantee that the export is never refused in silence: an error for each
 * Node the export refused that no error in `problems` accounts for, on the Node
 * itself or on a Value Node it draws from.
 *
 * The encoders and the rules above read the same definitions (`limits.ts`), so
 * this should find nothing. It is here so that a rule forgotten in the future
 * shows as a vague error, not as an Export button that will not say why.
 */
export function unexplainedRefusals(refused: ScriptNode[], problems: Problem[], script: Script): Problem[] {
  const explained = new Set(
    problems
      .filter((problem) => problem.severity === 'error')
      .flatMap((problem) => [problem.nodeId, ...(problem.relatedNodeIds ?? [])]),
  )
  return refused
    .filter((node) => {
      const sources = definitionOf(node.type).fields.flatMap((field) => valueNodeInto(script, node, field) ?? [])
      return ![node, ...sources].some((involved) => explained.has(involved.id))
    })
    .map((node) => ({
      severity: 'error',
      kind: 'cannotExport',
      message: `${definitionOf(node.type).label} holds something the Mobile cannot use, so the Animation cannot be exported. Check its fields, or delete it and add it again.`,
      nodeId: node.id,
    }))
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
    if (weights.fits(option.weight)) return []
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
            message: `${label}: the weight of ${optionLabel(index)} must be ${weights.described}.`,
            nodeId: node.id,
          },
    ]
  })
}

/** What makes a Value Node unable to supply a value at all, whatever it is wired into. */
function unusableValueNode(node: ScriptNode): Problem[] {
  if (node.type === 'randomNumber') {
    const { min, max } = node.fields
    // A bound that is empty or not a number has its own error.
    if (typeof min !== 'number' || typeof max !== 'number' || !(min > max)) return []
    return [
      {
        severity: 'error',
        kind: 'minAboveMax',
        message: `Random Number: the minimum (${min}) is greater than the maximum (${max}).`,
        nodeId: node.id,
      },
    ]
  }
  if (node.type === 'randomColor') {
    const { palette } = node.fields
    if (!Array.isArray(palette) || palette.length === 0) {
      return [
        {
          severity: 'error',
          kind: 'emptyPalette',
          message: 'Random Color: the palette is empty. Add at least one swatch.',
          nodeId: node.id,
        },
      ]
    }
    return palette.flatMap((swatch, index): Problem[] =>
      isColor(swatch)
        ? []
        : [
            {
              severity: 'error',
              kind: 'valueOutOfRange',
              message: `Random Color: swatch ${index + 1} of the palette must ${colorDescribed}.`,
              nodeId: node.id,
            },
          ],
    )
  }
  return []
}

/**
 * Everything a field can end up with must be something it accepts
 * (`limits.ts`). A typed value is checked on its own; an empty field has its
 * own error. A Random Number is checked against each field it is wired into,
 * since one can feed fields with different limits: the error belongs to the
 * field it does not fit, and marks the Random Number too.
 */
function unacceptedValues(node: ScriptNode, script: Script): Problem[] {
  const definition = definitionOf(node.type)
  const fields = node.fields as Record<string, unknown>
  const problems: Problem[] = []
  const unaccepted = (field: { label: string }, mustBe: string): Problem => ({
    severity: 'error',
    kind: 'valueOutOfRange',
    message: `${definition.label}: "${field.label}" must ${mustBe}.`,
    nodeId: node.id,
  })
  for (const field of definition.fields) {
    const typed = fields[field.name]
    const empty = typed === null || typed === undefined
    if (field.kind === 'easing' && !empty && !isEasing(typed)) {
      problems.push(unaccepted(field, `be one of ${Object.values(easingLabels).join(', ')}`))
    }
    if (field.kind === 'color' && !empty && !valueNodeInto(script, node, field) && !isColor(typed)) {
      problems.push(unaccepted(field, colorDescribed))
    }
    const limits = acceptedBy(field)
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
    if (!empty && !limits.fits(typed)) problems.push(unaccepted(field, `be ${limits.described}`))
  }
  return problems
}
