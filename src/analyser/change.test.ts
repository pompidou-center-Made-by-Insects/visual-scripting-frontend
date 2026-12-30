import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import type { NodeFields, ScriptNode } from '../script/types'
import { analyse } from './analyse'
import { dataWire, node, script, wire } from './testing'

const start = node('start', 'start', {})
type Fields = NodeFields['changeBrightness']
const fields: Fields = { target: { kind: 'mobile' }, direction: 'up', amount: 50, duration: 0, easing: 'linear' }
const change = (given: Partial<Fields> = {}) => node('n', 'changeBrightness', { ...fields, ...given })

/** A Script of Start and the Node `n`, with a Random Number wired into each of the given fields of `n`. */
const analysisOf = (n: ScriptNode, random: { [field: string]: NodeFields['randomNumber'] } = {}) => {
  const fed = Object.entries(random)
  return analyse(
    script({
      nodes: [start, n, ...fed.map(([field, range]) => node(field, 'randomNumber', range))],
      wires: [wire('start', 'n'), ...fed.map(([field]) => dataWire(field, 'n', field))],
    }),
    unoR3,
  )
}

describe('exporting a Change', () => {
  it('exports a Change Motor Speed as changeMotor, with its direction beside the amount', () => {
    const { animation, problems } = analysisOf(
      node('n', 'changeMotorSpeed', { target: { kind: 'branch', branchId: 'b1' }, direction: 'down', amount: 60, duration: 0, easing: 'linear' }),
    )

    expect(problems).toEqual([])
    expect(animation?.nodes[1]).toEqual({
      type: 'changeMotor',
      target: { branch: 0 },
      direction: 'down',
      amount: 60,
      duration: 0,
      easing: 'linear',
      next: [],
    })
  })

  it('exports a Change Brightness as changeBrightness, with its duration rounded like that of a Set', () => {
    expect(analysisOf(change({ target: { kind: 'cocoon', cocoonId: 'c4' }, duration: 1.23456, easing: 'easeOut' })).animation?.nodes[1]).toEqual({
      type: 'changeBrightness',
      target: { cocoon: 3 },
      direction: 'up',
      amount: 50,
      duration: 1.235,
      easing: 'easeOut',
      next: [],
    })
  })

  it('holds a range where a Random Number that varies per use is wired in', () => {
    const { animation } = analysisOf(change({ direction: 'down', amount: null, duration: null }), {
      amount: { min: 10, max: 40, varyPerUse: true },
      duration: { min: 0.5, max: 2, varyPerUse: true },
    })

    expect(animation?.nodes[1]).toMatchObject({ direction: 'down', amount: { min: 10, max: 40 }, duration: { min: 0.5, max: 2 } })
  })

  it('reads a slot where a Random Number is shared: a whole number for the amount', () => {
    const { animation } = analysisOf(change(), { amount: { min: 10, max: 40 }, duration: { min: 1, max: 2 } })

    expect(animation?.nodes[1]).toMatchObject({ amount: { shared: 0 }, duration: { shared: 1 } })
    expect(animation?.nodes[2]).toMatchObject({ type: 'draw', slot: 0, min: 10, max: 40, step: 1 })
    expect(animation?.nodes[3]).toMatchObject({ type: 'draw', slot: 1, min: 1, max: 2 })
  })

  it('lets one shared amount feed a Change up and a Change down', () => {
    const { animation } = analyse(
      script({
        nodes: [start, node('by', 'randomNumber', { min: 10, max: 40 }), change({ direction: 'down' }), node('m', 'changeMotorSpeed', fields)],
        wires: [wire('start', 'n'), wire('start', 'm'), dataWire('by', 'n', 'amount'), dataWire('by', 'm', 'amount')],
      }),
      unoR3,
    )

    expect(animation?.nodes.slice(1, 3)).toMatchObject([
      { direction: 'down', amount: { shared: 0 } },
      { direction: 'up', amount: { shared: 0 } },
    ])
  })
})

describe('a Change the export refuses', () => {
  const anything = (value: unknown) => value as never
  const whole = 'Change Brightness: "Amount" must be a whole number from 0 to 255.'

  it.each<[string, Partial<Fields>, string, string]>([
    ['no Target', { target: null }, 'emptyField', 'Change Brightness: "Target" is empty.'],
    ['an empty amount', { amount: null }, 'emptyField', 'Change Brightness: "Amount" is empty.'],
    ['an empty duration', { duration: null }, 'emptyField', 'Change Brightness: "Over seconds" is empty.'],
    ['a negative amount', { amount: -1 }, 'valueOutOfRange', whole],
    ['an amount above 255', { amount: 256 }, 'valueOutOfRange', whole],
    ['an amount that is not whole', { amount: 1.5 }, 'valueOutOfRange', whole],
    ['a negative duration', { duration: -1 }, 'valueOutOfRange', 'Change Brightness: "Over seconds" must be 0 seconds or more.'],
    ['an unknown direction', { direction: anything('sideways') }, 'valueOutOfRange', 'Change Brightness: "Direction" must be one of Up, Down.'],
    ['a direction every object has', { direction: anything('toString') }, 'valueOutOfRange', 'Change Brightness: "Direction" must be one of Up, Down.'],
    [
      'an unknown easing',
      { easing: anything('bounce') },
      'valueOutOfRange',
      'Change Brightness: "Easing" must be one of Linear, Ease in, Ease out, Ease in-out.',
    ],
    [
      'a Target that is gone',
      { target: { kind: 'cocoon', cocoonId: 'gone' } },
      'missingTarget',
      'Change Brightness: Target no longer exists. Pick another Target.',
    ],
  ])('has one error for %s', (_what, given, kind, message) => {
    const { animation, problems } = analysisOf(change(given))

    expect(animation).toBeNull()
    expect(problems).toEqual([{ severity: 'error', kind, message, nodeId: 'n' }])
  })

  it('has an error for a random amount that could be negative', () => {
    const { animation, problems } = analysisOf(change(), { amount: { min: -10, max: 10 } })

    expect(animation).toBeNull()
    expect(problems).toMatchObject([{ kind: 'rangeDoesNotFit', nodeId: 'n', relatedNodeIds: ['amount'] }])
  })

  it('takes the ends of the 0–255 range', () => {
    expect(analysisOf(change({ amount: 0 })).animation?.nodes[1]).toMatchObject({ amount: 0 })
    expect(analysisOf(change({ amount: 255 })).animation?.nodes[1]).toMatchObject({ amount: 255 })
  })
})

describe('what a Change takes', () => {
  it('counts in the Loop Length for its duration, typed or random', () => {
    expect(analysisOf(change({ duration: 2.5 })).loopLength).toEqual({ shortest: 2.5, longest: 2.5, typical: 2.5 })
    expect(analysisOf(change(), { duration: { min: 1, max: 4 } }).loopLength).toEqual({ shortest: 1, longest: 4, typical: 2.5 })
  })

  it('counts in the board budget as one Node on one Path', () => {
    const { boardBudget } = analysisOf(change(), { amount: { min: 1, max: 4 } })

    expect(boardBudget).toMatchObject({ nodes: 2, flash: { estimatedBytes: 64 }, paths: { most: 1 } })
  })
})
