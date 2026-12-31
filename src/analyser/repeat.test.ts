import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import { BODY, DONE, IN } from '../script/catalog'
import type { NodeFields, Wire } from '../script/types'
import { analyse } from './analyse'
import { dataWire, node, script, wire } from './testing'

const analysisOf = (s: Parameters<typeof analyse>[0]) => analyse(s, unoR3)

/** A wire from a Repeat's Body output: each pass begins `to`. */
const body = (repeat: string, to: string): Wire => ({ from: { nodeId: repeat, output: BODY }, to: { nodeId: to, input: IN } })
/** A wire from a Repeat's Done output: `to` begins once the count is reached. */
const done = (repeat: string, to: string): Wire => ({ from: { nodeId: repeat, output: DONE }, to: { nodeId: to, input: IN } })

const repeat = (id: string, count: number | null) => node(id, 'repeat', { count })
const wait = (id: string, seconds: number) => node(id, 'wait', { duration: seconds })

describe('exporting a Repeat', () => {
  it('exports the count, where Body starts and where Done starts, as indexes', () => {
    const { animation } = analysisOf(
      script({
        nodes: [node('start', 'start', {}), repeat('again', 3), wait('pass', 1), wait('after', 2)],
        wires: [wire('start', 'again'), body('again', 'pass'), done('again', 'after')],
      }),
    )

    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { type: 'repeat', count: 3, body: [2], done: [3] },
      { type: 'wait', duration: 1, next: [] },
      { type: 'wait', duration: 2, next: [] },
    ])
  })

  it('inlines a Random Number wired into the count as a {min, max} range, and does not export it as a Node', () => {
    const { animation } = analysisOf(
      script({
        nodes: [
          node('start', 'start', {}),
          repeat('again', 3),
          node('passes', 'randomNumber', { min: 2, max: 5, varyPerUse: true }),
          wait('pass', 1),
        ],
        wires: [wire('start', 'again'), dataWire('passes', 'again', 'count'), body('again', 'pass')],
      }),
    )

    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { type: 'repeat', count: { min: 2, max: 5 }, body: [2], done: [] },
      { type: 'wait', duration: 1, next: [] },
    ])
  })

  it('lists every Node wired to Body, and every Node wired to Done, as parallel Paths in wire order', () => {
    const { animation } = analysisOf(
      script({
        nodes: [
          node('start', 'start', {}),
          repeat('again', 2),
          wait('spin', 1),
          wait('glow', 2),
          wait('afterA', 3),
          wait('afterB', 4),
        ],
        wires: [
          wire('start', 'again'),
          done('again', 'afterA'),
          body('again', 'spin'),
          done('again', 'afterB'),
          body('again', 'glow'),
        ],
      }),
    )

    // Indexes follow the wires breadth-first from Start: afterA, spin, afterB, glow.
    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { type: 'repeat', count: 2, body: [3, 5], done: [2, 4] },
      { type: 'wait', duration: 3, next: [] },
      { type: 'wait', duration: 1, next: [] },
      { type: 'wait', duration: 4, next: [] },
      { type: 'wait', duration: 2, next: [] },
    ])
  })

  it('exports a Repeat with nothing wired to Body or Done with both empty', () => {
    const { animation } = analysisOf(
      script({ nodes: [node('start', 'start', {}), repeat('again', 1)], wires: [wire('start', 'again')] }),
    )

    expect(animation?.nodes[1]).toEqual({ type: 'repeat', count: 1, body: [], done: [] })
  })

  it('exports a Repeat inside the Body of another by index, like any Node', () => {
    const { animation } = analysisOf(
      script({
        nodes: [node('start', 'start', {}), repeat('outer', 2), repeat('inner', 3), wait('pass', 1)],
        wires: [wire('start', 'outer'), body('outer', 'inner'), body('inner', 'pass')],
      }),
    )

    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { type: 'repeat', count: 2, body: [2], done: [] },
      { type: 'repeat', count: 3, body: [3], done: [] },
      { type: 'wait', duration: 1, next: [] },
    ])
  })
})

describe('Nodes wired on from a Repeat', () => {
  it('count as reachable through Body and through Done: no warning, and both are exported', () => {
    const { animation, problems } = analysisOf(
      script({
        nodes: [node('start', 'start', {}), repeat('again', 2), wait('pass', 1), wait('after', 2), wait('stray', 9)],
        wires: [wire('start', 'again'), body('again', 'pass'), done('again', 'after')],
      }),
    )

    expect(problems).toEqual([expect.objectContaining({ severity: 'warning', kind: 'unreachable', nodeId: 'stray' })])
    expect(animation?.nodes).toHaveLength(4)
  })

  it('must be complete: an empty field in Body or after Done is an error', () => {
    const { animation, problems } = analysisOf(
      script({
        nodes: [
          node('start', 'start', {}),
          repeat('again', 2),
          node('pass', 'wait', { duration: null }),
          node('after', 'wait', { duration: null }),
        ],
        wires: [wire('start', 'again'), body('again', 'pass'), done('again', 'after')],
      }),
    )

    expect(problems.map((problem) => [problem.kind, problem.nodeId])).toEqual([
      ['emptyField', 'pass'],
      ['emptyField', 'after'],
    ])
    expect(animation).toBeNull()
  })
})

describe('the count of a Repeat', () => {
  const withCount = (count: number | null, passes?: NodeFields['randomNumber']) =>
    analysisOf(
      script({
        nodes: [
          node('start', 'start', {}),
          repeat('again', count),
          wait('pass', 1),
          ...(passes ? [node('passes', 'randomNumber', passes)] : []),
        ],
        wires: [
          wire('start', 'again'),
          body('again', 'pass'),
          ...(passes ? [dataWire('passes', 'again', 'count')] : []),
        ],
      }),
    )

  it('is an error on the Repeat when left empty, and blocks export', () => {
    const { animation, problems } = withCount(null)

    expect(problems).toEqual([
      { severity: 'error', kind: 'emptyField', message: 'Repeat: "Count" is empty.', nodeId: 'again' },
    ])
    expect(animation).toBeNull()
  })

  it('is an error when typed as less than one pass, more than 255 or not a whole number', () => {
    for (const count of [0, -2, 256, 2.5]) {
      const { animation, problems } = withCount(count)

      expect(problems).toEqual([
        {
          severity: 'error',
          kind: 'valueOutOfRange',
          message: 'Repeat: "Count" must be a whole number from 1 to 255.',
          nodeId: 'again',
        },
      ])
      expect(animation).toBeNull()
    }
  })

  it('is no problem at either limit', () => {
    expect(withCount(1).problems).toEqual([])
    expect(withCount(255).problems).toEqual([])
  })

  it('is an error naming the Random Number and the field when the range wired in is not whole numbers', () => {
    const { animation, problems } = withCount(3, { min: 1.5, max: 4 })

    expect(problems).toEqual([
      {
        severity: 'error',
        kind: 'rangeDoesNotFit',
        message: 'Random Number (1.5 to 4) does not fit "Count" of Repeat, which takes a whole number from 1 to 255.',
        nodeId: 'again',
        relatedNodeIds: ['passes'],
      },
    ])
    expect(animation).toBeNull()
  })

  it('is an error when the range wired in can be less than one pass or more than 255', () => {
    expect(withCount(3, { min: 0, max: 4 }).problems.map((problem) => problem.kind)).toEqual(['rangeDoesNotFit'])
    expect(withCount(3, { min: 1, max: 256 }).problems.map((problem) => problem.kind)).toEqual(['rangeDoesNotFit'])
  })

  it('is no problem when the range wired in is whole numbers within the limits, whatever was typed before', () => {
    const { animation, problems } = withCount(null, { min: 1, max: 255, varyPerUse: true })

    expect(problems).toEqual([])
    expect(animation?.nodes[1]).toEqual({ type: 'repeat', count: { min: 1, max: 255 }, body: [2], done: [] })
  })
})

describe('the Loop Length of a Repeat', () => {
  it('is the count times the length of Body, plus whatever follows Done', () => {
    const { loopLength } = analysisOf(
      script({
        nodes: [node('start', 'start', {}), repeat('again', 3), wait('pass', 1.5), wait('after', 2)],
        wires: [wire('start', 'again'), body('again', 'pass'), done('again', 'after')],
      }),
    )

    // 3 × 1.5 s, then 2 s.
    expect(loopLength).toEqual({ shortest: 6.5, longest: 6.5, typical: 6.5 })
  })

  it('uses the minimum count for shortest, the maximum for longest and the midpoint for typical', () => {
    const { loopLength } = analysisOf(
      script({
        nodes: [
          node('start', 'start', {}),
          repeat('again', 1),
          node('passes', 'randomNumber', { min: 2, max: 5, varyPerUse: true }),
          wait('pass', 2),
          wait('after', 1),
        ],
        wires: [
          wire('start', 'again'),
          dataWire('passes', 'again', 'count'),
          body('again', 'pass'),
          done('again', 'after'),
        ],
      }),
    )

    // 2, 5 and 3.5 passes of 2 s, then 1 s.
    expect(loopLength).toEqual({ shortest: 5, longest: 11, typical: 8 })
  })

  it('pairs the minimum count with the shortest Body and the maximum count with the longest', () => {
    const { loopLength } = analysisOf(
      script({
        nodes: [
          node('start', 'start', {}),
          repeat('again', 1),
          node('passes', 'randomNumber', { min: 2, max: 4, varyPerUse: true }),
          node('pause', 'randomNumber', { min: 1, max: 3, varyPerUse: true }),
          node('pass', 'wait', { duration: null }),
        ],
        wires: [
          wire('start', 'again'),
          dataWire('passes', 'again', 'count'),
          dataWire('pause', 'pass', 'duration'),
          body('again', 'pass'),
        ],
      }),
    )

    // 2 × 1 s, 4 × 3 s, and 3 × 2 s.
    expect(loopLength).toEqual({ shortest: 2, longest: 12, typical: 6 })
  })

  it('takes one pass of parallel Paths inside Body as the longest of them, and Done likewise', () => {
    const { loopLength } = analysisOf(
      script({
        nodes: [
          node('start', 'start', {}),
          repeat('again', 3),
          wait('spin', 1),
          wait('spinMore', 3),
          wait('glow', 2),
          wait('afterShort', 1),
          wait('afterLong', 5),
        ],
        wires: [
          wire('start', 'again'),
          // Two Paths in Body: 1 s + 3 s against 2 s.
          body('again', 'spin'),
          wire('spin', 'spinMore'),
          body('again', 'glow'),
          done('again', 'afterShort'),
          done('again', 'afterLong'),
        ],
      }),
    )

    // 3 × 4 s, then 5 s.
    expect(loopLength).toEqual({ shortest: 17, longest: 17, typical: 17 })
  })

  it('multiplies through a Repeat inside the Body of another', () => {
    const { loopLength } = analysisOf(
      script({
        nodes: [node('start', 'start', {}), repeat('outer', 2), repeat('inner', 3), wait('pass', 1), wait('rest', 4)],
        wires: [wire('start', 'outer'), body('outer', 'inner'), body('inner', 'pass'), done('inner', 'rest')],
      }),
    )

    // 2 × (3 × 1 s + 4 s).
    expect(loopLength).toEqual({ shortest: 14, longest: 14, typical: 14 })
  })

  it('is only what follows Done when nothing is wired to Body', () => {
    const { loopLength } = analysisOf(
      script({
        nodes: [node('start', 'start', {}), repeat('again', 7), wait('after', 2)],
        wires: [wire('start', 'again'), done('again', 'after')],
      }),
    )

    expect(loopLength).toEqual({ shortest: 2, longest: 2, typical: 2 })
  })

  it('is unknown while the count is empty, not one the field accepts, or a range that does not fit', () => {
    const withCount = (count: number | null, passes?: { min: number; max: number }) =>
      analysisOf(
        script({
          nodes: [
            node('start', 'start', {}),
            repeat('again', count),
            wait('pass', 1),
            ...(passes ? [node('passes', 'randomNumber', passes)] : []),
          ],
          wires: [
            wire('start', 'again'),
            body('again', 'pass'),
            ...(passes ? [dataWire('passes', 'again', 'count')] : []),
          ],
        }),
      ).loopLength

    expect(withCount(null)).toBeNull()
    expect(withCount(0)).toBeNull()
    expect(withCount(2.5)).toBeNull()
    expect(withCount(2, { min: 1.5, max: 4 })).toBeNull()
    expect(withCount(2, { min: 5, max: 3 })).toBeNull()
    expect(withCount(2)).toEqual({ shortest: 2, longest: 2, typical: 2 })
  })
})

describe('a Repeat that runs for some seconds', () => {
  const timed = (id: string, seconds: number | null) => node(id, 'repeat', { runsFor: 'seconds', count: null, seconds })
  const start = node('start', 'start', {})
  /** Start, then a Repeat of a Wait, with a Random Number wired into its seconds if one is given. */
  const running = (seconds: number | null, time?: NodeFields['randomNumber']) =>
    analysisOf(
      script({
        nodes: [start, timed('again', seconds), wait('pass', 2), ...(time ? [node('time', 'randomNumber', time)] : [])],
        wires: [wire('start', 'again'), body('again', 'pass'), ...(time ? [dataWire('time', 'again', 'seconds')] : [])],
      }),
    )

  describe('in the Animation', () => {
    it('holds the typed seconds in place of the count, rounded like any duration', () => {
      expect(running(10).problems).toEqual([])
      expect(running(10).animation?.nodes[1]).toEqual({ type: 'repeat', seconds: 10, body: [2], done: [] })
      expect(running(1.2345).animation?.nodes[1]).toEqual({ type: 'repeat', seconds: 1.235, body: [2], done: [] })
    })

    it('holds the range of a Random Number that varies per use', () => {
      expect(running(null, { min: 4, max: 6.5, varyPerUse: true }).animation?.nodes[1]).toEqual({
        type: 'repeat',
        seconds: { min: 4, max: 6.5 },
        body: [2],
        done: [],
      })
    })

    it('reads a shared number, drawn before the Repeat in the steps of a duration', () => {
      expect(running(null, { min: 4, max: 6.5 }).animation?.nodes).toEqual([
        { type: 'start', next: [3] },
        { type: 'repeat', seconds: { shared: 0 }, body: [2], done: [] },
        { type: 'wait', duration: 2, next: [] },
        expect.objectContaining({ type: 'draw', slot: 0, min: 4, max: 6.5, next: [1] }),
      ])
    })
  })

  describe('its fields', () => {
    it('are checked only while in use', () => {
      const withFields = (fields: NodeFields['repeat']) =>
        analysisOf(
          script({ nodes: [start, node('again', 'repeat', fields), wait('pass', 2)], wires: [wire('start', 'again'), body('again', 'pass')] }),
        ).problems

      expect(withFields({ runsFor: 'seconds', count: 0, seconds: 1 })).toEqual([])
      expect(withFields({ runsFor: 'times', count: 1, seconds: -1 })).toEqual([])
      expect(withFields({ runsFor: 'seconds', count: 1, seconds: null })).toEqual([
        { severity: 'error', kind: 'emptyField', message: 'Repeat: "Seconds" is empty.', nodeId: 'again' },
      ])
      expect(withFields({ runsFor: 'seconds', count: 1, seconds: -1 })).toEqual([
        { severity: 'error', kind: 'valueOutOfRange', message: 'Repeat: "Seconds" must be 0 seconds or more.', nodeId: 'again' },
      ])
    })

    it('give an error when the choice is neither', () => {
      const choosing = (runsFor: unknown) =>
        analysisOf(
          script({ nodes: [start, node('again', 'repeat', { runsFor: runsFor as never, count: 2 }), wait('pass', 2)], wires: [wire('start', 'again'), body('again', 'pass')] }),
        )

      expect(choosing('ever')).toMatchObject({
        animation: null,
        loopLength: null,
        problems: [{ severity: 'error', message: 'Repeat: "Runs for" must be one of A number of times, Some seconds.', nodeId: 'again' }],
      })
      expect(choosing(null)).toMatchObject({ animation: null, loopLength: null, problems: [{ message: 'Repeat: "Runs for" is empty.' }] })
    })
  })

  describe('its Loop Length', () => {
    it('allows for a last pass begun just before the time is up, plus whatever follows Done', () => {
      const { loopLength } = analysisOf(
        script({
          nodes: [start, timed('again', 10), wait('pass', 2), wait('after', 1)],
          wires: [wire('start', 'again'), body('again', 'pass'), done('again', 'after')],
        }),
      )

      // Passes: 10 s at least, 10 + 2 s at most, typically 10 + 1 s. Then 1 s.
      expect(loopLength).toEqual({ shortest: 11, longest: 13, typical: 12 })
    })

    it('takes a random time and a random pass at their ends and midpoints', () => {
      const { loopLength } = analysisOf(
        script({
          nodes: [
            start,
            timed('again', null),
            node('time', 'randomNumber', { min: 4, max: 8 }),
            node('pause', 'randomNumber', { min: 1, max: 3, varyPerUse: true }),
            wait('pass', 0),
          ],
          wires: [
            wire('start', 'again'),
            body('again', 'pass'),
            dataWire('time', 'again', 'seconds'),
            dataWire('pause', 'pass', 'duration'),
          ],
        }),
      )

      // 4 s; 8 + 3 s; 6 + half of 2 s.
      expect(loopLength).toEqual({ shortest: 4, longest: 11, typical: 7 })
    })

    it('is at least one pass, however short the time', () => {
      expect(running(0.5).loopLength).toMatchObject({ shortest: 2, longest: 2.5 })
      expect(running(0).loopLength).toMatchObject({ shortest: 2, longest: 2 })
      expect(running(0).problems).toEqual([])
    })

    it('is typically at least one typical pass, when the time is up before half of one has gone by', () => {
      const withPass = (pass: NodeFields['randomNumber']) =>
        analysisOf(
          script({
            nodes: [start, timed('again', 1), wait('pass', 0), node('pause', 'randomNumber', pass)],
            wires: [wire('start', 'again'), body('again', 'pass'), dataWire('pause', 'pass', 'duration')],
          }),
        ).loopLength

      expect(withPass({ min: 10, max: 10 })).toEqual({ shortest: 10, longest: 11, typical: 10 })
      expect(withPass({ min: 2, max: 18, varyPerUse: true })).toEqual({ shortest: 2, longest: 19, typical: 10 })
    })

    it('is unknown while the seconds are empty or not accepted', () => {
      expect(running(null).loopLength).toBeNull()
      expect(running(-1).loopLength).toBeNull()
      expect(running(1, { min: 0.3333, max: 2 }).loopLength).toBeNull()
    })
  })

  describe('a pass that could take no time', () => {
    const couldBeStuck = {
      severity: 'error',
      kind: 'passTakesNoTime',
      message:
        'Repeat: a pass of its Body could take no time, so a Repeat that runs for some seconds could get stuck. Put something in the Body that always takes time, such as a Wait.',
      nodeId: 'again',
    }

    it('is an error when Body is empty, or holds only Nodes that take no time, and the Loop Length is unknown', () => {
      const empty = script({ nodes: [start, timed('again', 5)], wires: [wire('start', 'again')] })
      const instant = script({
        nodes: [start, timed('again', 5), wait('pass', 0.0004)],
        wires: [wire('start', 'again'), body('again', 'pass')],
      })

      for (const s of [empty, instant]) {
        expect(analysisOf(s)).toMatchObject({ animation: null, loopLength: null, problems: [couldBeStuck] })
      }
    })

    it('is an error when only some passes could take none', () => {
      const { problems } = analysisOf(
        script({
          nodes: [
            start,
            timed('again', 5),
            node('either', 'randomChoice', { options: [{ id: 'o1', weight: 9 }, { id: 'o2', weight: 1 }] }),
            wait('pass', 1),
          ],
          wires: [wire('start', 'again'), body('again', 'either'), wire('either', 'pass', 'o1')],
        }),
      )

      expect(problems).toEqual([couldBeStuck])
    })

    it('is no error when something beside it always takes time, or when the Repeat is counted', () => {
      const beside = script({
        nodes: [start, timed('again', 5), wait('none', 0), wait('some', 1)],
        wires: [wire('start', 'again'), body('again', 'none'), body('again', 'some')],
      })
      const counted = script({ nodes: [start, repeat('again', 5)], wires: [wire('start', 'again')] })

      expect(analysisOf(beside).problems).toEqual([])
      expect(analysisOf(counted).problems).toEqual([])
    })

    it('is reported only on the Repeat it belongs to, not on one around it', () => {
      const { problems } = analysisOf(
        script({
          nodes: [start, timed('outer', 5), timed('again', 5)],
          wires: [wire('start', 'outer'), body('outer', 'again')],
        }),
      )

      expect(problems).toEqual([couldBeStuck])
    })

    it('is not reported while a field in Body has an error of its own', () => {
      const { problems } = analysisOf(
        script({
          nodes: [start, timed('again', 5), node('pass', 'wait', { duration: null })],
          wires: [wire('start', 'again'), body('again', 'pass')],
        }),
      )

      expect(problems.map((problem) => problem.kind)).toEqual(['emptyField'])
    })
  })
})
