import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import { analyse } from './analyse'
import { dataWire, node, script, wire } from './testing'

const wait = (id: string, seconds: number | null) => node(id, 'wait', { duration: seconds })

/** A Random Choice whose options are `a`, `b`, … in order, with the given weights. */
const choice = (id: string, weights: Record<string, number | null>) =>
  node(id, 'randomChoice', { options: Object.entries(weights).map(([option, weight]) => ({ id: option, weight })) })

describe('Random Choice', () => {
  describe('in the exported Animation', () => {
    it('exports its options in order, each with its weight and the index of the Node it leads to', () => {
      const { animation } = analyse(
        script({
          nodes: [node('start', 'start', {}), choice('pick', { a: 3, b: 1 }), wait('often', 1), wait('seldom', 2)],
          wires: [wire('start', 'pick'), wire('pick', 'often', 'a'), wire('pick', 'seldom', 'b')],
        }),
        unoR3,
      )

      expect(animation?.nodes).toEqual([
        { type: 'start', next: [1] },
        {
          type: 'randomChoice',
          options: [
            { weight: 3, next: [2] },
            { weight: 1, next: [3] },
          ],
        },
        { type: 'wait', duration: 1000, next: [] },
        { type: 'wait', duration: 2000, next: [] },
      ])
    })

    it('lists every Node an option is wired to, as parallel Paths, and none for an option wired to nothing', () => {
      const { animation } = analyse(
        script({
          nodes: [
            node('start', 'start', {}),
            choice('pick', { a: 2, b: 5, c: 1 }),
            wait('one', 1),
            wait('two', 2),
            wait('three', 3),
          ],
          wires: [
            wire('start', 'pick'),
            wire('pick', 'one', 'a'),
            wire('pick', 'two', 'a'),
            wire('pick', 'three', 'c'),
          ],
        }),
        unoR3,
      )

      expect(animation?.nodes[1]).toEqual({
        type: 'randomChoice',
        options: [
          { weight: 2, next: [2, 3] },
          { weight: 5, next: [] },
          { weight: 1, next: [4] },
        ],
      })
    })

    it('lets two options lead to the same Node', () => {
      const { animation } = analyse(
        script({
          nodes: [node('start', 'start', {}), choice('pick', { a: 1, b: 1 }), wait('either', 1)],
          wires: [wire('start', 'pick'), wire('pick', 'either', 'a'), wire('pick', 'either', 'b')],
        }),
        unoR3,
      )

      expect(animation?.nodes).toEqual([
        { type: 'start', next: [1] },
        {
          type: 'randomChoice',
          options: [
            { weight: 1, next: [2] },
            { weight: 1, next: [2] },
          ],
        },
        { type: 'wait', duration: 1000, next: [] },
      ])
    })

    it('counts Nodes reached only through one of its options as connected to Start', () => {
      const analysis = analyse(
        script({
          nodes: [
            node('start', 'start', {}),
            choice('pick', { a: 1, b: 99 }),
            wait('rare', 1),
            wait('after rare', 2),
            wait('stray', 3),
          ],
          wires: [wire('start', 'pick'), wire('pick', 'rare', 'a'), wire('rare', 'after rare')],
        }),
        unoR3,
      )

      expect(analysis.problems).toEqual([
        { severity: 'warning', kind: 'unreachable', nodeId: 'stray', message: expect.any(String) },
      ])
      expect(analysis.animation?.nodes).toHaveLength(4)
    })
  })

  describe('in the problems list', () => {
    const withChoice = (pick: ReturnType<typeof choice>) =>
      script({
        nodes: [node('start', 'start', {}), pick, wait('hold', 1)],
        wires: [wire('start', 'pick'), wire('pick', 'hold', 'a')],
      })

    it('has no problems when every option has a weight', () => {
      expect(analyse(withChoice(choice('pick', { a: 1, b: 255 })), unoR3).problems).toEqual([])
    })

    it('is an error, naming the option, when a weight is left empty', () => {
      const analysis = analyse(withChoice(choice('pick', { a: 1, b: null })), unoR3)

      expect(analysis.problems).toEqual([
        { severity: 'error', kind: 'emptyField', nodeId: 'pick', message: expect.stringContaining('Option 2') },
      ])
      expect(analysis.animation).toBeNull()
    })

    it.each([0, -2, 1.5, 256])('is an error when a weight is %s, not a whole number from 1 to 255', (weight) => {
      const analysis = analyse(withChoice(choice('pick', { a: weight, b: 1 })), unoR3)

      expect(analysis.problems).toEqual([
        { severity: 'error', kind: 'valueOutOfRange', nodeId: 'pick', message: expect.stringContaining('Option 1') },
      ])
      expect(analysis.animation).toBeNull()
    })

    it('is an error when it has no options at all', () => {
      const analysis = analyse(
        script({ nodes: [node('start', 'start', {}), choice('pick', {})], wires: [wire('start', 'pick')] }),
        unoR3,
      )

      expect(analysis.problems).toEqual([
        { severity: 'error', kind: 'noOptions', nodeId: 'pick', message: expect.any(String) },
      ])
      expect(analysis.animation).toBeNull()
    })

    it('asks nothing of a Random Choice that is not connected to Start', () => {
      const analysis = analyse(script({ nodes: [node('start', 'start', {}), choice('pick', { a: null })] }), unoR3)

      expect(analysis.problems).toEqual([
        { severity: 'warning', kind: 'unreachable', nodeId: 'pick', message: expect.any(String) },
      ])
    })
  })

  describe('in the Loop Length', () => {
    it('is as short as its shortest option, as long as its longest, and typically their weighted average', () => {
      const { loopLength } = analyse(
        script({
          nodes: [
            node('start', 'start', {}),
            wait('before', 1),
            choice('pick', { a: 3, b: 1 }),
            wait('often', 2),
            wait('seldom', 10),
          ],
          wires: [
            wire('start', 'before'),
            wire('before', 'pick'),
            wire('pick', 'often', 'a'),
            wire('pick', 'seldom', 'b'),
          ],
        }),
        unoR3,
      )

      // 1 s, then 2 s three times in four and 10 s one time in four: (3 × 2 + 1 × 10) / 4 = 4 s.
      expect(loopLength).toEqual({ shortest: 3000, longest: 11000, typical: 5000 })
    })

    it('counts an option wired to nothing as no time, and one wired to several Nodes as the longest of those Paths', () => {
      const { loopLength } = analyse(
        script({
          nodes: [
            node('start', 'start', {}),
            choice('pick', { nothing: 1, both: 1 }),
            wait('fixed', 4),
            node('pause', 'randomNumber', { min: 2, max: 6 }),
            wait('random', null),
            wait('then', 1),
          ],
          wires: [
            wire('start', 'pick'),
            wire('pick', 'fixed', 'both'),
            wire('pick', 'random', 'both'),
            wire('random', 'then'),
            dataWire('pause', 'random', 'duration'),
          ],
        }),
        unoR3,
      )

      // "both" runs 4 s beside 3 to 7 s (typically 5 s): 4 to 7 s, typically 5 s. Half the time nothing runs.
      expect(loopLength).toEqual({ shortest: 0, longest: 7000, typical: 2500 })
    })

    it('adds what follows where its options meet again to whichever option ran', () => {
      const { loopLength } = analyse(
        script({
          nodes: [
            node('start', 'start', {}),
            choice('pick', { a: 1, b: 3 }),
            wait('long', 8),
            wait('after', 2),
          ],
          wires: [
            wire('start', 'pick'),
            wire('pick', 'long', 'a'),
            wire('long', 'after'),
            wire('pick', 'after', 'b'),
          ],
        }),
        unoR3,
      )

      // 8 s + 2 s one time in four, 2 s three times in four: (1 × 10 + 3 × 2) / 4 = 4 s.
      expect(loopLength).toEqual({ shortest: 2000, longest: 10000, typical: 4000 })
    })

    it('does not depend on the order of its options', () => {
      const withOptions = (weights: Record<string, number>) =>
        analyse(
          script({
            nodes: [node('start', 'start', {}), choice('pick', weights), wait('short', 1), wait('long', 5)],
            wires: [wire('start', 'pick'), wire('pick', 'short', 'a'), wire('pick', 'long', 'b')],
          }),
          unoR3,
        ).loopLength

      // (1 × 1 + 4 × 5) / 5 = 4.2 s.
      expect(withOptions({ a: 1, b: 4 })).toEqual({ shortest: 1000, longest: 5000, typical: 4200 })
      expect(withOptions({ b: 4, a: 1 })).toEqual({ shortest: 1000, longest: 5000, typical: 4200 })
    })

    it('is chosen afresh on every pass of a Repeat it is in the Body of', () => {
      const { loopLength } = analyse(
        script({
          nodes: [
            node('start', 'start', {}),
            node('thrice', 'repeat', { count: 3 }),
            choice('pick', { a: 1, b: 1 }),
            wait('short', 2),
            wait('long', 4),
          ],
          wires: [
            wire('start', 'thrice'),
            wire('thrice', 'pick', 'body'),
            wire('pick', 'short', 'a'),
            wire('pick', 'long', 'b'),
          ],
        }),
        unoR3,
      )

      // Three passes of 2 s or 4 s each, typically 3 s.
      expect(loopLength).toEqual({ shortest: 6000, longest: 12000, typical: 9000 })
    })

    it('is unknown while a weight is empty or not valid', () => {
      const withWeight = (weight: number | null) =>
        analyse(
          script({
            nodes: [node('start', 'start', {}), choice('pick', { a: weight, b: 1 }), wait('hold', 1)],
            wires: [wire('start', 'pick'), wire('pick', 'hold', 'a')],
          }),
          unoR3,
        ).loopLength

      expect(withWeight(null)).toBeNull()
      expect(withWeight(0)).toBeNull()
      expect(withWeight(2)).not.toBeNull()
    })
  })
})
