import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import { analyse } from './analyse'
import { dataWire, node, script, wire } from './testing'

const loopLengthOf = (s: Parameters<typeof analyse>[0]) => analyse(s, unoR3).loopLength

const wait = (id: string, seconds: number | null) => node(id, 'wait', { duration: seconds })
const ramp = (id: string, seconds: number | null) =>
  node(id, 'rampBrightness', { target: { kind: 'mobile' }, value: 200, duration: seconds, easing: 'linear' })
const set = (id: string) => node(id, 'setBrightness', { target: { kind: 'mobile' }, value: 200 })

describe('Loop Length', () => {
  it('adds up the Nodes of a sequence: a Wait or Ramp takes its duration, a Set takes no time', () => {
    const loopLength = loopLengthOf(
      script({
        nodes: [node('start', 'start', {}), wait('hold', 2), set('on'), ramp('fade', 3.5)],
        wires: [wire('start', 'hold'), wire('hold', 'on'), wire('on', 'fade')],
      }),
    )

    expect(loopLength).toEqual({ shortest: 5.5, longest: 5.5, typical: 5.5 })
  })

  it('is in seconds like the Animation, counting a duration as it is exported: rounded to three decimals', () => {
    const loopLength = loopLengthOf(
      script({
        nodes: [node('start', 'start', {}), wait('hold', 0.33333), ramp('fade', 2.5)],
        wires: [wire('start', 'hold'), wire('hold', 'fade')],
      }),
    )

    expect(loopLength).toEqual({ shortest: 2.833, longest: 2.833, typical: 2.833 })
  })

  it('takes as long as the longest of parallel Paths', () => {
    const loopLength = loopLengthOf(
      script({
        nodes: [node('start', 'start', {}), wait('short', 1), ramp('long', 4), wait('longer', 2), wait('both', 10)],
        wires: [
          wire('start', 'both'),
          // Two Paths from one output: 1 s against 4 s + 2 s.
          wire('both', 'short'),
          wire('both', 'long'),
          wire('long', 'longer'),
        ],
      }),
    )

    expect(loopLength).toEqual({ shortest: 16, longest: 16, typical: 16 })
  })

  it('counts a random duration as its minimum in shortest, its maximum in longest and its midpoint in typical', () => {
    const loopLength = loopLengthOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('pause', 'randomNumber', { min: 2, max: 6 }),
          wait('hold', null),
          ramp('fade', 3),
        ],
        wires: [wire('start', 'hold'), wire('hold', 'fade'), dataWire('pause', 'hold', 'duration')],
      }),
    )

    expect(loopLength).toEqual({ shortest: 5, longest: 9, typical: 7 })
  })

  it('lets every Node wired to one Random Number draw its own duration', () => {
    const loopLength = loopLengthOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('pause', 'randomNumber', { min: 1, max: 2 }),
          wait('a', 0),
          ramp('b', 0),
        ],
        wires: [
          wire('start', 'a'),
          wire('a', 'b'),
          dataWire('pause', 'a', 'duration'),
          dataWire('pause', 'b', 'duration'),
        ],
      }),
    )

    expect(loopLength).toEqual({ shortest: 2, longest: 4, typical: 3 })
  })

  it('compares parallel Paths separately for shortest, longest and typical', () => {
    const loopLength = loopLengthOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('pause', 'randomNumber', { min: 1, max: 9 }),
          wait('random', null),
          wait('fixed', 4),
        ],
        wires: [wire('start', 'random'), wire('start', 'fixed'), dataWire('pause', 'random', 'duration')],
      }),
    )

    // The random Path can be over before the fixed one, or outlast it.
    expect(loopLength).toEqual({ shortest: 4, longest: 9, typical: 5 })
  })

  it('does not count Nodes that are not connected to Start', () => {
    const loopLength = loopLengthOf(
      script({
        nodes: [node('start', 'start', {}), wait('hold', 2), wait('stray', 60), ramp('strayFade', 30)],
        wires: [wire('start', 'hold'), wire('stray', 'strayFade')],
      }),
    )

    expect(loopLength).toEqual({ shortest: 2, longest: 2, typical: 2 })
  })

  it('counts a Node two Paths lead to once on each Path, not twice over', () => {
    const loopLength = loopLengthOf(
      script({
        nodes: [node('start', 'start', {}), wait('quick', 1), wait('slow', 3), ramp('shared', 5)],
        wires: [wire('start', 'quick'), wire('start', 'slow'), wire('quick', 'shared'), wire('slow', 'shared')],
      }),
    )

    expect(loopLength).toEqual({ shortest: 8, longest: 8, typical: 8 })
  })

  it('is no time at all for a Start with nothing wired to it', () => {
    expect(loopLengthOf(script({ nodes: [node('start', 'start', {})] }))).toEqual({
      shortest: 0,
      longest: 0,
      typical: 0,
    })
  })

  it('is unknown without exactly one Start', () => {
    expect(loopLengthOf(script({ nodes: [wait('hold', 2)] }))).toBeNull()
    expect(
      loopLengthOf(
        script({
          nodes: [node('a', 'start', {}), node('b', 'start', {}), wait('hold', 2)],
          wires: [wire('a', 'hold')],
        }),
      ),
    ).toBeNull()
  })

  it('is unknown while a duration that counts is empty or has no usable range', () => {
    const withHold = (hold: ReturnType<typeof wait>, pause: { min: number | null; max: number | null }) =>
      script({
        nodes: [node('start', 'start', {}), node('pause', 'randomNumber', pause), hold, ramp('fade', 3)],
        wires: [wire('start', 'hold'), wire('hold', 'fade')],
      })
    const wired = (pause: { min: number | null; max: number | null }) => {
      const s = withHold(wait('hold', 1), pause)
      return { ...s, wires: [...s.wires, dataWire('pause', 'hold', 'duration')] }
    }

    expect(loopLengthOf(withHold(wait('hold', null), { min: 0, max: 1 }))).toBeNull()
    expect(loopLengthOf(withHold(wait('hold', -1), { min: 0, max: 1 }))).toBeNull()
    expect(loopLengthOf(wired({ min: 2, max: null }))).toBeNull()
    expect(loopLengthOf(wired({ min: 6, max: 2 }))).toBeNull()
  })

  it('is still known while a Node that is not connected to Start has an empty duration', () => {
    const loopLength = loopLengthOf(
      script({
        nodes: [node('start', 'start', {}), wait('hold', 2), wait('stray', null)],
        wires: [wire('start', 'hold')],
      }),
    )

    expect(loopLength).toEqual({ shortest: 2, longest: 2, typical: 2 })
  })

  it('is unknown, not endless, for a Script whose wires form a cycle', () => {
    const loopLength = loopLengthOf(
      script({
        nodes: [node('start', 'start', {}), wait('a', 1), wait('b', 1)],
        wires: [wire('start', 'a'), wire('a', 'b'), wire('b', 'a')],
      }),
    )

    expect(loopLength).toBeNull()
  })
})
