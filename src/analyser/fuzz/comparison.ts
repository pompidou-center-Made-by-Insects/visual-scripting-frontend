import { unoR3 } from '../../boards/profiles'
import { outputsOf } from '../../script/catalog'
import type { Script } from '../../script/types'
import { analyse, type Analysis } from '../analyse'
import type { Animation, AnimationNode } from '../animation'
import type { ProblemKind } from '../problems'
import { asTestCode, randomScript } from './generator'
import { seededRandom, type Random } from './random'
import { play, togetherKey, type Played, type Reference } from './simulator'

/**
 * The fuzz: random Scripts, each analysed and, when the Analyser accepts it,
 * played many times by the simulator, to find anything that happens and that
 * the Analyser said could not.
 */
export interface FuzzRun {
  /** The first Script's seed. Each Script after it has the next one, and its seed gives the same Script and plays again. */
  seed: number
  scripts: number
  /** How many times to play each accepted Script. */
  plays: number
}

export interface FuzzResult {
  generated: number
  /** How many of them the Analyser returned an Animation for. */
  accepted: number
  /** How many of the accepted ones were seen completing a Wait for All that several wires lead to. */
  joined: number
  failures: Failure[]
}

export interface Failure {
  seed: number
  script: Script
  contradictions: string[]
}

export function fuzz({ seed: first, scripts, plays }: FuzzRun, analyser = analyse): FuzzResult {
  const result: FuzzResult = { generated: 0, accepted: 0, joined: 0, failures: [] }
  for (let seed = first; seed < first + scripts; seed++) {
    const random = seededRandom(seed)
    const script = randomScript(random)
    const analysis = analyser(script, unoR3)
    const { contradictions, joined } = contradictionsIn(script, analysis, plays, random)
    result.generated++
    if (analysis.animation) result.accepted++
    if (joined) result.joined++
    if (contradictions.length > 0) result.failures.push({ seed, script, contradictions })
  }
  return result
}

/** What to print of a run that failed: the smallest Script that did, to paste into an Analyser test. */
export function failureText({ generated, failures }: FuzzResult): string {
  const [smallest] = [...failures].sort((a, b) => a.script.nodes.length - b.script.nodes.length)
  if (!smallest) return ''
  return [
    `${failures.length} of ${generated} random Scripts contradict the Analyser. The smallest, seed ${smallest.seed}:`,
    ...smallest.contradictions.map((contradiction) => `- ${contradiction}`),
    '',
    'Run it again with FUZZ_SEED set to the seed and FUZZ_SCRIPTS to 1: npm run fuzz. As code for an Analyser test:',
    '',
    asTestCode(smallest.script),
  ].join('\n')
}

/** What a random Script may be refused for. Anything else means the generator fills in a field wrongly. */
const expectedRefusals: ProblemKind[] = ['waitForAllMightNotComplete', 'overPathBudget']

/** Well under a millisecond, in seconds: only the rounding of decimal seconds is forgiven. */
const TOLERANCE = 1e-6

/** Plays the Script the given number of times, and says, once each, what contradicts the Analysis of it. */
export function contradictionsIn(
  script: Script,
  analysis: Analysis,
  plays: number,
  random: Random,
): { contradictions: string[]; joined: boolean } {
  const { animation, problems, loopLength, boardBudget } = analysis
  if (!animation) {
    const unexpected = problems.filter((p) => p.severity === 'error' && !expectedRefusals.includes(p.kind))
    return { contradictions: unexpected.map((p) => `The generator made a Script refused for ${p.kind}`), joined: false }
  }
  if (!loopLength || !boardBudget) {
    return { contradictions: ['The Analyser gives an Animation with no Loop Length or board budget'], joined: false }
  }

  const ids = scriptIds(script, animation)
  const wiresInto = referencesIn(animation)
  const warned = new Set(
    problems.filter((p) => p.kind === 'collision').map((p) => pairOf(p.nodeId!, p.relatedNodeIds?.[0] ?? p.nodeId!)),
  )
  const unwarned = new Map<string, string>()
  animation.nodes.forEach((one, a) =>
    animation.nodes.forEach((other, b) => {
      const pair = pairOf(ids[a]!, ids[b]!)
      if (a <= b && actOnTheSame(animation, one, other) && !warned.has(pair)) unwarned.set(togetherKey(a, b), pair)
    }),
  )

  const found = new Set<string>()
  let joined = false
  const compare = (played: Played) => {
    if (!played.ended) found.add('The loop never ended')
    for (const [index, count] of played.counts) {
      if (count > 0) found.add(`The loop ended with ${count} of ${wiresInto[index]!.length} Paths waiting at ${ids[index]}`)
    }
    for (const index of played.passesLeftWaiting) found.add(`A pass of a Repeat ended with Paths waiting at ${ids[index]}`)
    for (const { node, arrivedBy } of played.completions) {
      if (arrivedBy.length > 1) joined = true
      if (arrivedBy.join() !== wiresInto[node]!.join()) {
        found.add(`${ids[node]} completed without exactly one Path from each wire into it`)
      }
    }
    if (played.mostPaths > boardBudget.paths.most) {
      found.add(`${played.mostPaths} Paths ran at once, and the Analyser counts ${boardBudget.paths.most} at most`)
    }
    for (const [key, pair] of unwarned) {
      if (played.together.has(key)) {
        found.add(`${pair} ran at once on the same property of a shared Cocoon, with no collision warning`)
      }
    }
    const seconds = played.milliseconds / 1000
    if (played.ended && (seconds < loopLength.shortest - TOLERANCE || seconds > loopLength.longest + TOLERANCE)) {
      found.add(`The loop took ${seconds} seconds, and the Loop Length is ${loopLength.shortest} to ${loopLength.longest}`)
    }
  }
  for (let i = 0; i < plays; i++) compare(play(animation, random))
  return { contradictions: [...found], joined }
}

/** Two Nodes of a Script, whichever is given first. */
const pairOf = (a: string, b: string) => [a, b].sort().join(' and ')

/** Every list of Nodes to begin that a Node of the Animation holds, by where it is in the Node. */
function listsOf(node: AnimationNode): { at: string; indexes: number[] }[] {
  switch (node.type) {
    case 'randomChoice':
      return node.options.map((option, i) => ({ at: `options[${i}].next`, indexes: option.next }))
    case 'repeat':
      return [
        { at: 'body', indexes: node.body },
        { at: 'done', indexes: node.done },
      ]
    default:
      return [{ at: 'next', indexes: node.next }]
  }
}

/** For each Node of the Animation, every reference to it in the file, sorted: the wires into it. */
function referencesIn(animation: Animation): Reference[][] {
  const into: Reference[][] = animation.nodes.map(() => [])
  animation.nodes.forEach((node, from) => {
    for (const { at, indexes } of listsOf(node)) indexes.forEach((to, i) => into[to]!.push(`${from}.${at}[${i}]`))
  })
  return into.map((references) => references.sort())
}

/**
 * The Script id of every Node of the Animation, which has only indexes. Found
 * by following both from Start together: a list holds the Nodes wired to its
 * output in the order the wires were drawn.
 */
function scriptIds(script: Script, animation: Animation): string[] {
  const ids: string[] = []
  ids[animation.start] = script.nodes.find((node) => node.type === 'start')!.id
  const pending = [animation.start]
  for (const index of pending) {
    const node = script.nodes.find((candidate) => candidate.id === ids[index])!
    listsOf(animation.nodes[index]!).forEach(({ indexes }, i) => {
      const output = outputsOf(node)[i]!.name
      const wires = script.wires.filter((wire) => wire.from.nodeId === node.id && wire.from.output === output)
      indexes.forEach((to, j) => {
        if (ids[to] !== undefined) return
        ids[to] = wires[j]!.to.nodeId
        pending.push(to)
      })
    })
  }
  return ids
}

/** Whether two Nodes are Sets of the same property and share a Cocoon, by the layout in the file. */
function actOnTheSame(animation: Animation, one: AnimationNode, other: AnimationNode): boolean {
  if (!('target' in one) || !('target' in other) || one.type !== other.type) return false
  const cocoonsOf = ({ target }: typeof one): number[] => {
    if ('cocoon' in target) return [target.cocoon]
    if ('branch' in target) return animation.mobile.branches[target.branch]!
    return Array.from({ length: animation.mobile.cocoons }, (_, cocoon) => cocoon)
  }
  const covered = cocoonsOf(other)
  return cocoonsOf(one).some((cocoon) => covered.includes(cocoon))
}
