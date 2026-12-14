import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import { BODY, DONE } from '../script/catalog'
import { analyse } from './analyse'
import { node, script, wire } from './testing'

const analysisOf = (s: Parameters<typeof analyse>[0]) => analyse(s, unoR3)

const start = node('start', 'start', {})
const wait = (id: string, seconds: number) => node(id, 'wait', { duration: seconds })
const waitForAll = (id: string) => node(id, 'waitForAll', {})
const repeat = (id: string, count: number) => node(id, 'repeat', { count })

/** A Random Choice whose options are named by the keys, with the given weights. */
const choice = (id: string, weights: Record<string, number>) =>
  node(id, 'randomChoice', { options: Object.entries(weights).map(([option, weight]) => ({ id: option, weight })) })

describe('exporting a Wait for All', () => {
  it('exports how many arrivals to wait for, one per wire into it, and where it continues', () => {
    const { animation, problems } = analysisOf(
      script({
        nodes: [start, wait('spin', 1), wait('glow', 3), waitForAll('both'), wait('after', 2)],
        wires: [
          wire('start', 'spin'),
          wire('start', 'glow'),
          wire('spin', 'both'),
          wire('glow', 'both'),
          wire('both', 'after'),
        ],
      }),
    )

    expect(problems).toEqual([])
    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1, 2] },
      { type: 'wait', duration: 1000, next: [3] },
      { type: 'wait', duration: 3000, next: [3] },
      { type: 'waitForAll', arrivals: 2, next: [4] },
      { type: 'wait', duration: 2000, next: [] },
    ])
  })

  it('counts every wire from one fork, three Paths as three arrivals, and ends the Path when nothing follows', () => {
    const { animation } = analysisOf(
      script({
        nodes: [start, wait('a', 1), wait('b', 2), wait('c', 3), waitForAll('all')],
        wires: [
          wire('start', 'a'),
          wire('start', 'b'),
          wire('start', 'c'),
          wire('a', 'all'),
          wire('b', 'all'),
          wire('c', 'all'),
        ],
      }),
    )

    expect(animation?.nodes[4]).toEqual({ type: 'waitForAll', arrivals: 3, next: [] })
  })

  it('does not count a wire from a Node that is not connected to Start, which is left out', () => {
    const { animation } = analysisOf(
      script({
        nodes: [start, wait('a', 1), wait('b', 2), wait('stray', 9), waitForAll('all')],
        wires: [wire('start', 'a'), wire('start', 'b'), wire('a', 'all'), wire('b', 'all'), wire('stray', 'all')],
      }),
    )

    expect(animation?.nodes[3]).toEqual({ type: 'waitForAll', arrivals: 2, next: [] })
  })

  it('counts one arrival for a Wait for All with a single wire into it', () => {
    const { animation, problems } = analysisOf(
      script({ nodes: [start, waitForAll('all')], wires: [wire('start', 'all')] }),
    )

    expect(problems).toEqual([])
    expect(animation?.nodes[1]).toEqual({ type: 'waitForAll', arrivals: 1, next: [] })
  })
})

describe('the Loop Length through a Wait for All', () => {
  const loopLengthOf = (s: Parameters<typeof analyse>[0]) => analysisOf(s).loopLength

  it('continues from the latest of the incoming Paths', () => {
    const loopLength = loopLengthOf(
      script({
        nodes: [start, wait('spin', 1), wait('glow', 3), waitForAll('both'), wait('after', 2)],
        wires: [
          wire('start', 'spin'),
          wire('start', 'glow'),
          wire('spin', 'both'),
          wire('glow', 'both'),
          wire('both', 'after'),
        ],
      }),
    )

    // The later Path arrives at 3 s, then 2 s more.
    expect(loopLength).toEqual({ shortest: 5000, longest: 5000, typical: 5000 })
  })

  it('takes the latest arrival in each of shortest, longest and typical when the Paths vary in length', () => {
    const loopLength = loopLengthOf(
      script({
        nodes: [
          start,
          // One Path takes 1 s or 10 s, the other always 5 s.
          choice('pick', { quick: 1, slow: 1 }),
          wait('quick', 1),
          wait('slow', 10),
          wait('joined', 0),
          wait('steady', 5),
          waitForAll('both'),
          wait('after', 2),
        ],
        wires: [
          wire('start', 'pick'),
          wire('pick', 'quick', 'quick'),
          wire('pick', 'slow', 'slow'),
          wire('quick', 'joined'),
          wire('slow', 'joined'),
          wire('joined', 'both'),
          wire('start', 'steady'),
          wire('steady', 'both'),
          wire('both', 'after'),
        ],
      }),
    )

    // Shortest: the steady Path is the later one, 5 s + 2 s. Longest: 10 s + 2 s.
    // Typical: the chosen Path averages 5.5 s, later than 5 s, + 2 s.
    expect(loopLength).toEqual({ shortest: 7000, longest: 12000, typical: 7500 })
  })

  it('is not held up by a Path that does not lead into the Wait for All, but still lasts as long as it', () => {
    const loopLength = loopLengthOf(
      script({
        nodes: [start, wait('a', 1), wait('b', 2), waitForAll('both'), wait('after', 1), wait('apart', 20)],
        wires: [
          wire('start', 'a'),
          wire('start', 'b'),
          wire('start', 'apart'),
          wire('a', 'both'),
          wire('b', 'both'),
          wire('both', 'after'),
        ],
      }),
    )

    expect(loopLength).toEqual({ shortest: 20000, longest: 20000, typical: 20000 })
  })

  it('counts the wait in every pass when the Paths split and join inside a Repeat Body', () => {
    const loopLength = loopLengthOf(
      script({
        nodes: [
          start,
          repeat('again', 3),
          wait('split', 0),
          wait('spin', 1),
          wait('glow', 3),
          waitForAll('both'),
          wait('after', 2),
          wait('finally', 4),
        ],
        wires: [
          wire('start', 'again'),
          wire('again', 'split', BODY),
          wire('split', 'spin'),
          wire('split', 'glow'),
          wire('spin', 'both'),
          wire('glow', 'both'),
          wire('both', 'after'),
          wire('again', 'finally', DONE),
        ],
      }),
    )

    // 3 passes of 3 s + 2 s, then 4 s.
    expect(loopLength).toEqual({ shortest: 19000, longest: 19000, typical: 19000 })
  })

  it('carries on through one Wait for All into another', () => {
    const loopLength = loopLengthOf(
      script({
        nodes: [start, wait('a', 1), wait('b', 4), wait('c', 2), waitForAll('first'), wait('mid', 3), waitForAll('second'), wait('end', 1)],
        wires: [
          wire('start', 'a'),
          wire('start', 'b'),
          wire('start', 'c'),
          wire('a', 'first'),
          wire('b', 'first'),
          wire('first', 'mid'),
          wire('mid', 'second'),
          wire('c', 'second'),
          wire('second', 'end'),
        ],
      }),
    )

    // first continues at 4 s, mid ends at 7 s, later than c at 2 s, then 1 s.
    expect(loopLength).toEqual({ shortest: 8000, longest: 8000, typical: 8000 })
  })
})
