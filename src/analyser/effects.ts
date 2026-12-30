import { definitionOf, NEXT, type FieldDefinition } from '../script/catalog'
import { expansionOf, isEffect, replaceEffect, type Arrangement } from '../script/effects'
import type { EffectNode, OrdinaryNode, Script } from '../script/types'
import type { Problem } from './problems'

/**
 * Where Effects end (ADR 6). The Analyser first puts the Nodes each Effect
 * stands for in its place, and every rule then runs on the result, so no rule
 * knows of Effects. What the artist reads must still be about the Effect: a
 * rule names a Node with `labelOf` and a field with `fieldLabelOf`, and
 * `onEffects` moves the problems of the Nodes to the Effect they came from.
 */

/** A Node as the rules see it: never an Effect, though it may have come from one. */
export type AnalysedNode = OrdinaryNode & { effect?: EffectOrigin }

export interface AnalysedScript extends Script {
  nodes: AnalysedNode[]
}

/** The Effect a Node came from, and what the artist knows the Node's fields by. */
export interface EffectOrigin {
  id: string
  label: string
  /** For a field of the Node that holds what a field of the Effect gives it, by name: the label of the Effect's field. */
  fields: Record<string, string>
  /** Why the Effect cannot be expanded, on the one Node that stands in for it: a step that takes no time. */
  reasons?: string[]
  /** What its definition warns the artist of. */
  warnings?: string[]
}

/** The Script with every Effect replaced by the Nodes it stands for, or by a stand-in while it cannot be expanded. */
export function replaceEffects(script: Script): AnalysedScript {
  const origins = new Map<string, EffectOrigin>()
  let replaced = script
  for (const effect of script.nodes.filter(isEffect)) {
    const expansion = expansionOf(replaced, effect)
    const { label } = definitionOf(effect.type)
    if (!expansion.ok) {
      origins.set(effect.id, { id: effect.id, label, fields: {}, reasons: expansion.reasons })
      replaced = replaceEffect(replaced, effect, standIn, () => effect.id)
      continue
    }
    const { arrangement } = expansion
    const prefix = freePrefix(script, effect)
    for (const { id } of arrangement.nodes) {
      origins.set(prefix + id, {
        id: effect.id,
        label,
        fields: fieldLabels(effect, arrangement, id),
        ...(arrangement.warnings && { warnings: arrangement.warnings }),
      })
    }
    replaced = replaceEffect(replaced, effect, arrangement, (name) => prefix + name)
  }
  const nodes = replaced.nodes.flatMap((node): AnalysedNode[] => {
    if (isEffect(node)) return []
    const effect = origins.get(node.id)
    return [effect ? { ...node, effect } : node]
  })
  return { ...replaced, nodes }
}

/** What takes the place of an Effect that cannot be expanded: it takes a Path straight through. */
const standIn: Arrangement = {
  nodes: [{ id: '', type: 'wait', position: { x: 0, y: 0 }, fields: { duration: 0 } }],
  wires: [],
  begins: [''],
  ends: { nodeId: '', output: NEXT },
  feeds: {},
}

/** What to put before the names of an Effect's Nodes to make ids no Node of the Script has. */
function freePrefix(script: Script, effect: EffectNode): string {
  let prefix = `${effect.id}/`
  while (script.nodes.some((node) => node.id.startsWith(prefix))) prefix += '/'
  return prefix
}

/** The labels of the Effect's fields that feed the named Node of its arrangement, by the Node's own field names. */
function fieldLabels(effect: EffectNode, { feeds }: Arrangement, nodeId: string): Record<string, string> {
  return Object.fromEntries(
    definitionOf(effect.type).fields.flatMap(({ name, label }) =>
      (feeds[name] ?? []).filter((to) => to.nodeId === nodeId).map((to) => [to.input, label]),
    ),
  )
}

/** Whether the Node stands in for an Effect that cannot be expanded. */
export function isStandIn(node: AnalysedNode): boolean {
  return node.effect?.reasons !== undefined
}

/** What the artist calls the Node: the name of its Effect, if it came from one. */
export function labelOf(node: AnalysedNode): string {
  return node.effect?.label ?? definitionOf(node.type).label
}

/** What the artist calls a field of the Node: by the field of its Effect that feeds it, if it came from one. */
export function fieldLabelOf(node: AnalysedNode, field: FieldDefinition): string {
  return node.effect?.fields[field.name] ?? field.label
}

/** The id of the Node the artist sees: the Effect, for a Node that came from one. */
export function idOnCanvas(node: AnalysedNode): string {
  return node.effect?.id ?? node.id
}

/** The problems with each one on the Node the artist sees. Those that become the same are given once. */
export function onEffects(problems: Problem[], script: AnalysedScript): Problem[] {
  const ids = new Map(script.nodes.map((node) => [node.id, idOnCanvas(node)]))
  const seen = (id: string) => ids.get(id) ?? id
  const moved = problems.map((problem): Problem => {
    const { nodeId, relatedNodeIds } = problem
    if (nodeId === undefined) return problem
    return {
      ...problem,
      nodeId: seen(nodeId),
      ...(relatedNodeIds && { relatedNodeIds: [...new Set(relatedNodeIds.map(seen))] }),
    }
  })
  return [...new Map(moved.map((problem) => [JSON.stringify(problem), problem])).values()]
}
