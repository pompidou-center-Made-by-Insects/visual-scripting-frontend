import { NEXT } from '../script/catalog'
import type { NodeOf, NodeType, Target } from '../script/types'
import type { AnimationNode, AnimationTarget } from './animation'

/** What an encoder can ask of the export while turning one Node into its Animation form. */
export interface EncodeContext {
  /** Indexes of the Nodes wired to the given output port, in wire order. */
  next(output: string): number[]
  /** A Target in Animation numbering, or `null` if it is not in the Mobile Setup. */
  target(target: Target): AnimationTarget | null
}

/**
 * Turns one Node into its Animation form.
 * Returns `null` while the Node cannot be exported (an empty or invalid field).
 */
export type Encoder<T extends NodeType> = (node: NodeOf<T>, ctx: EncodeContext) => AnimationNode | null

/** One encoder per Node type. The compiler insists on an entry for each. */
export const encoders: { [T in NodeType]: Encoder<T> } = {
  start: (_node, ctx) => ({ type: 'start', next: ctx.next(NEXT) }),

  setWhiteLevel: (node, ctx) => {
    const { target, value } = node.fields
    if (target === null || value === null) return null
    const encodedTarget = ctx.target(target)
    if (!encodedTarget) return null
    return { type: 'setWhite', target: encodedTarget, value, next: ctx.next(NEXT) }
  },

  wait: (node, ctx) => {
    if (node.fields.duration === null) return null
    return { type: 'wait', duration: milliseconds(node.fields.duration), next: ctx.next(NEXT) }
  },
}

/** Durations are typed in seconds and exported in whole milliseconds. */
function milliseconds(seconds: number): number {
  return Math.round(seconds * 1000)
}
