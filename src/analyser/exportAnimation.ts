import type { MobileSetup, NodeType, Script, ScriptNode, Target } from '../script/types'
import type { Animation, AnimationDraw, AnimationNode, AnimationTarget } from './animation'
import { encoders, type EncodeContext, type Encoder } from './encoders'
import type { Flow } from './flow'
import { sharedNumbersOf } from './sharedNumbers'
import { numberOf } from './values'

export interface Exported {
  /** The Animation, or `null` while a Node cannot be encoded. */
  animation: Animation | null
  /** The Nodes whose encoder gave up. Each must have an error in the problems list (`unexplainedRefusals`). */
  refused: ScriptNode[]
}

/**
 * Builds the Animation from a Script and its flow. Nodes are indexed
 * breadth-first from Start, so Start is index 0 and Nodes not reachable from
 * Start are left out. Value Nodes are never reached, having no control-flow
 * ports: the fields they are wired into hold a range, or read a shared number.
 * The `draw` steps that change the shared numbers come after all the Nodes, so
 * that a Node's index is its place in the flow.
 */
export function exportAnimation(script: Script, flow: Flow): Exported {
  const ordered = flow.nodes
  const indexOf = new Map(ordered.map((node, index) => [node.id, index]))

  const shared = sharedNumbersOf(script, flow)

  const nodes: AnimationNode[] = []
  const draws: AnimationDraw[] = []
  const refused: ScriptNode[] = []
  for (const node of ordered) {
    const context: EncodeContext = {
      next: (output) => {
        const wired = flow
          .wiresFrom(node, output)
          .map((wire) => indexOf.get(wire.to.id))
          .filter((index) => index !== undefined)
        // The draws come first, one after another, and the last begins what is wired to the output.
        const first = ordered.length + draws.length
        const drawn = shared.drawnAt(node, output)
        drawn.forEach(({ slot, range, step }, i) => {
          const next = i === drawn.length - 1 ? wired : [first + i + 1]
          draws.push({ type: 'draw', slot, min: range.min, max: range.max, step, next })
        })
        return drawn.length > 0 ? [first] : wired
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

function encode<T extends NodeType>(node: ScriptNode & { type: T }, context: EncodeContext) {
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
