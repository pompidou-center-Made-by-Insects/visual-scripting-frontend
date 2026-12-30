import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import { BODY } from '../script/catalog'
import { expansionOf, isEffect, nodesStoodFor } from '../script/effects'
import type { NodeFields, Script, ScriptNode, Target } from '../script/types'
import { analyse } from './analyse'
import { dataWire, node, script, wire } from './testing'

const analysisOf = (s: Script) => analyse(s, unoR3)

const cocoon = (cocoonId: string): Target => ({ kind: 'cocoon', cocoonId })
const branch = (branchId: string): Target => ({ kind: 'branch', branchId })
const mobile: Target = { kind: 'mobile' }

const start = node('start', 'start', {})
const wait = (id: string, duration: number | null = 1) => node(id, 'wait', { duration })
const pulse = (id: string, fields: Partial<NodeFields['pulse']> = {}) =>
  node(id, 'pulse', { places: [mobile], property: 'brightness', low: 0, high: 255, seconds: 2, pulses: 3, ...fields })
const setBrightness = (id: string, target: Target | null, value = 100) =>
  node(id, 'setBrightness', { target, value, duration: 0, easing: 'linear' })
const random = (id: string, min: number | null, max: number | null, varyPerUse = false) =>
  node(id, 'randomNumber', { min, max, varyPerUse })

/** Start, then a Pulse, then a Wait of one second. */
const alone = (fields: Partial<NodeFields['pulse']> = {}, more: { nodes?: ScriptNode[]; wires?: Script['wires'] } = {}) =>
  script({
    nodes: [start, pulse('glow', fields), wait('after'), ...(more.nodes ?? [])],
    wires: [wire('start', 'glow'), wire('glow', 'after'), ...(more.wires ?? [])],
  })

describe('what a Pulse exports', () => {
  it('is a Repeat that takes its places up to High and down to Low, half the time each, softly, and then what follows', () => {
    const { animation, problems } = analysisOf(alone())

    expect(problems).toEqual([])
    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { type: 'repeat', count: 3, body: [3], done: [2] },
      { type: 'wait', duration: 1, next: [] },
      { type: 'setBrightness', target: { mobile: true }, value: 255, duration: 1, easing: 'easeInOut', next: [4] },
      { type: 'setBrightness', target: { mobile: true }, value: 0, duration: 1, easing: 'easeInOut', next: [] },
    ])
  })

  it('moves several places side by side, on Motor Speed, with Low above High', () => {
    const { animation } = analysisOf(
      alone({ places: [cocoon('c5'), branch('b1')], property: 'motorSpeed', low: 200, high: 20, seconds: 1, pulses: 1 }),
    )

    const set = { type: 'setMotor', duration: 0.5, easing: 'easeInOut' }
    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { type: 'repeat', count: 1, body: [3, 4], done: [2] },
      { type: 'wait', duration: 1, next: [] },
      { ...set, target: { cocoon: 4 }, value: 20, next: [5] },
      { ...set, target: { branch: 0 }, value: 20, next: [6] },
      { ...set, target: { cocoon: 4 }, value: 200, next: [] },
      { ...set, target: { branch: 0 }, value: 200, next: [] },
    ])
  })

  it('draws from a Random Number that varies per use in every field the value goes to', () => {
    const s = alone(
      { places: [cocoon('c1'), cocoon('c2')] },
      {
        nodes: [random('level', 10, 20, true), random('times', 1, 4, true)],
        wires: [dataWire('level', 'glow', 'high'), dataWire('times', 'glow', 'pulses')],
      },
    )

    expect(analysisOf(s).animation?.nodes).toMatchObject([
      { type: 'start' },
      { type: 'repeat', count: { min: 1, max: 4 } },
      { type: 'wait' },
      { target: { cocoon: 0 }, value: { min: 10, max: 20 } },
      { target: { cocoon: 1 }, value: { min: 10, max: 20 } },
      { target: { cocoon: 0 }, value: 0 },
      { target: { cocoon: 1 }, value: 0 },
    ])
  })

  it('reads a shared Random Number, drawn at the start of every pulse', () => {
    const s = alone(
      { places: [cocoon('c1'), cocoon('c2')] },
      { nodes: [random('level', 10, 20)], wires: [dataWire('level', 'glow', 'low')] },
    )

    expect(analysisOf(s).animation?.nodes).toMatchObject([
      { type: 'start' },
      { type: 'repeat', body: [7], done: [2] },
      { type: 'wait' },
      { value: 255 },
      { value: 255 },
      { value: { shared: 0 } },
      { value: { shared: 0 } },
      { type: 'draw', slot: 0, min: 10, max: 20, step: 1, next: [3, 4] },
    ])
  })

  it('acts once on a Cocoon listed on its own and through its Branch, without a warning', () => {
    const { animation, problems } = analysisOf(alone({ places: [cocoon('c2'), branch('b1')] }))

    expect(problems).toEqual([])
    expect(animation).toEqual(analysisOf(alone({ places: [branch('b1')] })).animation)
  })

  it('leads on into another Effect', () => {
    const s = script({
      nodes: [start, wait('a'), pulse('one', { pulses: 1 }), pulse('two', { pulses: 2 })],
      wires: [wire('start', 'a'), wire('a', 'one'), wire('one', 'two')],
    })

    expect(analysisOf(s).animation?.nodes).toMatchObject([
      { type: 'start', next: [1] },
      { type: 'wait', next: [2] },
      { type: 'repeat', count: 1, body: [4], done: [3] },
      { type: 'repeat', count: 2, body: [5], done: [] },
      { type: 'setBrightness', value: 255, next: [6] },
      { type: 'setBrightness', value: 255, next: [7] },
      { type: 'setBrightness', value: 0, next: [] },
      { type: 'setBrightness', value: 0, next: [] },
    ])
  })
})

describe('what a Pulse costs', () => {
  it('adds the length of its pulses to the Loop Length', () => {
    expect(analysisOf(alone()).loopLength).toEqual({ shortest: 7, longest: 7, typical: 7 })
    const s = alone({}, { nodes: [random('times', 1, 4)], wires: [dataWire('times', 'glow', 'pulses')] })
    expect(analysisOf(s).loopLength).toEqual({ shortest: 3, longest: 9, typical: 6 })
  })

  it('counts its Nodes in the board budget, and its places as Paths at once', () => {
    const { boardBudget } = analysisOf(alone({ places: [cocoon('c1'), cocoon('c2'), cocoon('c4')] }))

    // Start, the Wait, and a Repeat with two Sets for each place.
    expect(boardBudget).toMatchObject({ nodes: 9, paths: { most: 3 } })
  })

  it('says how many Nodes it stands for, or nothing while it cannot be expanded', () => {
    const counted = (fields: Partial<NodeFields['pulse']>) => {
      const s = alone(fields)
      const [effect] = s.nodes.filter(isEffect)
      return nodesStoodFor(s, effect!)
    }

    expect(counted({})).toBe(3)
    expect(counted({ places: [cocoon('c1'), cocoon('c4')] })).toBe(5)
    expect(counted({ places: [cocoon('c1'), branch('b1')] })).toBe(3)
    expect(counted({ high: null })).toBe(3)
    expect(counted({ places: [] })).toBeNull()
  })
})

describe('a Pulse that cannot be expanded', () => {
  it('is an error on it when it has no places', () => {
    const { problems, animation } = analysisOf(alone({ places: [] }))

    expect(problems).toEqual([
      { severity: 'error', kind: 'cannotExpand', message: 'Pulse: "Places" is empty. Add at least one place.', nodeId: 'glow' },
    ])
    expect(animation).toBeNull()
  })

  it('is an error on it when a place is no longer in the Mobile Setup', () => {
    expect(analysisOf(alone({ places: [cocoon('c1'), cocoon('c9'), branch('b9')] })).problems).toEqual([
      {
        severity: 'error',
        kind: 'cannotExpand',
        message: 'Pulse: A place in "Places" no longer exists. Pick another, or remove it.',
        nodeId: 'glow',
      },
    ])
  })

  it('gives one error for each reason', () => {
    const s = alone({ places: [], property: 'colour' as never })

    expect(analysisOf(s).problems.map((problem) => problem.message)).toEqual([
      'Pulse: "Places" is empty. Add at least one place.',
      'Pulse: "Property" must be one of Brightness, Motor Speed.',
    ])
  })

  it('lets a Path straight through, so that problems after it are still found', () => {
    const s = script({
      nodes: [start, pulse('glow', { places: [] }), setBrightness('dim', null), wait('other'), node('all', 'waitForAll', {})],
      wires: [wire('start', 'glow'), wire('start', 'other'), wire('glow', 'dim'), wire('dim', 'all'), wire('other', 'all')],
    })

    expect(analysisOf(s).problems.map(({ kind, nodeId }) => [kind, nodeId])).toEqual([
      ['cannotExpand', 'glow'],
      ['emptyField', 'dim'],
    ])
  })

  it('does not make a Repeat for some seconds around it look as if its passes took no time', () => {
    const s = script({
      nodes: [start, node('again', 'repeat', { runsFor: 'seconds', count: 1, seconds: 10 }), pulse('glow', { places: [] })],
      wires: [wire('start', 'again'), wire('again', 'glow', BODY)],
    })

    expect(analysisOf(s).problems).toMatchObject([{ kind: 'cannotExpand', nodeId: 'glow' }])
  })

  it('leaves the Loop Length unknown and its Nodes out of the board budget', () => {
    const { loopLength, boardBudget } = analysisOf(alone({ places: [] }))

    expect(loopLength).toBeNull()
    expect(boardBudget?.nodes).toBe(2)
    expect(boardBudget?.flash.estimatedBytes).toBe(2 * unoR3.flashBytesPerNode)
  })
})

describe('a Pulse not wired on from Start', () => {
  it.each([{}, { places: [] }, { high: null }])('gets the warning any Node gets, once, and nothing else: %o', (fields) => {
    const s = script({ nodes: [start, wait('hold'), pulse('glow', fields)], wires: [wire('start', 'hold')] })
    const { problems, loopLength } = analysisOf(s)

    expect(problems).toEqual([
      {
        severity: 'warning',
        kind: 'unreachable',
        message: 'Pulse is not connected to Start, so it is left out of the Animation.',
        nodeId: 'glow',
      },
    ])
    expect(loopLength).toEqual({ shortest: 1, longest: 1, typical: 1 })
  })
})

describe('problems inside a Pulse', () => {
  const everywhere = [cocoon('c1'), cocoon('c2')]

  it('are reported once on the Pulse, in the names of its fields', () => {
    const { problems } = analysisOf(alone({ places: everywhere, low: null, high: 300, seconds: null, pulses: 0 }))

    expect(problems.every((problem) => problem.severity === 'error' && problem.nodeId === 'glow')).toBe(true)
    expect(problems.map((problem) => problem.message).sort()).toEqual([
      'Pulse: "High" must be a whole number from 0 to 255.',
      'Pulse: "Low" is empty.',
      'Pulse: "Number of pulses" must be a whole number from 1 to 255.',
      'Pulse: "Seconds per pulse" is empty.',
    ])
  })

  it('say which field a Random Number does not fit, and mark both', () => {
    const s = alone(
      { places: everywhere },
      { nodes: [random('level', 0, 300)], wires: [dataWire('level', 'glow', 'high')] },
    )

    expect(analysisOf(s).problems).toEqual([
      {
        severity: 'error',
        kind: 'rangeDoesNotFit',
        message: 'Random Number (0 to 300) does not fit "High" of Pulse, which takes a whole number from 0 to 255.',
        nodeId: 'glow',
        relatedNodeIds: ['level'],
      },
    ])
  })

  it('leave a Random Number its own problems', () => {
    const s = alone({ places: everywhere }, { nodes: [random('level', 9, 2)], wires: [dataWire('level', 'glow', 'high')] })

    expect(analysisOf(s).problems).toMatchObject([{ kind: 'minAboveMax', nodeId: 'level' }])
  })

  it('name the Pulse where Paths split at it', () => {
    const s = script({
      nodes: [start, pulse('glow'), wait('a'), wait('b'), wait('c'), node('all', 'waitForAll', {})],
      wires: [wire('start', 'glow'), wire('glow', 'a'), wire('glow', 'b'), wire('a', 'c'), wire('b', 'c'), wire('c', 'all')],
    })

    expect(analysisOf(s).problems).toMatchObject([
      { kind: 'waitForAllMightNotComplete', message: expect.stringContaining('split at Pulse'), relatedNodeIds: ['glow'] },
    ])
  })

  it('does not take a Random Number that a file wires into a field that is typed only', () => {
    const s = alone({}, { nodes: [random('level', 4, 4)], wires: [dataWire('level', 'glow', 'seconds')] })

    expect(analysisOf(s).loopLength?.longest).toBe(7)
  })
})

describe('a Pulse that collides', () => {
  /** A Pulse and another Node begun together. */
  const beside = (places: Target[], other: ScriptNode) =>
    script({ nodes: [start, pulse('glow', { places }), other], wires: [wire('start', 'glow'), wire('start', other.id)] })

  it('gives one warning for the property, whatever they share', () => {
    const { problems } = analysisOf(beside([cocoon('c1'), cocoon('c4'), cocoon('c5')], setBrightness('dim', mobile)))

    expect(problems).toEqual([
      {
        severity: 'warning',
        kind: 'collision',
        message:
          'Set Brightness and Pulse may run at the same time, on parallel Paths, and both act on the Brightness of Cocoon 1, Cocoon 4 and Cocoon 5. Whichever runs later wins.',
        nodeId: 'dim',
        relatedNodeIds: ['glow'],
      },
    ])
  })

  it('gives one warning for two Pulses, and none when they share no Cocoon or property', () => {
    expect(analysisOf(beside([branch('b1'), cocoon('c4')], pulse('other'))).problems).toMatchObject([
      { kind: 'collision', message: expect.stringContaining('Two Pulse Nodes'), nodeId: 'glow', relatedNodeIds: ['other'] },
    ])
    expect(analysisOf(beside([branch('b1')], pulse('other', { places: [branch('b2')] }))).problems).toEqual([])
    expect(analysisOf(beside([branch('b1')], pulse('other', { property: 'motorSpeed' }))).problems).toEqual([])
  })

  it('is warned about once when parallel Paths both lead to it', () => {
    const s = script({
      nodes: [start, wait('a'), wait('b'), pulse('glow', { places: [cocoon('c1'), cocoon('c2')] })],
      wires: [wire('start', 'a'), wire('start', 'b'), wire('a', 'glow'), wire('b', 'glow')],
    })

    expect(analysisOf(s).problems).toEqual([
      {
        severity: 'warning',
        kind: 'collision',
        message:
          'Pulse may run twice at the same time, on parallel Paths that both lead to it, and acts on the Brightness of Cocoon 1 and Cocoon 2 each time. Whichever runs later wins.',
        nodeId: 'glow',
      },
    ])
  })
})

describe('the Effects', () => {
  it('leave exactly the Nodes they stand for in the Animation, with ids of any kind in the Script', () => {
    const s = script({
      nodes: [start, pulse('glow'), wait('glow/repeat'), wait('glow/rise-1')],
      wires: [wire('start', 'glow/repeat'), wire('glow/repeat', 'glow'), wire('glow', 'glow/rise-1')],
    })
    const expansion = expansionOf(s, s.nodes.filter(isEffect)[0]!)

    expect(expansion).toMatchObject({ ok: true })
    expect(analysisOf(s).animation?.nodes.map((n) => n.type)).toEqual(['start', 'wait', 'repeat', 'wait', 'setBrightness', 'setBrightness'])
  })
})
