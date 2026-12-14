import { definitionOf } from '../script/catalog'
import { targetExists } from '../script/mobile'
import type { MobileSetup, Script, ScriptNode, Target } from '../script/types'
import { reachableFrom } from './exportAnimation'

/** Which rule a problem comes from. One entry per rule of the language. */
export type ProblemKind = 'noStart' | 'severalStarts' | 'emptyField' | 'missingTarget' | 'unreachable'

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
  const reachable = reachableFrom(starts[0]!, script)
  const reached = new Set(reachable.map((node) => node.id))
  const unreachable = script.nodes.filter((node) => !reached.has(node.id))
  return [
    ...reachable.flatMap(emptyFields),
    ...reachable.flatMap((node) => missingTargets(node, script.mobile)),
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

/** Every field of a Node is required: one error for each the artist has left empty. */
function emptyFields(node: ScriptNode): Problem[] {
  const definition = definitionOf(node.type)
  const fields = node.fields as Record<string, unknown>
  return definition.fields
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
