import type { MobileSetup, NodeType, Script, ScriptNode, Target } from '../script/types'
import type { Animation, AnimationNode, AnimationTarget } from './animation'
import { definitionOf } from '../script/catalog'
import { encoders, type EncodeContext, type Encoder } from './encoders'
import { valueNodeInto } from './values'

/**
 * Builds the Animation from a Script, or `null` while the Script cannot be
 * exported. Nodes are indexed breadth-first from Start, so Start is index 0
 * and Nodes not reachable from Start are left out. Value Nodes are never
 * reached, having no control-flow ports: they are inlined into the Nodes they
 * are wired into.
 */
export function exportAnimation(script: Script): Animation | null {
  const starts = script.nodes.filter((node) => node.type === 'start')
  const start = starts[0]
  if (!start || starts.length > 1) return null

  const ordered = reachableFrom(start, script)
  const indexOf = new Map(ordered.map((node, index) => [node.id, index]))

  const nodes: AnimationNode[] = []
  for (const node of ordered) {
    const context: EncodeContext = {
      next: (output) =>
        script.wires
          .filter((wire) => wire.from.nodeId === node.id && wire.from.output === output)
          .map((wire) => indexOf.get(wire.to.nodeId))
          .filter((index) => index !== undefined),
      target: (target) => encodeTarget(target, script.mobile),
      valueNode: (fieldName) => {
        const field = definitionOf(node.type).fields.find((f) => f.name === fieldName)
        return field ? valueNodeInto(script, node, field) : null
      },
    }
    const encoded = encode(node, context)
    if (!encoded) return null
    nodes.push(encoded)
  }

  return {
    version: 1,
    mobile: encodeMobile(script.mobile),
    start: 0,
    nodes,
  }
}

function encode<T extends NodeType>(node: ScriptNode & { type: T }, context: EncodeContext) {
  const encoder = encoders[node.type] as unknown as Encoder<T>
  return encoder(node as never, context)
}

/** Start first, then every Node a wire leads to, breadth-first in wire order. */
export function reachableFrom(start: ScriptNode, script: Script): ScriptNode[] {
  const byId = new Map(script.nodes.map((node) => [node.id, node]))
  const ordered = [start]
  const seen = new Set([start.id])
  for (const node of ordered) {
    for (const wire of script.wires) {
      if (wire.from.nodeId !== node.id || seen.has(wire.to.nodeId)) continue
      const next = byId.get(wire.to.nodeId)
      if (!next) continue
      seen.add(next.id)
      ordered.push(next)
    }
  }
  return ordered
}

function encodeMobile(mobile: MobileSetup): Animation['mobile'] {
  const cocoonNumber = new Map(mobile.cocoons.map((cocoon, index) => [cocoon.id, index]))
  return {
    cocoons: mobile.cocoons.length,
    branches: mobile.branches.map((branch) =>
      branch.cocoonIds.map((id) => cocoonNumber.get(id)).filter((n) => n !== undefined),
    ),
  }
}

function encodeTarget(target: Target, mobile: MobileSetup): AnimationTarget | null {
  switch (target.kind) {
    case 'cocoon': {
      const cocoon = mobile.cocoons.findIndex((c) => c.id === target.cocoonId)
      return cocoon === -1 ? null : { cocoon }
    }
    case 'branch': {
      const branch = mobile.branches.findIndex((b) => b.id === target.branchId)
      return branch === -1 ? null : { branch }
    }
    case 'mobile':
      return { mobile: true }
  }
}
