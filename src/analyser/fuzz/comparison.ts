import { unoR3 } from '../../boards/profiles'
import { outputsOf } from '../../script/catalog'
import type { Script } from '../../script/types'
import { analyse, type Analysis } from '../analyse'
import type { Animation, AnimationNode } from '../animation'
import { idOnCanvas, replaceEffects } from '../effects'
import type { Problem, ProblemKind } from '../problems'
import { asTestCode, randomScript } from './generator'
import { seededRandom, type Random } from './random'
import { cocoonsOf, play, propertyOf, togetherKey, type Played, type Reference } from './simulator'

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
  completedWaitForAll: number
  failures: Failure[]
}

export interface Failure {
  seed: number
  script: Script
  contradictions: string[]
}

export function fuzz({ seed: first, scripts, plays }: FuzzRun, analyser = analyse): FuzzResult {
  const result: FuzzResult = { generated: 0, accepted: 0, completedWaitForAll: 0, failures: [] }
  for (let seed = first; seed < first + scripts; seed++) {
    const random = seededRandom(seed)
    const script = randomScript(random)
    result.generated++
    try {
      const analysis = analyser(script, unoR3)
      if (analysis.animation) result.accepted++
      const { contradictions, completedWaitForAll } = contradictionsIn(script, analysis, plays, random)
      if (completedWaitForAll) result.completedWaitForAll++
      if (contradictions.length > 0) result.failures.push({ seed, script, contradictions })
    } catch (thrown) {
      // A Script the Analyser cannot take is a failure like any other: it needs its seed and the Script too.
      result.failures.push({ seed, script, contradictions: [String(thrown)] })
    }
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
const expectedRefusals: ProblemKind[] = ['waitForAllMightNotComplete', 'passTakesNoTime', 'overPathBudget']

/** Well under a millisecond, in seconds: only the rounding of decimal seconds is forgiven. */
const TOLERANCE = 1e-6

/** Plays the Script the given number of times, and says, once each, what contradicts the Analysis of it. */
export function contradictionsIn(
  script: Script,
  analysis: Analysis,
  plays: number,
  random: Random,
): { contradictions: string[]; completedWaitForAll: boolean } {
  const { animation, problems, loopLength, boardBudget } = analysis
  if (!animation) {
    const unexpected = problems.filter((p) => p.severity === 'error' && !expectedRefusals.includes(p.kind))
    return { contradictions: unexpected.map((p) => `The generator made a Script refused for ${p.kind}`), completedWaitForAll: false }
  }
  if (!loopLength || !boardBudget) {
    return { contradictions: ['The Analyser gives an Animation with no Loop Length or board budget'], completedWaitForAll: false }
  }

  // The Mobile plays the Nodes an Effect stands for, and the Analyser warns about the Effect.
  const expanded = replaceEffects(script)
  const { ids, lost } = matchToScript(expanded, animation)
  if (lost.length > 0) return { contradictions: lost, completedWaitForAll: false }
  const onCanvas = new Map(expanded.nodes.map((node) => [node.id, idOnCanvas(node)]))
  const seen = ids.map((id) => onCanvas.get(id) ?? id)
  const wiresInto = referencesIn(animation)
  const warned = new Set(
    problems.filter((p) => p.kind === 'collision').map((p) => pairOf(p.nodeId!, p.relatedNodeIds?.[0] ?? p.nodeId!)),
  )
  const unwarned = new Map<string, string>()
  animation.nodes.forEach((one, a) =>
    animation.nodes.forEach((other, b) => {
      const pair = pairOf(seen[a]!, seen[b]!)
      if (a <= b && actOnTheSame(animation, one, other) && !warned.has(pair)) unwarned.set(togetherKey(a, b), pair)
    }),
  )

  const found = new Set<string>()
  const levels = watchLevels(animation, seen, warned, problems, random)
  let completedWaitForAll = false
  const compare = (played: Played) => {
    if (!played.ended) found.add('The loop never ended')
    for (const [index, count] of played.counts) {
      if (count > 0) found.add(`The loop ended with ${count} of ${wiresInto[index]!.length} Paths waiting at ${ids[index]}`)
    }
    for (const index of played.passesLeftWaiting) found.add(`A pass of a Repeat ended with Paths waiting at ${ids[index]}`)
    for (const index of played.staleReads) found.add(`${ids[index]} read a shared number not drawn since its pass began`)
    for (const { node, arrivedBy } of played.completions) {
      if (arrivedBy.length > 1) completedWaitForAll = true
      if (arrivedBy.join() !== wiresInto[node]!.join()) {
        found.add(`${ids[node]} completed without exactly one Path from each wire into it`)
      }
    }
    // Said as what must hold, so that a figure that is not a number fails too.
    if (!(played.mostPaths <= boardBudget.paths.most)) {
      found.add(`${played.mostPaths} Paths ran at once, and the Analyser counts ${boardBudget.paths.most} at most`)
    }
    for (const [key, pair] of unwarned) {
      if (played.together.has(key)) {
        found.add(`${pair} ran at once on the same property of a shared Cocoon, with no collision warning`)
      }
    }
    levels.watch(played)
    const seconds = played.milliseconds / 1000
    const within = seconds >= loopLength.shortest - TOLERANCE && seconds <= loopLength.longest + TOLERANCE
    if (played.ended && !within) {
      found.add(`The loop took ${seconds} seconds, and the Loop Length is ${loopLength.shortest} to ${loopLength.longest}`)
    }
  }
  for (let i = 0; i < plays; i++) compare(play(animation, random))
  // A way to a Change with no Set on it may not have been taken yet, which would make its level unknown.
  for (let i = 0; i < MOST_PLAYS_FOR_LEVELS && levels.past().length > 0; i++) levels.lookForUnknown(i)
  for (const contradiction of levels.past()) found.add(contradiction)
  return { contradictions: [...found], completedWaitForAll }
}

/** How many more plays to look for a way on which a level is unknown, before saying that the Analyser missed a warning. */
const MOST_PLAYS_FOR_LEVELS = 2000

/**
 * Watches for a Change that goes past 0 or 255 from a known level with no
 * warning. Going by what is seen, a level is known when a Set made it so
 * earlier in the loop, and neither that Set nor any Node that has moved it
 * since, nor the Change, may run beside another on it: those have a collision
 * warning. One play in which the level is unknown at a Change is enough for the
 * Analyser to be right to say nothing of it. `ids` are those the warnings give:
 * the Effect's, for a Node that came from one.
 *
 * Like a Collision, whether a level is known is read from the flow and not from
 * how long anything takes: the Analyser says nothing either when the way that
 * leaves the level unknown is one there would never be time for.
 */
function watchLevels(animation: Animation, ids: string[], collisions: Set<string>, problems: Problem[], random: Random) {
  const warned = new Set(problems.filter((p) => p.kind === 'changeMightReachLimit').map((p) => p.nodeId))
  const contested = new Set<string>()
  animation.nodes.forEach((one, a) =>
    animation.nodes.forEach((other, b) => {
      if (!actOnTheSame(animation, one, other) || !collisions.has(pairOf(ids[a]!, ids[b]!))) return
      if (!('target' in one) || !('target' in other)) return
      const covered = cocoonsOf(other.target, animation)
      for (const cocoon of cocoonsOf(one.target, animation)) if (covered.includes(cocoon)) contested.add(`${a} ${cocoon}`)
    }),
  )
  const unknown = new Set<string>()
  const past = new Map<string, string>()
  const passes = new Map<number, number>()
  const watch = ({ moves, passes: ran }: Played, possible = true) => {
    if (possible) for (const [repeat, count] of ran) passes.set(repeat, Math.max(passes.get(repeat) ?? 0, count))
    for (const { node, cocoon, since, unheld } of moves) {
      if (!('amount' in animation.nodes[node]!) || warned.has(ids[node])) continue
      const key = `${node} ${cocoon}`
      if (!since || [...since, node].some((mover) => contested.has(`${mover} ${cocoon}`))) unknown.add(key)
      else if (possible && (unheld < 0 || unheld > 255)) past.set(key, `${ids[node]} took a known level to ${unheld}, with no warning that it could`)
    }
  }
  return {
    watch: (played: Played) => watch(played),
    /** One more play, of a kind that takes ways hardly ever taken otherwise. */
    lookForUnknown(attempt: number) {
      const untimed = attempt % 4 < 2 ? passes : undefined
      watch(play(animation, random, { stubborn: attempt % 2 === 0, untimed }), !untimed)
    },
    past: () => [...past].filter(([key]) => !unknown.has(key)).map(([, contradiction]) => contradiction),
  }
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
    case 'start':
    case 'draw':
    case 'wait':
    case 'waitForAll':
    case 'setMotor':
    case 'setBrightness':
    case 'changeMotor':
    case 'changeBrightness':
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
 * output in the order the wires were drawn. Where it does not, `lost` says so:
 * a wire missing from the Animation is one no play of it could miss. The draw
 * steps between an output and what is wired to it are in no Script.
 */
function matchToScript(script: Script, animation: Animation): { ids: string[]; lost: string[] } {
  const ids: string[] = []
  const lost: string[] = []
  ids[animation.start] = script.nodes.find((node) => node.type === 'start')!.id
  const pending = [animation.start]
  const pastDraws = (indexes: number[]): number[] => {
    const only = indexes.length === 1 ? animation.nodes[indexes[0]!] : undefined
    if (only?.type !== 'draw') return indexes
    ids[indexes[0]!] = 'a draw step'
    return pastDraws(only.next)
  }
  for (const index of pending) {
    const node = script.nodes.find((candidate) => candidate.id === ids[index])!
    const lists = listsOf(animation.nodes[index]!)
    outputsOf(node).forEach(({ name }, i) => {
      const wired = script.wires
        .filter((wire) => wire.from.nodeId === node.id && wire.from.output === name)
        .map((wire) => wire.to.nodeId)
      const indexes = pastDraws(lists[i]?.indexes ?? [])
      indexes.slice(0, wired.length).forEach((to, j) => {
        if (ids[to] !== undefined) return
        ids[to] = wired[j]!
        pending.push(to)
      })
      if (indexes.map((to) => ids[to]).join() !== wired.join()) {
        lost.push(`The Animation does not hold the wires that leave ${node.id} by ${name}`)
      }
    })
  }
  return { ids, lost }
}

/** Whether two Nodes set or change the same property and share a Cocoon, by the layout in the file. */
function actOnTheSame(animation: Animation, one: AnimationNode, other: AnimationNode): boolean {
  if (!('target' in one) || !('target' in other) || propertyOf(one) !== propertyOf(other)) return false
  const covered = cocoonsOf(other.target, animation)
  return cocoonsOf(one.target, animation).some((cocoon) => covered.includes(cocoon))
}
