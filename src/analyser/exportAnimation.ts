import type { MobileSetup, OrdinaryNodeType, ScriptNode, Target } from '../script/types'
import { numberOf } from '../script/values'
import type { Animation, AnimationDraw, AnimationNode, AnimationTarget } from './animation'
import type { AnalysedNode, AnalysedScript } from './effects'
import { encoders, type EncodeContext, type Encoder } from './encoders'
import type { Flow } from './flow'
import { sharedNumbersOf } from './sharedNumbers'

export interface Exported {
  /** The Animation, or `null` while a Node cannot be encoded. */
  animation: Animation | null
  /** The Nodes whose encoder gave up. Each must have an error in the problems list (`unexplainedRefusals`). */
  refused: AnalysedNode[]
}

/**
 * Builds the Animation from a Script and its flow. Nodes are indexed
 * breadth-first from Start, so Start is index 0 and Nodes not reachable from
 * Start are left out. Value Nodes are never reached, having no control-flow
 * ports: the fields they are wired into hold a range, or read a shared number.
 * The `draw` steps that change the shared numbers come after all the Nodes, so
 * that a Node's index is its place in the flow.
 */
export function exportAnimation(script: AnalysedScript, flow: Flow): Exported {
  const ordered = flow.nodes
  const indexOf = new Map(ordered.map((node, index) => [node.id, index]))

  const shared = sharedNumbersOf(script, flow)
  const wiredTo = (node: ScriptNode, output: string) =>
    flow
      .wiresFrom(node, output)
      .map((wire) => indexOf.get(wire.to.id))
      .filter((index) => index !== undefined)

  // Where shared numbers are drawn at an output, its draws come first, one after another, and the last
  // begins what is wired to it.
  const draws: AnimationDraw[] = []
  const firstDraws = new Map<ScriptNode, Map<string, number>>()
  for (const node of ordered) {
    for (const { output } of flow.exits(node)) {
      const drawn = shared.drawnAt(node, output)
      if (drawn.length === 0) continue
      const first = ordered.length + draws.length
      firstDraws.set(node, new Map(firstDraws.get(node)).set(output, first))
      drawn.forEach(({ slot, range, step }, i) => {
        const next = i === drawn.length - 1 ? wiredTo(node, output) : [first + i + 1]
        draws.push({ type: 'draw', slot, min: range.min, max: range.max, step, next })
      })
    }
  }

  const nodes: AnimationNode[] = []
  const refused: AnalysedNode[] = []
  for (const node of ordered) {
    const context: EncodeContext = {
      next: (output) => {
        const draw = firstDraws.get(node)?.get(output)
        return draw === undefined ? wiredTo(node, output) : [draw]
      },
      arrivals: () => flow.wiresInto(node).length,
      target: (target) => encodeTarget(target, script.mobile),
      number: (field) => {
        const number = numberOf(script, node, field)
        const read = shared.readBy(node, field)
        return number !== null && read ? { shared: read.slot } : number
      },
    }
    const encoded = encode(node, context)
    if (encoded) nodes.push(encoded)
    else refused.push(node)
  }
  if (refused.length > 0) return { animation: null, refused }

  return {
    animation: { version: 1, mobile: encodeMobile(script.mobile), start: 0, nodes: [...nodes, ...draws] },
    refused,
  }
}

function encode<T extends OrdinaryNodeType>(node: AnalysedNode & { type: T }, context: EncodeContext) {
  const encoder = encoders[node.type] as unknown as Encoder<T>
  return encoder(node as never, context)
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
