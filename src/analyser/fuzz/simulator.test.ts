import { describe, expect, it } from 'vitest'
import type { Animation, AnimationNode, AnimationNumber } from '../animation'
import { seededRandom } from './random'
import { play, type Played } from './simulator'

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
