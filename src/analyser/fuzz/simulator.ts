import type { Animation, AnimationEasing, AnimationNode, AnimationNumber, AnimationRepeat, AnimationTarget } from '../animation'
import type { Random } from './random'

/**
 * A simulator of the Mobile, for the fuzz and the tests of the Analyser: it
 * plays one loop of an exported Animation the way `docs/animation-format.md`
 * tells the firmware to, and records what it sees. It is a test tool, not a preview: nothing in the
 * editor may use it (ADR 3).
 *
 * It knows the Animation and nothing else. It must never import a rule of the
 * Analyser, nor reason about the graph: what the Analyser concludes from the
 * wires, this finds out by running them, so a mistake cannot be shared.
 *
 * - Time is counted in whole milliseconds, as the firmware will.
 * - Every Path begun is somewhere until its turn comes, even at a Node that
 *   takes no time. Of the Paths due at the same moment a random one goes first.
 * - A Path that begins a Wait for All ends there. A Path that runs a Repeat
 *   gives way to those of its passes, and carries on at Done.
 * - A slot is read when the Node reading it needs it, and holds what was last
 *   drawn into it, whichever Path drew it.
 * - Every property of every Cocoon has a level at every moment. The latest Set
 *   or Change to begin on it moves it, and cancels whatever was moving it, but
 *   one that is cancelled still occupies its Path for its duration.
 * - A loop begins with the levels the one before it left, which can be any.
 *
 * Nodes are named by their index in the Animation throughout.
 */
export interface Played {
  /** Whether every Path ended. `false` when the simulator gave up on an Animation that goes on and on. */
  ended: boolean
  /** How long the loop took. */
  milliseconds: number
  /** The most Paths running at once. */
  mostPaths: number
  /** Every two Nodes seen running at the same time, as `togetherKey` writes them. A Node may be seen beside itself. */
  together: Set<string>
  /** The count of every Wait for All when the loop ended: how many Paths were left waiting there. */
  counts: Map<number, number>
  /** Every time a Wait for All completed, and the references its Paths arrived by, sorted. See `Reference`. */
  completions: { node: number; arrivedBy: Reference[] }[]
  /** The Wait for Alls that a pass of a Repeat brought some Paths to and then ended, before they completed. */
  passesLeftWaiting: number[]
  /** Every Node that read a slot nothing had been drawn into since the pass it is in, or the loop, began. */
  staleReads: Set<number>
  /** Every time a Set or a Change began on a Cocoon, in order. */
  moves: Move[]
  /** The most passes seen in one run of each Repeat. */
  passes: Map<number, number>
}

export type Property = 'motorSpeed' | 'brightness'

/** What a Set or a Change does to one Cocoon. A later one on the same property can cut it short. */
export interface Move {
  node: number
  cocoon: number
  property: Property
  /** The level when it began. */
  from: number
  /** The level it ends at, if nothing cuts it short. */
  to: number
  /** The level it would end at if there were no limits: below 0 or above 255 where a Change is held to them. */
  unheld: number
  /**
   * The Nodes that moved this property of the Cocoon before it, from the latest Set of this loop on,
   * or `null` if none has set it in this loop, so that its level comes from the loop before.
   */
  since: number[] | null
}

/** The property a Node acts on, or `null` for a Node that acts on none. */
export function propertyOf(node: AnimationNode): Property | null {
  switch (node.type) {
    case 'setMotor':
    case 'changeMotor':
      return 'motorSpeed'
    case 'setBrightness':
    case 'changeBrightness':
      return 'brightness'
    default:
      return null
  }
}

/** The numbers of the Cocoons a Target covers, by the layout in the file. */
export function cocoonsOf(target: AnimationTarget, { mobile }: Animation): number[] {
  if ('cocoon' in target) return [target.cocoon]
  if ('branch' in target) return mobile.branches[target.branch]!
  return Array.from({ length: mobile.cocoons }, (_, cocoon) => cocoon)
}

/** One place in the file that names a Node to begin, such as `3.next[0]` or `5.options[1].next[0]`: one wire. */
export type Reference = string

/** Two Nodes seen running at once, whichever is given first. */
export const togetherKey = (a: number, b: number) => (a <= b ? `${a} ${b}` : `${b} ${a}`)

/** Far more than any Animation the generator can make takes. */
const MOST_STEPS = 100_000

/** A Path, at the Node it is running. */
interface Path {
  node: number
  /** When the Node finishes. */
  due: number
  /** The pass it belongs to, or `null` outside every Repeat. */
  pass: Pass | null
}

/** The passes of one run of a Repeat, one after another. */
interface Pass {
  repeat: number
  /** Asked as each pass ends: whether the Repeat begins another. */
  another: () => boolean
  /** Which pass this is, from 1. */
  number: number
  /** When this pass began, against `Slot.drawn`. */
  began: number
  /** How many Paths of this pass have not ended. */
  live: number
  /** The pass the Repeat itself is running in. */
  outer: Pass | null
}

/** The latest move of one property of one Cocoon: under way, or long over. */
interface Movement {
  from: number
  to: number
  began: number
  takes: number
  easing: AnimationEasing
  /** The Nodes that led to it, itself included: as `Move.since` for the next one. */
  since: number[] | null
}

/** What a slot holds, and when it was drawn, counted in passes begun and numbers drawn. */
interface Slot {
  number: number
  drawn: number
}

export interface PlayOptions {
  /**
   * Each Random Choice takes the same option every time it runs, for what
   * would hardly ever happen by chance in many passes of a Repeat.
   */
  stubborn?: boolean
  /**
   * The most passes to run of each Repeat that runs for some seconds, which
   * then runs any number up to it, whatever the time: not a loop the Mobile
   * could always play, but one its Nodes and wires allow.
   */
  untimed?: Map<number, number>
}

/** Plays one loop. */
export function play(animation: Animation, random: Random, { stubborn = false, untimed }: PlayOptions = {}): Played {
  const running: Path[] = []
  const arrived = new Map<number, { by: Reference; pass: Pass | null }[]>()
  animation.nodes.forEach((node, index) => {
    if (node.type === 'waitForAll') arrived.set(index, [])
  })
  let now = 0
  let mostPaths = 0
  const together = new Set<string>()
  const completions: Played['completions'] = []
  const passesLeftWaiting: number[] = []
  const slots = new Map<number, Slot>()
  const staleReads = new Set<number>()
  let ticks = 0
  const passes = new Map<number, number>()
  const habits = new Map<number, number>()
  const moves: Move[] = []
  const anyLevels = () =>
    Array.from({ length: animation.mobile.cocoons }, (): Movement => {
      const level = random.whole(0, 255)
      return { from: level, to: level, began: 0, takes: 0, easing: 'linear', since: null }
    })
  const movements: Record<Property, Movement[]> = { motorSpeed: anyLevels(), brightness: anyLevels() }

  /** A Set or a Change begins: the end level of each Cocoon is settled now, from where it is. */
  const move = (index: number, takes: number, read: ReadSlot) => {
    const node = animation.nodes[index]!
    const property = propertyOf(node)
    if (!property || !('target' in node)) return
    const number = forEachCocoon('amount' in node ? node.amount : node.value, random, read)
    for (const cocoon of cocoonsOf(node.target, animation)) {
      const before = movements[property][cocoon]!
      const from = levelAt(before, now)
      const unheld = 'amount' in node ? from + (node.direction === 'up' ? 1 : -1) * number() : number()
      const to = heldToLimits(unheld)
      const since = 'amount' in node ? before.since && [...before.since, index] : [index]
      movements[property][cocoon] = { from, to, began: now, takes, easing: node.easing, since }
      moves.push({ node: index, cocoon, property, from, to, unheld, since: before.since })
    }
  }

  /** What a Node in the given pass finds in a slot. */
  const readSlot = (index: number, pass: Pass | null) => (slot: number) => {
    const held = slots.get(slot)
    if (!held || (pass && held.drawn < pass.began)) staleReads.add(index)
    return held?.number ?? 0
  }

  const begin = (index: number, by: Reference, pass: Pass | null) => {
    const node = animation.nodes[index]!
    if (node.type === 'waitForAll') {
      const waiting = arrived.get(index)!
      waiting.push({ by, pass })
      if (waiting.length < node.arrivals) return
      completions.push({ node: index, arrivedBy: waiting.map((arrival) => arrival.by).sort() })
      arrived.set(index, [])
      beginAll(node.next, `${index}.next`, pass)
      return
    }
    for (const other of running) together.add(togetherKey(index, other.node))
    const takes = 'duration' in node ? drawnMilliseconds(node.duration, random, readSlot(index, pass)) : 0
    move(index, takes, readSlot(index, pass))
    running.push({ node: index, due: now + takes, pass })
    if (pass) pass.live++
  }

  const beginAll = (indexes: number[], list: string, pass: Pass | null) =>
    indexes.forEach((index, i) => begin(index, `${list}[${i}]`, pass))

  /** A Path of the pass has ended, having begun whatever follows it. The last one to end ends the pass. */
  const endPath = (pass: Pass | null) => {
    if (!pass) return
    pass.live--
    if (pass.live > 0) return
    for (const [index, waiting] of arrived) {
      if (waiting.some((arrival) => arrival.pass === pass)) passesLeftWaiting.push(index)
    }
    if (pass.another()) {
      beginPass(pass)
    } else {
      const node = animation.nodes[pass.repeat]!
      if (node.type === 'repeat') beginAll(node.done, `${pass.repeat}.done`, pass.outer)
      endPath(pass.outer)
    }
  }

  const beginPass = (pass: Pass) => {
    const node = animation.nodes[pass.repeat]!
    // Counted as a Path of its own while Body is being begun, so that a pass that begins nothing still ends.
    pass.live = 1
    pass.began = ++ticks
    pass.number++
    passes.set(pass.repeat, Math.max(passes.get(pass.repeat) ?? 0, pass.number))
    if (node.type === 'repeat') beginAll(node.body, `${pass.repeat}.body`, pass)
    endPath(pass)
  }

  /** Settles how long a Repeat goes on, now that it begins, and gives what decides whether another pass begins. */
  const passesOf = (node: AnimationRepeat, index: number, pass: Pass | null): Pass['another'] => {
    if (node.seconds !== undefined && untimed) {
      let more = random.whole(1, untimed.get(index) ?? 1) - 1
      return () => more-- > 0
    }
    if (node.seconds !== undefined) {
      const began = now
      const time = drawnMilliseconds(node.seconds, random, readSlot(index, pass))
      return () => now - began < time
    }
    let left = drawn(node.count, random, readSlot(index, pass)) - 1
    return () => left-- > 0
  }

  /** The Path has finished its Node: what follows begins at this moment. */
  const finish = ({ node: index, pass }: Path) => {
    const node = animation.nodes[index]!
    switch (node.type) {
      case 'repeat':
        // The Path has not ended: the pass it is in goes on until Done has been begun.
        beginPass({ repeat: index, another: passesOf(node, index, pass), number: 0, began: 0, live: 0, outer: pass })
        return
      case 'randomChoice': {
        const taken = (stubborn ? habits.get(index) : undefined) ?? drawnOption(node.options, random)
        habits.set(index, taken)
        beginAll(node.options[taken]!.next, `${index}.options[${taken}].next`, pass)
        break
      }
      case 'draw':
        slots.set(node.slot, { number: drawnInSteps(node.min, node.max, node.step, random), drawn: ++ticks })
        beginAll(node.next, `${index}.next`, pass)
        break
      case 'start':
      case 'wait':
      case 'waitForAll':
      case 'setMotor':
      case 'setBrightness':
      case 'changeMotor':
      case 'changeBrightness':
        beginAll(node.next, `${index}.next`, pass)
        break
      default:
        unplayed(node)
    }
    endPath(pass)
  }

  const observed = (ended: boolean): Played => ({
    ended,
    milliseconds: now,
    mostPaths,
    together,
    counts: new Map([...arrived].map(([index, waiting]) => [index, waiting.length])),
    completions,
    passesLeftWaiting,
    staleReads,
    moves,
    passes,
  })

  begin(animation.start, 'start', null)
  for (let step = 0; running.length > 0; step++) {
    if (step === MOST_STEPS) return observed(false)
    mostPaths = Math.max(mostPaths, running.length)
    now = Math.min(...running.map((path) => path.due))
    const next = random.pick(running.filter((path) => path.due === now))
    running.splice(running.indexOf(next), 1)
    finish(next)
  }
  return observed(true)
}

/** The compiler points here when a type of Node is not played: left out, its Path would end there unnoticed. */
function unplayed(node: never): never {
  throw new Error(`The simulator does not play ${JSON.stringify(node)}`)
}

type ReadSlot = (slot: number) => number

/** The level at a moment: a whole number, part-way too. */
function levelAt({ from, to, began, takes, easing }: Movement, now: number): number {
  if (now >= began + takes) return to
  return Math.round(from + (to - from) * eased(easing, (now - began) / takes))
}

/** How much of a move is done at a share of its time. The curves are the firmware's to choose; these are plain ones. */
function eased(easing: AnimationEasing, share: number): number {
  switch (easing) {
    case 'linear':
      return share
    case 'easeIn':
      return share ** 2
    case 'easeOut':
      return 1 - (1 - share) ** 2
    case 'easeInOut':
      return share ** 2 * (3 - 2 * share)
  }
}

const heldToLimits = (level: number) => Math.min(255, Math.max(0, level))

/** The value or amount for one Cocoon after another: a range is drawn for each, a slot read once for all. */
function forEachCocoon(number: AnimationNumber, random: Random, read: ReadSlot): () => number {
  if (typeof number === 'object' && 'min' in number) return () => drawn(number, random, read)
  const same = drawn(number, random, read)
  return () => same
}

/** A whole number: typed, read from a slot, or drawn from a range. */
function drawn(number: AnimationNumber, random: Random, read: ReadSlot): number {
  if (typeof number === 'number') return number
  if ('shared' in number) return read(number.shared)
  return drawnInSteps(number.min, number.max, 1, random)
}

/**
 * A number drawn in steps from the least it can be, and it can be the most.
 * How a draw is distributed is the firmware's to choose; this one favours both
 * ends, where the longest and the shortest loops are.
 */
function drawnInSteps(min: number, max: number, step: number, random: Random): number {
  if (random.chance(0.25)) return min
  if (random.chance(0.25)) return max
  return Math.min(max, min + step * random.whole(0, Math.ceil((max - min) / step)))
}

/** A duration. One that varies per use is drawn in steps of 0.05 seconds. */
function drawnMilliseconds(duration: AnimationNumber, random: Random, read: ReadSlot): number {
  if (typeof duration === 'number') return Math.round(duration * 1000)
  if ('shared' in duration) return Math.round(read(duration.shared) * 1000)
  return drawnInSteps(Math.round(duration.min * 1000), Math.round(duration.max * 1000), 50, random)
}

/** Which option is taken: each as often as its share of all the weights. */
function drawnOption(options: { weight: number }[], random: Random): number {
  let ticket = random.whole(1, options.reduce((total, option) => total + option.weight, 0))
  return options.findIndex((option) => (ticket -= option.weight) <= 0)
}
