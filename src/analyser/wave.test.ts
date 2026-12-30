import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import type { NodeFields, Script, ScriptNode, Target } from '../script/types'
import { analyse } from './analyse'
import { dataWire, node, script, wire } from './testing'

const analysisOf = (s: Script) => analyse(s, unoR3)

const cocoon = (cocoonId: string): Target => ({ kind: 'cocoon', cocoonId })
const branch = (branchId: string): Target => ({ kind: 'branch', branchId })

const start = node('start', 'start', {})
const wait = (id: string, duration = 1) => node(id, 'wait', { duration })
const everyCocoon = ['c1', 'c2', 'c3', 'c4', 'c5'].map(cocoon)
const wave = (id: string, fields: Partial<NodeFields['wave']> = {}) =>
  node(id, 'wave', { places: everyCocoon, property: 'brightness', low: 0, high: 255, seconds: 1, ...fields })
const random = (id: string, min: number, max: number, varyPerUse = false) => node(id, 'randomNumber', { min, max, varyPerUse })

/** Start, then a Wave, then a Wait of one second. */
const alone = (fields: Partial<NodeFields['wave']> = {}, more: { nodes?: ScriptNode[]; wires?: Script['wires'] } = {}) =>
  script({
    nodes: [start, wave('ripple', fields), wait('after'), ...(more.nodes ?? [])],
    wires: [wire('start', 'ripple'), wire('ripple', 'after'), ...(more.wires ?? [])],
  })

const messagesOf = (s: Script) => analysisOf(s).problems.map(({ message }) => message)

describe('what a Wave exports', () => {
  it('takes each place up while the one before goes down, softly, each step ended by a Wait for All, and the last one down', () => {
    const { animation, problems } = analysisOf(alone({ places: [cocoon('c3'), branch('b2'), cocoon('c1')], low: 10, high: 200, seconds: 2 }))

    const move = { type: 'setBrightness', duration: 2, easing: 'easeInOut' }
    const [third, second, first] = [{ cocoon: 2 }, { branch: 1 }, { cocoon: 0 }]
    expect(problems).toEqual([])
    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { ...move, target: third, value: 200, next: [2, 3] },
      { ...move, target: third, value: 10, next: [4] },
      { ...move, target: second, value: 200, next: [4] },
      { type: 'waitForAll', arrivals: 2, next: [5, 6] },
      { ...move, target: second, value: 10, next: [7] },
      { ...move, target: first, value: 200, next: [7] },
      { type: 'waitForAll', arrivals: 2, next: [8] },
      { ...move, target: first, value: 10, next: [9] },
      { type: 'wait', duration: 1, next: [] },
    ])
  })

  it('raises and lowers a single place', () => {
    const { animation, problems, loopLength, boardBudget } = analysisOf(
      alone({ places: [branch('b1')], property: 'motorSpeed', low: 200, high: 20 }),
    )

    const move = { type: 'setMotor', target: { branch: 0 }, duration: 1, easing: 'easeInOut' }
    expect(problems).toEqual([])
    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { ...move, value: 20, next: [2] },
      { ...move, value: 200, next: [3] },
      { type: 'wait', duration: 1, next: [] },
    ])
    expect(loopLength).toEqual({ shortest: 3, longest: 3, typical: 3 })
    expect(boardBudget).toMatchObject({ nodes: 4, paths: { most: 1 } })
  })
})


describe('what a Wave costs', () => {
  it('adds one rise for each place, and the last fall, to the Loop Length', () => {
    // Five rises, one fall and the Wait.
    expect(analysisOf(alone()).loopLength).toEqual({ shortest: 7, longest: 7, typical: 7 })
    const s = alone({ places: [cocoon('c1'), cocoon('c2')] }, { nodes: [random('pace', 1, 3)], wires: [dataWire('pace', 'ripple', 'seconds')] })
    expect(analysisOf(s).loopLength).toEqual({ shortest: 4, longest: 10, typical: 7 })
  })

  it('counts its Nodes in the board budget, and two Paths at once', () => {
    // Start and the Wait, and for five places ten Sets and four Waits for All.
    expect(analysisOf(alone()).boardBudget).toMatchObject({ nodes: 16, paths: { most: 2 } })
  })
})

describe('the places of a Wave', () => {
  it('may go there and back, without a warning of colliding with itself', () => {
    const { problems, animation } = analysisOf(alone({ places: ['c1', 'c2', 'c3', 'c2', 'c1'].map(cocoon) }))

    expect(problems).toEqual([])
    const rises = animation!.nodes.flatMap((n) => (n.type === 'setBrightness' && n.value === 255 ? [n.target] : []))
    expect(rises).toEqual([0, 1, 2, 1, 0].map((index) => ({ cocoon: index })))
  })

  it('may not share a Cocoon with the next, and each two that do are an error on the Wave', () => {
    const { problems, animation } = analysisOf(alone({ places: [cocoon('c1'), branch('b1'), cocoon('c4'), cocoon('c4')] }))

    expect(animation).toBeNull()
    expect(problems).toEqual(
      [
        'Wave: Place 1 (Cocoon 1) and place 2 (Branch 1) share a Cocoon, which cannot fall and rise at once. Put another place between them, or remove one.',
        'Wave: Place 3 (Cocoon 4) and place 4 (Cocoon 4) share a Cocoon, which cannot fall and rise at once. Put another place between them, or remove one.',
      ].map((message) => ({ severity: 'error', kind: 'cannotExpand', message, nodeId: 'ripple' })),
    )
  })

  it('may not be none', () => {
    expect(analysisOf(alone({ places: [] })).problems).toEqual([
      { severity: 'error', kind: 'cannotExpand', message: 'Wave: "Places" is empty. Add at least one place.', nodeId: 'ripple' },
    ])
  })
})

describe('problems inside a Wave', () => {
  it('are reported once on the Wave, in the names of its fields', () => {
    expect(messagesOf(alone({ low: null, high: 300, seconds: null })).sort()).toEqual([
      'Wave: "High" must be a whole number from 0 to 255.',
      'Wave: "Low" is empty.',
      'Wave: "Seconds per Cocoon" is empty.',
    ])
  })

  it('give one warning for the property where it collides with another Node', () => {
    const s = script({ nodes: [start, wave('ripple'), wave('other')], wires: [wire('start', 'ripple'), wire('start', 'other')] })

    expect(analysisOf(s).problems).toMatchObject([
      { severity: 'warning', kind: 'collision', message: expect.stringContaining('Two Wave Nodes'), nodeId: 'ripple', relatedNodeIds: ['other'] },
    ])
  })
})

describe('Paths into a Wave', () => {
  const errorsOf = (s: Script) => analysisOf(s).problems.filter(({ severity }) => severity === 'error')

  it('may not be parallel: one error, in the words of the Effect', () => {
    const s = script({
      nodes: [start, wait('a'), wait('b'), wave('ripple')],
      wires: [wire('start', 'a'), wire('start', 'b'), wire('a', 'ripple'), wire('b', 'ripple')],
    })

    expect(errorsOf(s)).toEqual([
      {
        severity: 'error',
        kind: 'waitForAllMightNotComplete',
        message:
          'Wave might never complete: two Paths that split at Start can both lead to it, and it takes one Path at a time. Bring them together at a Wait for All before the Wave.',
        nodeId: 'ripple',
        relatedNodeIds: ['start'],
      },
    ])
  })

  it('may not come from both inside and outside the Body of a Repeat', () => {
    const s = script({
      nodes: [start, node('again', 'repeat', { count: 2 }), wait('b'), wave('ripple')],
      wires: [wire('start', 'again'), wire('start', 'b'), wire('again', 'ripple', 'body'), wire('b', 'ripple')],
    })

    expect(errorsOf(s)).toEqual([
      {
        severity: 'error',
        kind: 'waitForAllMightNotComplete',
        message:
          'Wave might never complete: a Path inside the Body of a Repeat leads to it, and so does one outside. Keep them on the same side of the Body, and bring parallel Paths together at a Wait for All before the Wave.',
        nodeId: 'ripple',
        relatedNodeIds: ['again'],
      },
    ])
  })

  it('may meet at a Wait for All before it, or be the options of a Random Choice', () => {
    const joined = script({
      nodes: [start, wait('a'), wait('b'), node('all', 'waitForAll', {}), wave('ripple')],
      wires: [wire('start', 'a'), wire('start', 'b'), wire('a', 'all'), wire('b', 'all'), wire('all', 'ripple')],
    })
    const chosen = script({
      nodes: [start, node('choice', 'randomChoice', { options: [{ id: 'o1', weight: 1 }, { id: 'o2', weight: 1 }] }), wait('a'), wave('ripple')],
      wires: [wire('start', 'choice'), wire('choice', 'a', 'o1'), wire('a', 'ripple'), wire('choice', 'ripple', 'o2')],
    })

    expect(analysisOf(joined).problems).toEqual([])
    expect(analysisOf(chosen).problems).toEqual([])
  })
})
