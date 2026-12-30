import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import { BODY, catalog } from '../script/catalog'
import { isEffect, nodesStoodFor } from '../script/effects'
import { placeCocoon } from '../script/mobile'
import type { NodeFields, Script, ScriptNode, Target } from '../script/types'
import { analyse } from './analyse'
import { dataWire, node, script, wire } from './testing'

const analysisOf = (s: Script) => analyse(s, unoR3)

const cocoon = (cocoonId: string): Target => ({ kind: 'cocoon', cocoonId })
const branch = (branchId: string): Target => ({ kind: 'branch', branchId })

const start = node('start', 'start', {})
const flicker = (id: string, fields: Partial<NodeFields['flicker']> = {}) =>
  node(id, 'flicker', { ...catalog.flicker.defaults, ...fields })
const beat = (min: number, max: number, varyPerUse = false) => node('beat', 'randomNumber', { min, max, varyPerUse })

/** Start, then a Flicker, with its beat from a Random Number if one is given. */
const alone = (fields: Partial<NodeFields['flicker']> = {}, random?: ScriptNode) =>
  script({
    nodes: [start, flicker('spark', fields), ...(random ? [random] : [])],
    wires: [wire('start', 'spark'), ...(random ? [dataWire('beat', 'spark', 'beat')] : [])],
  })

const standsFor = (s: Script) => nodesStoodFor(s, s.nodes.filter(isEffect)[0]!)
const messagesOf = (s: Script) => analysisOf(s).problems.map((problem) => problem.message)

describe('what a Flicker exports', () => {
  it('is a Repeat for its seconds less a beat, that gives each Cocoon an even chance to jump and then waits a beat', () => {
    const s = script({
      nodes: [start, flicker('spark', { places: [cocoon('c5'), cocoon('c2')], lowest: 20, highest: 90 }), node('after', 'wait', { duration: 1 })],
      wires: [wire('start', 'spark'), wire('spark', 'after')],
    })
    const { animation, problems } = analysisOf(s)

    expect(problems).toEqual([])
    const jump = { type: 'setBrightness', value: { min: 20, max: 90 }, duration: 0, easing: 'linear' }
    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { type: 'repeat', seconds: 4.9, body: [3], done: [2] },
      { type: 'wait', duration: 1, next: [] },
      { type: 'randomChoice', options: [{ weight: 1, next: [4] }, { weight: 1, next: [5] }] },
      { ...jump, target: { cocoon: 1 }, next: [5] },
      { type: 'randomChoice', options: [{ weight: 1, next: [6] }, { weight: 1, next: [7] }] },
      { ...jump, target: { cocoon: 4 }, next: [7] },
      { type: 'wait', duration: 0.1, next: [] },
    ])
  })

  it('is 12 Nodes on one Path for the whole Mobile as built, and shows 13', () => {
    const s = alone()
    const { animation, boardBudget } = analysisOf(s)

    expect(animation?.nodes).toHaveLength(1 + 12)
    expect(boardBudget).toMatchObject({ nodes: 1 + 12, paths: { most: 1 } })
    expect(standsFor(s)).toBe(13)
  })

  it('draws every beat from a Random Number that varies per use, and leaves room for the longest', () => {
    expect(analysisOf(alone({ places: [cocoon('c1')] }, beat(0.05, 0.3, true))).animation?.nodes).toMatchObject([
      { type: 'start' },
      { type: 'repeat', seconds: 4.7 },
      { type: 'randomChoice' },
      { type: 'setBrightness', value: { min: 0, max: 255 } },
      { type: 'wait', duration: { min: 0.05, max: 0.3 } },
    ])
  })

  it('reads a shared beat, drawn at the start of every pass, while each jump draws its own level', () => {
    expect(analysisOf(alone({ places: [cocoon('c1')] }, beat(0.05, 0.3))).animation?.nodes).toMatchObject([
      { type: 'start', next: [1] },
      { type: 'repeat', seconds: 4.7, body: [5] },
      { type: 'randomChoice' },
      { type: 'setBrightness', value: { min: 0, max: 255 } },
      { type: 'wait', duration: { shared: 0 } },
      { type: 'draw', slot: 0, min: 0.05, max: 0.3, step: 0.05, next: [2] },
    ])
  })

  it('acts once on a Cocoon that is in several places', () => {
    const { animation, problems } = analysisOf(alone({ places: [cocoon('c2'), branch('b1'), cocoon('c2')] }))

    expect(problems).toEqual([])
    expect(animation).toEqual(analysisOf(alone({ places: [branch('b1')] })).animation)
  })

  it('follows a Cocoon added to its Branch', () => {
    const before = alone({ places: [branch('b2')] })
    const after = placeCocoon(before, 'c1', 'b2')
    const targets = (s: Script) =>
      analysisOf(s).animation?.nodes.flatMap((n) => (n.type === 'setBrightness' ? [n.target] : []))

    expect([standsFor(before), standsFor(after)]).toEqual([7, 9])
    expect(targets(before)).toEqual([{ cocoon: 3 }, { cocoon: 4 }])
    expect(targets(after)).toEqual([{ cocoon: 0 }, { cocoon: 3 }, { cocoon: 4 }])
  })
})

describe('how long a Flicker takes', () => {
  it('is its Seconds at the longest, and a beat less at the shortest', () => {
    expect(analysisOf(alone()).loopLength).toEqual({ shortest: 4.9, longest: 5, typical: expect.closeTo(4.95) })
  })

  it.each([true, false])('is never longer than its Seconds with a random beat (varying per use: %s)', (varyPerUse) => {
    const { loopLength } = analysisOf(alone({}, beat(0.05, 0.3, varyPerUse)))

    expect(loopLength).toMatchObject({ shortest: 4.7, longest: 5 })
  })

  // The numbers of the Animation are thousandths of a second, so they are added as such.
  it.each([
    [0.3, 0.1, 200, 100],
    [0.7, 0.15, 550, 150],
    [1.005, 0.1, 905, 100],
    // Rounded to the nearest, these would last longer than the artist typed.
    [1.2345, 0.1, 1134, 100],
    [0.9996, 0.0005, 998, 1],
  ])('exports %s seconds with a beat of %s as whole thousandths, adding up to no more', (seconds, typed, time, wait) => {
    const nodes = analysisOf(alone({ seconds, beat: typed })).animation?.nodes ?? []

    expect(nodes.find((n) => n.type === 'repeat')).toMatchObject({ seconds: time / 1000 })
    expect(nodes.find((n) => n.type === 'wait')).toMatchObject({ duration: wait / 1000 })
    expect(time + wait).toBeLessThanOrEqual(seconds * 1000 + 1e-6)
  })
})

describe('the errors of a Flicker', () => {
  it('are on it, one for each reason it cannot be expanded', () => {
    const s = alone({ places: [], lowest: 9, highest: 5, beat: 0 })

    expect(analysisOf(s).problems).toEqual(
      [
        'Flicker: "Places" is empty. Add at least one place.',
        'Flicker: "Lowest" is above "Highest".',
        'Flicker: "Beat" could be 0 seconds. Every beat must take some time.',
      ].map((message) => ({ severity: 'error', kind: 'cannotExpand', message, nodeId: 'spark' })),
    )
    expect(analysisOf(s).animation).toBeNull()
    expect(standsFor(s)).toBeNull()
  })

  it('say when a place is no longer in the Mobile Setup', () => {
    expect(messagesOf(alone({ places: [cocoon('c9')] }))).toEqual([
      'Flicker: A place in "Places" no longer exists. Pick another, or remove it.',
    ])
  })

  it('are none for one level only', () => {
    expect(messagesOf(alone({ lowest: 9, highest: 9 }))).toEqual([])
  })

  it.each([
    ['typed as none', alone({ beat: 0 })],
    ['typed so short that it is exported as none', alone({ beat: 0.0004 })],
    ['longer than its Seconds too', alone({ beat: 0, seconds: 0 })],
    ['from a Random Number', alone({}, beat(0, 0.3))],
    ['from a Random Number that varies per use', alone({}, beat(0, 0.3, true))],
  ])('say only that the beat can be 0: %s', (_, s) => {
    expect(messagesOf(s)).toEqual(['Flicker: "Beat" could be 0 seconds. Every beat must take some time.'])
  })

  it('say only that the beat can be 0 inside a Repeat for some seconds', () => {
    const s = script({
      nodes: [start, node('again', 'repeat', { runsFor: 'seconds', count: 1, seconds: 9 }), flicker('spark', { beat: 0 })],
      wires: [wire('start', 'again'), wire('again', 'spark', BODY)],
    })

    expect(messagesOf(s)).toEqual(['Flicker: "Beat" could be 0 seconds. Every beat must take some time.'])
  })

  it('say when its Seconds are not longer than the longest beat', () => {
    expect(messagesOf(alone({ seconds: 0.1 }))).toEqual(['Flicker: "Seconds" must be longer than the longest beat, 0.1 seconds.'])
    expect(messagesOf(alone({ seconds: 0.3 }, beat(0.05, 0.3)))).toEqual([
      'Flicker: "Seconds" must be longer than the longest beat, 0.3 seconds.',
    ])
    expect(messagesOf(alone({ seconds: 0.35 }, beat(0.05, 0.3)))).toEqual([])
  })

  it('name its own fields for a number that is empty or out of range', () => {
    expect(messagesOf(alone({ lowest: null, highest: null, seconds: null, beat: null })).sort()).toEqual([
      'Flicker: "Beat" is empty.',
      'Flicker: "Highest" is empty.',
      'Flicker: "Lowest" is empty.',
      'Flicker: "Seconds" is empty.',
    ])
    expect(messagesOf(alone({ lowest: -1, highest: 300 }))).toEqual([
      'Flicker: "Lowest" must be a whole number from 0 to 255.',
      'Flicker: "Highest" must be a whole number from 0 to 255.',
    ])
    expect(messagesOf(alone({ seconds: -1, beat: -1 })).sort()).toEqual([
      'Flicker: "Beat" must be 0 seconds or more.',
      'Flicker: "Seconds" must be 0 seconds or more.',
    ])
  })

  it('leave a Random Number wired into the beat its own', () => {
    expect(messagesOf(alone({}, beat(0.3, 0.05)))).toEqual(['Random Number: the minimum (0.3) is greater than the maximum (0.05).'])
    expect(messagesOf(alone({}, beat(0.03, 0.3)))).toEqual([
      'Random Number (0.03 to 0.3) does not fit "Beat" of Flicker, which takes seconds in steps of 0.05 (0, 0.05, 0.1, 0.15, …).',
    ])
  })
})
