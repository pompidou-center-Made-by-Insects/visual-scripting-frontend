import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import type { NodeFields, ScriptNode, Wire } from '../script/types'
import { analyse } from './analyse'
import { dataWire, node, script, wire } from './testing'

const nodesOf = (nodes: ScriptNode[], wires: Wire[]) => {
  const { animation, problems } = analyse(script({ nodes, wires }), unoR3)
  expect(problems.filter((problem) => problem.severity === 'error')).toEqual([])
  return animation!.nodes
}

const start = node('start', 'start', {})
const mobile = { kind: 'mobile' } as const
const level = (fields: Partial<NodeFields['randomNumber']> = {}) => node('level', 'randomNumber', { min: 80, max: 200, ...fields })
const spin = node('spin', 'setMotorSpeed', { target: mobile, value: null, duration: 0, easing: 'linear' })
const glow = node('glow', 'setBrightness', { target: mobile, value: null, duration: 0, easing: 'linear' })
const repeat = (id: string, count: number | null = 3) => node(id, 'repeat', { count })

/** A Set as the Animation holds it, but for what a test is about. */
const exportedSet = { target: { mobile: true }, duration: 0, easing: 'linear' }

describe('a Random Number that does not vary per use', () => {
  it('is drawn once after Start, and every Node wired to it reads that one number', () => {
    expect(
      nodesOf(
        [start, level(), spin, glow],
        [wire('start', 'spin'), wire('spin', 'glow'), dataWire('level', 'spin', 'value'), dataWire('level', 'glow', 'value')],
      ),
    ).toEqual([
      { type: 'start', next: [3] },
      { type: 'setMotor', ...exportedSet, value: { shared: 0 }, next: [2] },
      { type: 'setBrightness', ...exportedSet, value: { shared: 0 }, next: [] },
      { type: 'draw', slot: 0, min: 80, max: 200, step: 1, next: [1] },
    ])
  })

  it('is drawn before parallel Paths begin, so they all read the same number', () => {
    const nodes = nodesOf(
      [start, level(), spin, glow],
      [wire('start', 'spin'), wire('start', 'glow'), dataWire('level', 'spin', 'value'), dataWire('level', 'glow', 'value')],
    )

    expect(nodes[0]).toEqual({ type: 'start', next: [3] })
    expect(nodes[3]).toMatchObject({ type: 'draw', next: [1, 2] })
  })

  it('is drawn at the start of every pass of a Repeat, and only there when no Node outside reads it', () => {
    expect(
      nodesOf(
        [start, level(), repeat('again'), spin],
        [wire('start', 'again'), wire('again', 'spin', 'body'), dataWire('level', 'spin', 'value')],
      ),
    ).toEqual([
      { type: 'start', next: [1] },
      { type: 'repeat', count: 3, body: [3], done: [] },
      { type: 'setMotor', ...exportedSet, value: { shared: 0 }, next: [] },
      { type: 'draw', slot: 0, min: 80, max: 200, step: 1, next: [2] },
    ])
  })

  it('still changes every pass when a Node after the Repeat reads it too', () => {
    const nodes = nodesOf(
      [start, level(), repeat('again'), spin, glow],
      [
        wire('start', 'again'),
        wire('again', 'spin', 'body'),
        wire('again', 'glow', 'done'),
        dataWire('level', 'spin', 'value'),
        dataWire('level', 'glow', 'value'),
      ],
    )

    // One draw as the Animation starts, one in every pass, both into the slot both Sets read.
    expect(nodes[0]).toEqual({ type: 'start', next: [4] })
    expect(nodes[4]).toMatchObject({ type: 'draw', slot: 0, next: [1] })
    expect(nodes[1]).toMatchObject({ type: 'repeat', body: [5], done: [3] })
    expect(nodes[5]).toMatchObject({ type: 'draw', slot: 0, next: [2] })
    expect([nodes[2], nodes[3]]).toMatchObject([{ value: { shared: 0 } }, { value: { shared: 0 } }])
  })

  it('is drawn on every pass of each of nested Repeats', () => {
    const nodes = nodesOf(
      [start, level(), repeat('outer'), repeat('inner'), spin],
      [wire('start', 'outer'), wire('outer', 'inner', 'body'), wire('inner', 'spin', 'body'), dataWire('level', 'spin', 'value')],
    )

    expect(nodes).toHaveLength(6)
    expect(nodes[0]).toEqual({ type: 'start', next: [1] })
    expect(nodes[1]).toMatchObject({ type: 'repeat', body: [4] })
    expect(nodes[4]).toMatchObject({ type: 'draw', slot: 0, next: [2] })
    expect(nodes[2]).toMatchObject({ type: 'repeat', body: [5] })
    expect(nodes[5]).toMatchObject({ type: 'draw', slot: 0, next: [3] })
  })

  it('changes on a pass whose Random Choice skips the inner Repeat that reads it, for a Node after the Repeats', () => {
    const nodes = nodesOf(
      [
        start,
        level(),
        repeat('outer'),
        node('choice', 'randomChoice', { options: [{ id: 'in', weight: 1 }, { id: 'past', weight: 1 }] }),
        repeat('inner'),
        spin,
        glow,
      ],
      [
        wire('start', 'outer'),
        wire('outer', 'choice', 'body'),
        wire('choice', 'inner', 'in'),
        wire('inner', 'spin', 'body'),
        wire('outer', 'glow', 'done'),
        dataWire('level', 'spin', 'value'),
        dataWire('level', 'glow', 'value'),
      ],
    )

    const outer = nodes[1]!
    expect(outer.type).toBe('repeat')
    expect(nodes[outer.type === 'repeat' ? outer.body[0]! : -1]).toMatchObject({ type: 'draw', slot: 0 })
  })

  it('is drawn before the Repeat whose count reads it', () => {
    expect(
      nodesOf(
        [start, level({ min: 2, max: 5 }), repeat('again', null)],
        [wire('start', 'again'), dataWire('level', 'again', 'count')],
      ),
    ).toEqual([
      { type: 'start', next: [2] },
      { type: 'repeat', count: { shared: 0 }, body: [], done: [] },
      { type: 'draw', slot: 0, min: 2, max: 5, step: 1, next: [1] },
    ])
  })

  it('has a slot of its own beside another, drawn one after the other', () => {
    const nodes = nodesOf(
      [start, level(), node('other', 'randomNumber', { min: 1, max: 9 }), spin, glow],
      [wire('start', 'spin'), wire('spin', 'glow'), dataWire('level', 'spin', 'value'), dataWire('other', 'glow', 'value')],
    )

    expect(nodes[0]).toEqual({ type: 'start', next: [3] })
    expect(nodes.slice(3)).toEqual([
      { type: 'draw', slot: 0, min: 80, max: 200, step: 1, next: [4] },
      { type: 'draw', slot: 1, min: 1, max: 9, step: 1, next: [1] },
    ])
    expect([nodes[1], nodes[2]]).toMatchObject([{ value: { shared: 0 } }, { value: { shared: 1 } }])
  })

  const hold = node('hold', 'wait', { duration: null })

  it('is drawn in steps of 0.05 seconds when only durations read it', () => {
    const nodes = nodesOf(
      [start, level({ min: 0.05, max: 0.3 }), hold],
      [wire('start', 'hold'), dataWire('level', 'hold', 'duration')],
    )

    expect(nodes[1]).toEqual({ type: 'wait', duration: { shared: 0 }, next: [] })
    expect(nodes[2]).toMatchObject({ type: 'draw', min: 0.05, max: 0.3, step: 0.05 })
  })

  it('is drawn in whole numbers when a level reads it beside a duration', () => {
    const nodes = nodesOf(
      [start, level({ min: 2, max: 6 }), hold, glow],
      [wire('start', 'hold'), wire('hold', 'glow'), dataWire('level', 'hold', 'duration'), dataWire('level', 'glow', 'value')],
    )

    expect(nodes[3]).toMatchObject({ type: 'draw', min: 2, max: 6, step: 1 })
  })

  it('leaves the number of Paths a Wait for All waits for as it was', () => {
    const nodes = nodesOf(
      [start, level(), spin, node('all', 'waitForAll', {})],
      [wire('start', 'spin'), wire('start', 'all'), wire('spin', 'all'), dataWire('level', 'spin', 'value')],
    )

    expect(nodes[2]).toEqual({ type: 'waitForAll', arrivals: 2, next: [] })
    expect(nodes[3]).toMatchObject({ type: 'draw', next: [1, 2] })
  })
})

describe('a Random Number that varies per use', () => {
  it('is a range in every field it is wired into, with no draw step', () => {
    expect(
      nodesOf(
        [start, level({ varyPerUse: true }), spin, glow],
        [wire('start', 'spin'), wire('spin', 'glow'), dataWire('level', 'spin', 'value'), dataWire('level', 'glow', 'value')],
      ),
    ).toEqual([
      { type: 'start', next: [1] },
      { type: 'setMotor', ...exportedSet, value: { min: 80, max: 200 }, next: [2] },
      { type: 'setBrightness', ...exportedSet, value: { min: 80, max: 200 }, next: [] },
    ])
  })
})
