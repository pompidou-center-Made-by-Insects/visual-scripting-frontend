import { describe, expect, it } from 'vitest'
import type { Animation, AnimationNode, AnimationNumber } from '../animation'
import { seededRandom } from './random'
import { play, type Played, type PlayOptions } from './simulator'

const animation = (...nodes: AnimationNode[]): Animation => ({
  version: 1,
  mobile: { cocoons: 5, branches: [[0, 1, 2], [3, 4]] },
  start: 0,
  nodes,
})
const start = (...next: number[]): AnimationNode => ({ type: 'start', next })
const wait = (duration: AnimationNumber, ...next: number[]): AnimationNode => ({ type: 'wait', duration, next })
const set = (duration: AnimationNumber, ...next: number[]): AnimationNode => ({
  type: 'setBrightness',
  target: { mobile: true },
  value: 200,
  duration,
  easing: 'linear',
  next,
})
const waitForAll = (arrivals: number, ...next: number[]): AnimationNode => ({ type: 'waitForAll', arrivals, next })

const playOf = (...nodes: AnimationNode[]) => play(animation(...nodes), seededRandom(1))
/** Many plays, each with its own seed: what randomness can lead to. */
const playsOf = (...nodes: AnimationNode[]): Played[] =>
  Array.from({ length: 200 }, (_, seed) => play(animation(...nodes), seededRandom(seed)))
const distinct = (values: number[]) => [...new Set(values)].sort((a, b) => a - b)

describe('playing an Animation', () => {
  it('plays Nodes one after another, each Wait and Set holding its Path for its duration', () => {
    const played = playOf(start(1), wait(2.5, 2), set(0.75, 3), set(0))

    expect(played.ended).toBe(true)
    expect(played.milliseconds).toBe(3250)
    expect(played.mostPaths).toBe(1)
    expect([...played.together]).toEqual([])
  })

  it('begins every entry of `next` at once, and ends when the last Path has', () => {
    const played = playOf(start(1, 2, 3), wait(1), wait(3), wait(2))

    expect(played.milliseconds).toBe(3000)
    expect(played.mostPaths).toBe(3)
    expect([...played.together].sort()).toEqual(['1 2', '1 3', '2 3'])
  })

  it('has a Path run alongside only the Nodes it overlaps in time', () => {
    // Node 3 begins 1 second in, when Node 2 has 2 seconds left; Node 4 begins once Node 2 has ended.
    const played = playOf(start(1, 2), wait(1, 3), wait(3), wait(4, 4), wait(1))

    expect([...played.together].sort()).toEqual(['1 2', '2 3'])
    expect(played.milliseconds).toBe(6000)
  })

  it('runs a Node once for every Path that begins it, alongside itself', () => {
    const played = playOf(start(1, 2), wait(1, 3), wait(2, 3), wait(5))

    expect([...played.together]).toContain('3 3')
    expect(played.milliseconds).toBe(7000)
  })

  it('advances simultaneous Paths in a random order', () => {
    // Two instant Sets, then one more on each Path: either second Set can run while the other first one still waits its turn.
    const seen = new Set(playsOf(start(1, 2), set(0, 3), set(0, 4), set(0), set(0)).flatMap((p) => [...p.together]))

    expect(seen).toContain('2 3')
    expect(seen).toContain('1 4')
  })

  it('stops, not ended, when the Animation never would', () => {
    expect(playOf(start(1), set(0, 1)).ended).toBe(false)
  })
})

describe('playing random durations', () => {
  it('draws in steps of 0.05 seconds, both ends included', () => {
    const lengths = playsOf(start(1), wait({ min: 0.05, max: 0.3 })).map((p) => p.milliseconds)
    expect(distinct(lengths)).toEqual([50, 100, 150, 200, 250, 300])
  })

  it('reaches both ends of a range that is not a whole number of steps', () => {
    const lengths = playsOf(start(1), set({ min: 0.01, max: 0.08 })).map((p) => p.milliseconds)
    expect(distinct(lengths)).toEqual([10, 60, 80])
  })
})

describe('playing a Random Choice', () => {
  it('takes exactly one option, by weight, and begins all it leads to', () => {
    const plays = playsOf(
      start(1),
      { type: 'randomChoice', options: [{ weight: 3, next: [2, 3] }, { weight: 1, next: [] }] },
      wait(1),
      wait(2),
    )

    expect(distinct(plays.map((p) => p.milliseconds))).toEqual([0, 2000])
    expect(distinct(plays.map((p) => p.mostPaths))).toEqual([1, 2])
    const taken = plays.filter((p) => p.milliseconds === 2000).length
    expect(taken).toBeGreaterThan(120)
    expect(taken).toBeLessThan(180)
  })
})

describe('playing a Repeat', () => {
  it('begins Body again only when every Path of the pass has ended, then Done', () => {
    const played = playOf(
      start(1),
      { type: 'repeat', count: 3, body: [2, 3], done: [5] },
      wait(1),
      wait(2, 4),
      wait(0.5),
      wait(10),
    )

    expect(played.milliseconds).toBe(3 * 2500 + 10000)
    // No Node of one pass beside the next pass or Done.
    expect([...played.together]).toEqual(['2 3'])
    expect(played.mostPaths).toBe(2)
  })

  it('goes straight to Done when Body is empty', () => {
    const played = playOf(start(1), { type: 'repeat', count: 200, body: [], done: [2] }, wait(1))
    expect(played).toMatchObject({ ended: true, milliseconds: 1000 })
  })

  it('draws a random count once, and holds it for all the passes', () => {
    const plays = playsOf(start(1), { type: 'repeat', count: { min: 2, max: 4 }, body: [2], done: [] }, wait(1))
    expect(distinct(plays.map((p) => p.milliseconds))).toEqual([2000, 3000, 4000])
  })

  it('counts the Paths of an inner Done towards the outer pass', () => {
    const played = playOf(
      start(1),
      { type: 'repeat', count: 2, body: [2], done: [] },
      { type: 'repeat', count: 3, body: [3], done: [4] },
      wait(1),
      wait(5),
    )
    expect(played.milliseconds).toBe(2 * (3 * 1000 + 5000))
    expect([...played.together]).toEqual([])
  })
})

describe('playing a Repeat for some seconds', () => {
  const timed = (seconds: AnimationNumber, body: number[], ...done: number[]): AnimationNode => ({ type: 'repeat', seconds, body, done })

  it('begins another pass while less than the time has gone by, and never cuts one off', () => {
    // Passes begin at 0, 2 and 4 seconds; at 6 the time is up.
    expect(playOf(start(1), timed(5, [2], 3), wait(2), wait(10)).milliseconds).toBe(6000 + 10000)
  })

  it('begins no other pass when exactly the time has gone by', () => {
    expect(playOf(start(1), timed(4, [2]), wait(2)).milliseconds).toBe(4000)
  })

  it('always runs one pass', () => {
    expect(playOf(start(1), timed(0, [2]), wait(3)).milliseconds).toBe(3000)
  })

  it('counts the time from when the Repeat began, not the Animation', () => {
    expect(playOf(start(1), wait(3, 2), timed(4, [3]), wait(2)).milliseconds).toBe(3000 + 4000)
  })

  it('settles a random time once', () => {
    const plays = playsOf(start(1), timed({ min: 1, max: 2 }, [2]), wait(0.5))
    expect(distinct(plays.map((p) => p.milliseconds))).toEqual([1000, 1500, 2000])
  })

  it('reads a slot once, when it begins, whatever is drawn during its passes', () => {
    const draw = (number: number, next: number): AnimationNode => ({ type: 'draw', slot: 0, min: number, max: number, step: 0.05, next: [next] })
    const played = playOf(start(1), draw(2, 2), timed({ shared: 0 }, [3]), draw(9, 4), wait(1))
    expect(played.milliseconds).toBe(2000)
  })
})

describe('playing a shared number', () => {
  const draw = (min: number, max: number, step: 1 | 0.05, ...next: number[]): AnimationNode => ({ type: 'draw', slot: 0, min, max, step, next })

  it('is the same for every Node that reads it, in the steps it was drawn in', () => {
    const plays = playsOf(start(1), draw(0.05, 0.3, 0.05, 2), wait({ shared: 0 }, 3), wait({ shared: 0 }))

    expect(distinct(plays.map((p) => p.milliseconds))).toEqual([100, 200, 300, 400, 500, 600])
    expect(plays.flatMap((p) => [...p.staleReads])).toEqual([])
  })

  it('changes when a pass draws it again', () => {
    const plays = playsOf(start(1), { type: 'repeat', count: 2, body: [2], done: [] }, draw(1, 2, 1, 3), wait({ shared: 0 }))

    // The two passes can differ: 1 and 2 seconds make 3.
    expect(distinct(plays.map((p) => p.milliseconds))).toEqual([2000, 3000, 4000])
  })

  it('records a Node that reads it before it is drawn, or in a pass that has not drawn it', () => {
    expect([...playOf(start(1), wait({ shared: 0 })).staleReads]).toEqual([1])

    const kept = playOf(start(1), draw(1, 2, 1, 2), { type: 'repeat', count: 2, body: [3], done: [] }, wait({ shared: 0 }))
    expect([...kept.staleReads]).toEqual([3])
  })
})

describe('playing a Wait for All', () => {
  it('begins `next` once, at the latest arrival, and its count goes back to 0', () => {
    const played = playOf(start(1, 2), wait(1, 3), wait(3, 3), waitForAll(2, 4), wait(1))

    expect(played.milliseconds).toBe(4000)
    expect(played.mostPaths).toBe(2)
    expect(played.counts).toEqual(new Map([[3, 0]]))
    expect(played.completions).toEqual([{ node: 3, arrivedBy: ['1.next[0]', '2.next[0]'] }])
  })

  it('leaves a Path waiting when not enough arrive', () => {
    const played = playOf(start(1), wait(1, 2), waitForAll(2, 3), wait(1))

    expect(played).toMatchObject({ ended: true, milliseconds: 1000, completions: [] })
    expect(played.counts).toEqual(new Map([[2, 1]]))
  })

  it('says which reference each Path arrived by, so two by one wire do not pass for one by each', () => {
    const played = playOf(start(1, 1, 2), wait(1, 3), wait(5, 3), waitForAll(2))

    expect(played.completions).toEqual([{ node: 3, arrivedBy: ['1.next[0]', '1.next[0]'] }])
    expect(played.counts).toEqual(new Map([[3, 1]]))
  })

  it('has what follows belong to the pass it was reached in', () => {
    const played = playOf(
      start(1),
      { type: 'repeat', count: 2, body: [2, 3], done: [5] },
      wait(1, 4),
      wait(2, 4),
      waitForAll(2, 6),
      wait(10),
      wait(1),
    )

    expect(played.milliseconds).toBe(2 * 3000 + 10000)
    expect([...played.together]).toEqual(['2 3'])
    expect(played.passesLeftWaiting).toEqual([])
  })

  it('records a pass that ends with a Wait for All part-way through its count', () => {
    // Each pass brings one Path of the two, so the second pass completes what the first left waiting.
    const played = playOf(start(1), { type: 'repeat', count: 2, body: [2], done: [] }, wait(1, 3), waitForAll(2))

    expect(played.counts).toEqual(new Map([[3, 0]]))
    expect(played.passesLeftWaiting).toEqual([3])
  })
})

describe('playing the levels', () => {
  type Act = Extract<AnimationNode, { target: unknown }>
  const first = { cocoon: 0 }
  const to = (value: AnimationNumber, given: Partial<Act> = {}): Act =>
    ({ type: 'setBrightness', target: first, value, duration: 0, easing: 'linear', next: [], ...given }) as Act
  const by = (direction: 'up' | 'down', amount: AnimationNumber, given: Partial<Act> = {}): Act =>
    ({ type: 'changeBrightness', target: first, direction, amount, duration: 0, easing: 'linear', next: [], ...given }) as Act
  /** Where every Set and Change took the first Cocoon, but for a first Set, which begins at any level. */
  const movesOf = (played: Played) => played.moves.slice(1).map(({ node, from, to: end }) => [node, from, end])

  it('moves a level by the amount, up or down, from where it is', () => {
    expect(movesOf(playOf(start(1), to(100, { next: [2] }), by('up', 30, { next: [3] }), by('down', 50)))).toEqual([
      [2, 100, 130],
      [3, 130, 80],
    ])
  })

  it('holds the end to 0–255', () => {
    expect(movesOf(playOf(start(1), to(200, { next: [2] }), by('up', 100, { next: [3] }), by('down', 255, { next: [4] }), by('down', 1)))).toEqual([
      [2, 200, 255],
      [3, 255, 0],
      [4, 0, 0],
    ])
  })

  it('takes each Cocoon from its own level, and leaves the other property and the other Cocoons alone', () => {
    const played = playOf(
      start(1),
      to(10, { next: [2] }),
      to(20, { target: { cocoon: 3 }, next: [3] }),
      to(90, { type: 'setMotor', target: { mobile: true }, next: [4] }),
      by('up', 5, { target: { mobile: true }, next: [5] }),
      by('down', 1, { type: 'changeMotor', target: { branch: 1 } }),
    )
    const of = (node: number) => played.moves.filter((move) => move.node === node)

    expect(of(4).map((move) => move.cocoon)).toEqual([0, 1, 2, 3, 4])
    expect([of(4)[0], of(4)[3]]).toMatchObject([{ from: 10, to: 15 }, { from: 20, to: 25 }])
    expect(of(5)).toMatchObject([
      { property: 'motorSpeed', cocoon: 3, from: 90, to: 89 },
      { property: 'motorSpeed', cocoon: 4, from: 90, to: 89 },
    ])
  })

  it('has a Change that begins during another start from where that had got to, without adding the amounts', () => {
    // 100 over 10 seconds has gone 40 of the way after 4; the rest of it never happens.
    const played = playOf(start(1), to(0, { next: [2, 3] }), by('up', 100, { duration: 10, next: [5] }), wait(4, 4), by('up', 10, { duration: 2 }), by('up', 1))

    expect(movesOf(played)).toEqual([
      [2, 0, 100],
      [4, 40, 50],
      [5, 50, 51],
    ])
    // The Change cut short still holds its Path for its whole duration.
    expect(played.milliseconds).toBe(10000)
  })

  it('has a Set cancel a Change, and a Change a Set', () => {
    const cutShort = (long: Act, short: Act) => movesOf(playOf(start(1), to(0, { next: [2, 3] }), long, wait(1, 4), short))

    expect(cutShort(by('up', 100, { duration: 4 }), to(7))).toEqual([[2, 0, 100], [4, 25, 7]])
    expect(cutShort(to(200, { duration: 4 }), by('down', 20))).toEqual([[2, 0, 200], [4, 50, 30]])
  })

  it('draws an amount that varies per use for each Cocoon, and reads a shared one once for all', () => {
    const everywhere = { target: { mobile: true } } as const
    const amountsOf = (played: Played, node: number) =>
      played.moves.filter((move) => move.node === node).map((move) => move.to - move.from)
    const own = playsOf(start(1), to(0, { ...everywhere, next: [2] }), by('up', { min: 10, max: 20 }, everywhere)).map((p) => amountsOf(p, 2))

    expect(own.some((amounts) => new Set(amounts).size > 1)).toBe(true)
    expect(own.flat().every((amount) => amount >= 10 && amount <= 20)).toBe(true)

    const shared = playsOf(
      start(1),
      to(100, { ...everywhere, next: [2] }),
      { type: 'draw', slot: 0, min: 10, max: 20, step: 1, next: [3, 4] },
      by('up', { shared: 0 }, { target: { branch: 0 } }),
      by('down', { shared: 0 }, { target: { branch: 1 } }),
    )
    for (const played of shared) {
      const [up] = amountsOf(played, 3)
      expect(amountsOf(played, 3)).toEqual([up, up, up])
      expect(amountsOf(played, 4)).toEqual([-up!, -up!])
    }
  })

  it('says where a Change would go with no limits, and what moved the level since the latest Set', () => {
    const { moves } = playOf(start(1), by('up', 0, { next: [2] }), to(200, { next: [3] }), by('up', 100, { next: [4] }), by('down', 1))

    expect(moves.map(({ since }) => since)).toEqual([null, null, [2], [2, 3]])
    expect(moves.slice(1).map(({ unheld }) => unheld)).toEqual([200, 300, 254])
  })

  it('takes the same option of a Random Choice every time in a stubborn loop', () => {
    const choosing = animation(
      start(1),
      { type: 'repeat', count: 8, body: [2], done: [] },
      { type: 'randomChoice', options: [{ weight: 1, next: [3] }, { weight: 1, next: [4] }] },
      by('up', 1),
      by('up', 1),
    )
    const taken = (stubborn: boolean) =>
      Array.from({ length: 30 }, (_, seed) => new Set(play(choosing, seededRandom(seed), { stubborn }).moves.map(({ node }) => node)).size)

    expect(Math.max(...taken(false))).toBe(2)
    expect(taken(true)).toEqual(taken(true).map(() => 1))
  })

  it('runs any number of passes of a Repeat for some seconds, up to the most it is given, in an untimed loop', () => {
    const passing = animation(start(1), { type: 'repeat', seconds: 2, body: [2], done: [] }, wait(1))
    const passesIn = (options: PlayOptions) =>
      distinct(Array.from({ length: 60 }, (_, seed) => play(passing, seededRandom(seed), options).passes.get(1)!))

    expect(passesIn({})).toEqual([2])
    expect(passesIn({ untimed: new Map([[1, 4]]) })).toEqual([1, 2, 3, 4])
  })

  it('begins at any level, since levels carry over from the loop before', () => {
    expect(new Set(playsOf(start(1), by('up', 0)).map((p) => p.moves[0]!.from)).size).toBeGreaterThan(20)
  })

  it('records a Change that reads a slot not drawn yet, whatever its Target covers', () => {
    expect([...playOf(start(1), by('up', { shared: 0 })).staleReads]).toEqual([1])
    const none = play({ ...animation(start(1), by('up', { shared: 0 }, { target: { branch: 0 } })), mobile: { cocoons: 1, branches: [[]] } }, seededRandom(1))
    expect([...none.staleReads]).toEqual([1])
  })
})
