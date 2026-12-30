import { definitionOf } from '../script/catalog'
import { targetKey, targetOptions } from '../script/mobile'
import type { MobileSetup, NodeType, ScriptNode, Target } from '../script/types'
import type { Flow } from './flow'
import { parallelIn } from './parallel'
import type { Problem } from './problems'

/** The two properties of a Cocoon. They are independent: a command on one never touches the other. */
type Property = 'Motor Speed' | 'Brightness'

/** The property each Node type acts on, or `null` for a Node that acts on none. */
const propertyOf: Record<NodeType, Property | null> = {
  start: null,
  wait: null,
  randomChoice: null,
  repeat: null,
  waitForAll: null,
  setMotorSpeed: 'Motor Speed',
  changeMotorSpeed: 'Motor Speed',
  setBrightness: 'Brightness',
  changeBrightness: 'Brightness',
  randomNumber: null,
}

/**
 * The collision warning: one for every two Nodes that may run at the same
 * time, on parallel Paths, and act on the same property of a Cocoon they
 * share. On the Mobile the latest Set or Change wins and cancels any still in
 * progress on that property, which the artist may not have meant.
 *
 * Whether two Nodes may run at the same time is read from the flow alone
 * (`parallelIn`), not from how long anything takes: Nodes on parallel Paths
 * are warned about even when the Waits before them keep them apart.
 */
export function collisionProblems(flow: Flow, mobile: MobileSetup): Problem[] {
  const acts = actsOf(flow, mobile)
  if (acts.length === 0) return []
  const parallel = parallelIn(flow)

  const problems: Problem[] = []
  acts.forEach((one, i) => {
    for (const other of acts.slice(i)) {
      if (one.property !== other.property || !parallel.together(one.node, other.node)) continue
      const shared = [...one.cocoons].filter((cocoonId) => other.cocoons.has(cocoonId))
      if (shared.length === 0) continue
      problems.push(collision(one, other, describeShared(mobile, one, other, shared)))
    }
  })
  return problems
}

/** A Node that acts on a property of the Cocoons of its Target. */
export interface Act {
  node: ScriptNode
  property: Property
  target: Target
  /** The ids of the Cocoons the Target covers, by the Mobile Setup. */
  cocoons: Set<string>
}

/** Every Node of the flow that acts on a property of some Cocoons, a Set or a Change, in the order of the flow. */
export function actsOf(flow: Flow, mobile: MobileSetup): Act[] {
  return flow.nodes.flatMap((node): Act[] => {
    const property = propertyOf[node.type]
    const target = 'target' in node.fields ? node.fields.target : null
    return property && target ? [{ node, property, target, cocoons: cocoonsOf(mobile, target) }] : []
  })
}

function collision(one: Act, other: Act, where: string): Problem {
  const label = definitionOf(one.node.type).label
  const otherLabel = definitionOf(other.node.type).label
  // A Change cut short has moved by less than its amount, which "wins" alone does not say (ADR 7).
  const outcome = [one, other].some(({ node }) => 'amount' in node.fields)
    ? 'Whichever runs later wins: the earlier one stops part-way, and the amounts do not add up.'
    : 'Whichever runs later wins.'
  const what = `the ${one.property} of ${where}`
  if (one.node === other.node) {
    return {
      severity: 'warning',
      kind: 'collision',
      message: `${label} may run twice at the same time, on parallel Paths that both lead to it, and acts on ${what} each time. ${outcome}`,
      nodeId: one.node.id,
    }
  }
  const both = label === otherLabel ? `Two ${label} Nodes` : `${label} and ${otherLabel}`
  return {
    severity: 'warning',
    kind: 'collision',
    message: `${both} may run at the same time, on parallel Paths, and both act on ${what}. ${outcome}`,
    nodeId: one.node.id,
    relatedNodeIds: [other.node.id],
  }
}

/** The Cocoons a Target covers: itself, those of its Branch, or every Cocoon of the Mobile. */
function cocoonsOf(mobile: MobileSetup, target: Target): Set<string> {
  const existing = mobile.cocoons.map((cocoon) => cocoon.id)
  switch (target.kind) {
    case 'mobile':
      return new Set(existing)
    case 'branch': {
      const held = mobile.branches.find((branch) => branch.id === target.branchId)?.cocoonIds ?? []
      return new Set(existing.filter((cocoonId) => held.includes(cocoonId)))
    }
    case 'cocoon':
      return new Set(existing.filter((cocoonId) => cocoonId === target.cocoonId))
    default:
      // A Target of no known kind, which only a Script file could hold: it covers nothing, and has its own error.
      return new Set()
  }
}

/**
 * What two Targets share, by the name the artist knows it by: the narrower
 * Target when it lies wholly inside the other, or else the Cocoons by name.
 */
export function describeShared(mobile: MobileSetup, one: Act, other: Act, shared: string[]): string {
  const labels = new Map(targetOptions(mobile).map((option) => [targetKey(option.target), option.label]))
  const narrowness = { cocoon: 0, branch: 1, mobile: 2 }
  const whole = [one, other]
    .filter((act) => act.cocoons.size === shared.length)
    .sort((a, b) => narrowness[a.target.kind] - narrowness[b.target.kind])[0]
  if (whole) return whole.target.kind === 'mobile' ? 'the whole Mobile' : labels.get(targetKey(whole.target))!
  const names = shared.map((cocoonId) => labels.get(targetKey({ kind: 'cocoon', cocoonId }))!)
  return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}
