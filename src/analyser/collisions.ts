import { cocoonsOf, targetKey, targetOptions } from '../script/mobile'
import type { MobileSetup, OrdinaryNodeType, Target } from '../script/types'
import { idOnCanvas, labelOf, type AnalysedNode } from './effects'
import type { Flow } from './flow'
import { parallelIn } from './parallel'
import type { Problem } from './problems'

/** The two properties of a Cocoon. They are independent: a command on one never touches the other. */
type Property = 'Motor Speed' | 'Brightness'

/** The property each ordinary Node type acts on, or `null` for a Node that acts on none. */
const propertyOf: Record<OrdinaryNodeType, Property | null> = {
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
 *
 * The Nodes an Effect stands for are taken as one Actor, so that the artist
 * reads one warning about the Effect, not one for each Node inside, and none
 * about those Nodes among themselves.
 */
export function collisionProblems(flow: Flow, mobile: MobileSetup): Problem[] {
  const acts = actsOf(flow, mobile)
  if (acts.length === 0) return []
  const parallel = parallelIn(flow)

  const actors = actorsOf(acts)
  const problems: Problem[] = []
  actors.forEach((one, i) => {
    for (const other of actors.slice(i)) {
      if (one.property !== other.property) continue
      const shared = new Set(
        one.acts.flatMap((a) =>
          other.acts.flatMap((b) => {
            // An Actor collides with itself only by running twice at once: some Node of it beside that same Node.
            if (one === other && a !== b) return []
            return parallel.together(a.node, b.node) ? [...a.cocoons].filter((cocoonId) => b.cocoons.has(cocoonId)) : []
          }),
        ),
      )
      if (shared.size === 0) continue
      problems.push(collision(one, other, describeCocoons(mobile, [...one.acts, ...other.acts], shared)))
    }
  })
  return problems
}

/** What acts on a property, as the artist sees it: a Node, or all the Nodes of one Effect that act on it. */
interface Actor {
  /** The first of the Nodes, which speaks for them all. */
  node: AnalysedNode
  property: Property
  acts: Act[]
}

function actorsOf(acts: Act[]): Actor[] {
  const actors = new Map<string, Actor>()
  for (const act of acts) {
    const key = JSON.stringify([idOnCanvas(act.node), act.property])
    const actor = actors.get(key)
    if (actor) actor.acts.push(act)
    else actors.set(key, { node: act.node, property: act.property, acts: [act] })
  }
  return [...actors.values()]
}

/** A Node that acts on a property of the Cocoons of its Target. */
export interface Act {
  node: AnalysedNode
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

function collision(one: Actor, other: Actor, where: string): Problem {
  const label = labelOf(one.node)
  const otherLabel = labelOf(other.node)
  // A Change cut short has moved by less than its amount, which "wins" alone does not say (ADR 7).
  const outcome = [...one.acts, ...other.acts].some(({ node }) => 'amount' in node.fields)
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

/**
 * Some Cocoons that Nodes act on, by the name the artist knows them by: the
 * narrowest Target of those Nodes that covers exactly them, or else the Cocoons by name, in the Mobile's order.
 */
export function describeCocoons(mobile: MobileSetup, acts: Act[], cocoons: Set<string>): string {
  const labels = new Map(targetOptions(mobile).map((option) => [targetKey(option.target), option.label]))
  const narrowness = { cocoon: 0, branch: 1, mobile: 2 }
  const whole = acts
    .filter((act) => act.cocoons.size === cocoons.size && [...act.cocoons].every((cocoonId) => cocoons.has(cocoonId)))
    .sort((a, b) => narrowness[a.target.kind] - narrowness[b.target.kind])[0]
  if (whole) return whole.target.kind === 'mobile' ? 'the whole Mobile' : labels.get(targetKey(whole.target))!
  const inOrder = mobile.cocoons.map((cocoon) => cocoon.id).filter((cocoonId) => cocoons.has(cocoonId))
  const names = inOrder.map((cocoonId) => labels.get(targetKey({ kind: 'cocoon', cocoonId }))!)
  return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}
