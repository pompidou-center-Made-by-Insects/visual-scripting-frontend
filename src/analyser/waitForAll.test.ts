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

describe('a Wait for All that might never complete', () => {
  /** The errors about a Wait for All, as [Node, the other Nodes marked]. */
  const hangs = (s: Parameters<typeof analyse>[0]) =>
    analysisOf(s)
      .problems.filter((problem) => problem.kind === 'waitForAllMightNotComplete')
      .map((problem) => [problem.nodeId, problem.relatedNodeIds])

  describe('because of a Random Choice', () => {
    it('is an error on the Wait for All when a Random Choice can bypass it while another Path waits there', () => {
      const { animation, problems, loopLength } = analysisOf(
        script({
          nodes: [start, wait('steady', 1), choice('pick', { on: 1, skip: 1 }), wait('maybe', 2), waitForAll('both')],
          wires: [
            wire('start', 'steady'),
            wire('steady', 'both'),
            wire('start', 'pick'),
            wire('pick', 'maybe', 'on'),
            wire('maybe', 'both'),
          ],
        }),
      )

      expect(problems).toEqual([
        {
          severity: 'error',
          kind: 'waitForAllMightNotComplete',
          message:
            'Wait for All might never complete: a Random Choice can send its Path another way while other Paths wait here. Bring every option of the Random Choice back together before the Wait for All.',
          nodeId: 'both',
          relatedNodeIds: ['pick'],
        },
      ])
      // It blocks export, and a pass that can hang has no length.
      expect(animation).toBeNull()
      expect(loopLength).toBeNull()
    })

    it('accepts a Random Choice whose options all come back together before the Wait for All', () => {
      const { animation, problems } = analysisOf(
        script({
          nodes: [
            start,
            wait('steady', 1),
            choice('pick', { quick: 1, slow: 3 }),
            wait('quick', 1),
            wait('slow', 4),
            wait('joined', 0),
            waitForAll('both'),
          ],
          wires: [
            wire('start', 'steady'),
            wire('steady', 'both'),
            wire('start', 'pick'),
            wire('pick', 'quick', 'quick'),
            wire('pick', 'slow', 'slow'),
            wire('quick', 'joined'),
            wire('slow', 'joined'),
            wire('joined', 'both'),
          ],
        }),
      )

      expect(problems).toEqual([])
      expect(animation?.nodes).toContainEqual({ type: 'waitForAll', arrivals: 2, next: [] })
    })

    it('is an error when the options arrive by wires of their own, since only one of them ever brings a Path', () => {
      expect(
        hangs(
          script({
            nodes: [start, wait('steady', 1), choice('pick', { quick: 1, slow: 1 }), wait('quick', 1), wait('slow', 4), waitForAll('both')],
            wires: [
              wire('start', 'steady'),
              wire('steady', 'both'),
              wire('start', 'pick'),
              wire('pick', 'quick', 'quick'),
              wire('pick', 'slow', 'slow'),
              wire('quick', 'both'),
              wire('slow', 'both'),
            ],
          }),
        ),
      ).toEqual([['both', ['pick']]])
    })

    it('accepts a Random Choice before the Paths split, which takes all of them or none', () => {
      const { problems } = analysisOf(
        script({
          nodes: [start, choice('pick', { on: 1, skip: 2 }), wait('split', 0), wait('a', 1), wait('b', 2), waitForAll('both'), wait('other', 3)],
          wires: [
            wire('start', 'pick'),
            wire('pick', 'split', 'on'),
            wire('pick', 'other', 'skip'),
            wire('split', 'a'),
            wire('split', 'b'),
            wire('a', 'both'),
            wire('b', 'both'),
          ],
        }),
      )

      expect(problems).toEqual([])
    })

    it('marks the Random Choice that skips, not one further back that only leads to it', () => {
      expect(
        hangs(
          script({
            nodes: [
              start,
              wait('steady', 1),
              choice('earlier', { one: 1, two: 1 }),
              wait('one', 1),
              choice('pick', { on: 1, skip: 1 }),
              waitForAll('both'),
            ],
            wires: [
              wire('start', 'steady'),
              wire('steady', 'both'),
              wire('start', 'earlier'),
              wire('earlier', 'one', 'one'),
              wire('earlier', 'pick', 'two'),
              wire('one', 'pick'),
              wire('pick', 'both', 'on'),
            ],
          }),
        ),
      ).toEqual([['both', ['pick']]])
    })
  })

  describe('because two Paths arrive by the same wire', () => {
    it('is an error on the Wait for All, marking the fork whose Paths meet again before it', () => {
      const { animation, problems } = analysisOf(
        script({
          nodes: [start, wait('a', 1), wait('b', 2), wait('meet', 0), wait('c', 3), waitForAll('all')],
          wires: [
            // The Paths through a and b both go on through meet, and so by one wire.
            wire('start', 'a'),
            wire('start', 'b'),
            wire('a', 'meet'),
            wire('b', 'meet'),
            wire('meet', 'all'),
            wire('start', 'c'),
            wire('c', 'all'),
          ],
        }),
      )

      expect(problems).toEqual([
        {
          severity: 'error',
          kind: 'waitForAllMightNotComplete',
          message:
            'Wait for All might never complete: two Paths that split at Start can arrive by the same wire, and it waits for one Path from each wire. Give each of those Paths its own wire into the Wait for All.',
          nodeId: 'all',
          relatedNodeIds: ['start'],
        },
      ])
      expect(animation).toBeNull()
    })

    it('is an error even when that wire is the only one into the Wait for All', () => {
      expect(
        hangs(
          script({
            nodes: [start, wait('split', 1), wait('a', 1), wait('b', 2), wait('meet', 0), waitForAll('all')],
            wires: [
              wire('start', 'split'),
              wire('split', 'a'),
              wire('split', 'b'),
              wire('a', 'meet'),
              wire('b', 'meet'),
              wire('meet', 'all'),
            ],
          }),
        ),
      ).toEqual([['all', ['split']]])
    })

    it('is an error when the Paths split twice over, so the whole fork runs twice at once', () => {
      expect(
        hangs(
          script({
            nodes: [start, wait('late', 1), wait('split', 0), wait('a', 1), wait('b', 2), waitForAll('both')],
            wires: [
              wire('start', 'split'),
              wire('start', 'late'),
              wire('late', 'split'),
              wire('split', 'a'),
              wire('split', 'b'),
              wire('a', 'both'),
              wire('b', 'both'),
            ],
          }),
        ),
      ).toEqual([['both', ['start']]])
    })
  })

  describe('because of a Repeat Body', () => {
    it('is an error when the Paths split outside the Body and the Wait for All is inside it', () => {
      const { animation, problems } = analysisOf(
        script({
          nodes: [start, wait('outside', 1), repeat('again', 3), wait('inside', 1), waitForAll('both')],
          wires: [
            wire('start', 'outside'),
            wire('outside', 'both'),
            wire('start', 'again'),
            wire('again', 'inside', BODY),
            wire('inside', 'both'),
          ],
        }),
      )

      expect(problems).toEqual([
        {
          severity: 'error',
          kind: 'waitForAllMightNotComplete',
          message:
            'Wait for All might never complete: one of the Paths it waits for runs inside the Body of a Repeat and another does not. Keep the Wait for All and the place where its Paths split on the same side of the Body.',
          nodeId: 'both',
          relatedNodeIds: ['again'],
        },
      ])
      expect(animation).toBeNull()
    })

    it('is an error when one Path comes from Body and another from Done of the same Repeat', () => {
      expect(
        hangs(
          script({
            nodes: [start, repeat('again', 2), wait('pass', 1), wait('after', 1), waitForAll('both')],
            wires: [
              wire('start', 'again'),
              wire('again', 'pass', BODY),
              wire('again', 'after', DONE),
              wire('pass', 'both'),
              wire('after', 'both'),
            ],
          }),
        ),
      ).toEqual([['both', ['again']]])
    })

    it('is an error when the Paths split and join inside the Body but are also begun from outside it', () => {
      expect(
        hangs(
          script({
            nodes: [start, repeat('again', 2), wait('split', 0), wait('a', 1), wait('b', 2), waitForAll('both')],
            wires: [
              wire('start', 'again'),
              wire('again', 'split', BODY),
              wire('start', 'split'),
              wire('split', 'a'),
              wire('split', 'b'),
              wire('a', 'both'),
              wire('b', 'both'),
            ],
          }),
        ),
      ).toEqual([['both', ['again']]])
    })

    it('accepts Paths that split and join inside the same Body, also within a Repeat inside another', () => {
      const { animation, problems } = analysisOf(
        script({
          nodes: [start, repeat('outer', 2), repeat('inner', 3), wait('split', 0), wait('a', 1), wait('b', 2), waitForAll('both')],
          wires: [
            wire('start', 'outer'),
            wire('outer', 'inner', BODY),
            wire('inner', 'split', BODY),
            wire('split', 'a'),
            wire('split', 'b'),
            wire('a', 'both'),
            wire('b', 'both'),
          ],
        }),
      )

      expect(problems).toEqual([])
      expect(animation?.nodes[6]).toEqual({ type: 'waitForAll', arrivals: 2, next: [] })
    })

    it('accepts Paths that split straight from Body and join inside it', () => {
      expect(
        hangs(
          script({
            nodes: [start, repeat('again', 2), wait('a', 1), wait('b', 2), waitForAll('both')],
            wires: [
              wire('start', 'again'),
              wire('again', 'a', BODY),
              wire('again', 'b', BODY),
              wire('a', 'both'),
              wire('b', 'both'),
            ],
          }),
        ),
      ).toEqual([])
    })

    it('accepts a whole Repeat on one of the Paths, joined from its Done', () => {
      expect(
        hangs(
          script({
            nodes: [start, wait('steady', 1), repeat('again', 3), wait('pass', 1), waitForAll('both')],
            wires: [
              wire('start', 'steady'),
              wire('steady', 'both'),
              wire('start', 'again'),
              wire('again', 'pass', BODY),
              wire('again', 'both', DONE),
            ],
          }),
        ),
      ).toEqual([])
    })
  })

  describe('with another Wait for All on the way', () => {
    it('accepts Paths joined by one Wait for All arriving as a single Path at the next', () => {
      const { animation, problems } = analysisOf(
        script({
          nodes: [start, wait('a', 1), wait('b', 2), wait('c', 3), waitForAll('first'), waitForAll('second')],
          wires: [
            wire('start', 'a'),
            wire('start', 'b'),
            wire('start', 'c'),
            wire('a', 'first'),
            wire('b', 'first'),
            wire('first', 'second'),
            wire('c', 'second'),
          ],
        }),
      )

      expect(problems).toEqual([])
      expect(animation?.nodes.slice(4)).toEqual([
        { type: 'waitForAll', arrivals: 2, next: [5] },
        { type: 'waitForAll', arrivals: 2, next: [] },
      ])
    })

    it('is an error on the first when a Random Choice can skip it, which blocks the export for the second too', () => {
      const s = script({
        nodes: [start, wait('a', 1), choice('pick', { on: 1, skip: 1 }), wait('c', 3), waitForAll('first'), waitForAll('second')],
        wires: [
          wire('start', 'a'),
          wire('start', 'pick'),
          wire('start', 'c'),
          wire('a', 'first'),
          wire('pick', 'first', 'on'),
          wire('first', 'second'),
          wire('c', 'second'),
        ],
      })

      // The second is judged as if the first carries on whenever its first wire brings a Path:
      // mending the first mends both.
      expect(hangs(s)).toEqual([['first', ['pick']]])
      expect(analysisOf(s).animation).toBeNull()
    })
  })

  it('is an error, not a crash, when a Script file holds a cycle through the Wait for All', () => {
    expect(
      hangs(
        script({
          nodes: [start, wait('round', 1), waitForAll('all')],
          wires: [wire('start', 'all'), wire('all', 'round'), wire('round', 'all')],
        }),
      ),
    ).toEqual([['all', undefined]])
  })
})
