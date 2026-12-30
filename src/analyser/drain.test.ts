import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import type { NodeFields, Script, ScriptNode, Target } from '../script/types'
import { analyse } from './analyse'
import { dataWire, node, script, wire } from './testing'

const analysisOf = (s: Script) => analyse(s, unoR3)

const cocoon = (cocoonId: string): Target => ({ kind: 'cocoon', cocoonId })
const branch = (branchId: string): Target => ({ kind: 'branch', branchId })
const mobile: Target = { kind: 'mobile' }

const start = node('start', 'start', {})
const wait = (id: string, duration = 1) => node(id, 'wait', { duration })
/** From Branch 1 to Branch 2, unless the test says otherwise. The rest is as on a freshly added Drain. */
const drain = (id: string, fields: Partial<NodeFields['drain']> = {}) =>
  node(id, 'drain', {
    from: [branch('b1')],
    to: [branch('b2')],
    brightness: true,
    brightnessAmount: 50,
    motorSpeed: false,
    speedAmount: 50,
    seconds: 5,
    ...fields,
  })
const setBrightness = (id: string, target: Target, value: number) => node(id, 'setBrightness', { target, value, duration: 0, easing: 'linear' })
const setMotorSpeed = (id: string, target: Target, value: number) => node(id, 'setMotorSpeed', { target, value, duration: 0, easing: 'linear' })
const random = (id: string, min: number, max: number, varyPerUse = false) => node(id, 'randomNumber', { min, max, varyPerUse })

/** Start, then a Drain, then a Wait of one second. */
const alone = (fields: Partial<NodeFields['drain']> = {}, more: { nodes?: ScriptNode[]; wires?: Script['wires'] } = {}) =>
  script({
    nodes: [start, drain('flow', fields), wait('after'), ...(more.nodes ?? [])],
    wires: [wire('start', 'flow'), wire('flow', 'after'), ...(more.wires ?? [])],
  })

describe('what a Drain exports', () => {
  it('takes each From place down and each To place up by the amount, all together, and goes on from one Wait for All', () => {
    const { animation, problems } = analysisOf(alone({ from: [cocoon('c1'), cocoon('c3')], to: [branch('b2')], brightnessAmount: 80, seconds: 4 }))

    const change = { type: 'changeBrightness', amount: 80, duration: 4, easing: 'linear', next: [4] }
    expect(problems).toEqual([])
    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1, 2, 3] },
      { ...change, target: { cocoon: 0 }, direction: 'down' },
      { ...change, target: { cocoon: 2 }, direction: 'down' },
      { ...change, target: { branch: 1 }, direction: 'up' },
      { type: 'waitForAll', arrivals: 3, next: [5] },
      { type: 'wait', duration: 1, next: [] },
    ])
  })

  it('can act on Motor Speed instead, and then needs no Brightness amount', () => {
    const { animation, problems } = analysisOf(alone({ brightness: false, brightnessAmount: null, motorSpeed: true, speedAmount: 30 }))

    const change = { type: 'changeMotor', amount: 30, duration: 5, easing: 'linear', next: [3] }
    expect(problems).toEqual([])
    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1, 2] },
      { ...change, target: { branch: 0 }, direction: 'down' },
      { ...change, target: { branch: 1 }, direction: 'up' },
      { type: 'waitForAll', arrivals: 2, next: [4] },
      { type: 'wait', duration: 1, next: [] },
    ])
  })

  it('can act on both, each by its own amount over the same time', () => {
    const { animation, problems } = analysisOf(alone({ motorSpeed: true, speedAmount: 30 }))

    const [light, motor] = [{ type: 'changeBrightness', amount: 50 }, { type: 'changeMotor', amount: 30 }]
    const move = { duration: 5, easing: 'linear', next: [5] }
    expect(problems).toEqual([])
    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1, 2, 3, 4] },
      { ...light, ...move, target: { branch: 0 }, direction: 'down' },
      { ...light, ...move, target: { branch: 1 }, direction: 'up' },
      { ...motor, ...move, target: { branch: 0 }, direction: 'down' },
      { ...motor, ...move, target: { branch: 1 }, direction: 'up' },
      { type: 'waitForAll', arrivals: 4, next: [6] },
      { type: 'wait', duration: 1, next: [] },
    ])
  })

  it('leaves out a place wholly covered by another of its side', () => {
    const { animation } = analysisOf(alone({ from: [cocoon('c1'), branch('b1'), cocoon('c2')], to: [cocoon('c4'), cocoon('c4')] }))

    const targets = animation!.nodes.flatMap((n) => ('target' in n ? [n.target] : []))
    expect(targets).toEqual([{ branch: 0 }, { cocoon: 3 }])
  })
})

describe('what a Drain costs', () => {
  it('adds its seconds to the Loop Length, however many places and properties it has', () => {
    expect(analysisOf(alone()).loopLength).toEqual({ shortest: 6, longest: 6, typical: 6 })
    const s = alone({ motorSpeed: true, from: [cocoon('c1'), cocoon('c2')] }, { nodes: [random('pace', 1, 3)], wires: [dataWire('pace', 'flow', 'seconds')] })
    expect(analysisOf(s).loopLength).toEqual({ shortest: 2, longest: 4, typical: 3 })
  })

  it('counts its Nodes in the board budget, and a Path for each Change', () => {
    // Start and the Wait, and beside the Wait for All a Change for each place.
    expect(analysisOf(alone({ from: [cocoon('c1'), cocoon('c2')] })).boardBudget).toMatchObject({ nodes: 6, paths: { most: 3 } })
    expect(analysisOf(alone({ from: [cocoon('c1'), cocoon('c2')], motorSpeed: true })).boardBudget).toMatchObject({ nodes: 9, paths: { most: 6 } })
  })
})

describe('a Drain that cannot be expanded', () => {
  const errors = (...messages: string[]) =>
    messages.map((message) => ({ severity: 'error', kind: 'cannotExpand', message: `Drain: ${message}`, nodeId: 'flow' }))

  it('has no places on a side: one error for each side', () => {
    expect(analysisOf(alone({ from: [] })).problems).toEqual(errors('"From" is empty. Add at least one place.'))
    expect(analysisOf(alone({ to: [] })).problems).toEqual(errors('"To" is empty. Add at least one place.'))
    expect(analysisOf(alone({ from: [], to: [] })).problems).toHaveLength(2)
  })

  it('has a place that is no longer in the Mobile Setup', () => {
    expect(analysisOf(alone({ to: [cocoon('gone')] })).problems).toEqual(
      errors('A place in "To" no longer exists. Pick another, or remove it.'),
    )
  })

  it.each([
    ['listed on both', [cocoon('c1'), cocoon('c4')], [cocoon('c4')], 'Cocoon 4'],
    ['on one of them through its Branch', [branch('b1')], [cocoon('c5'), cocoon('c3'), cocoon('c2')], 'Cocoon 2 and Cocoon 3'],
    ['on one of them through the whole Mobile', [cocoon('c1')], [mobile], 'Cocoon 1'],
    ['on both through the whole Mobile', [mobile], [mobile], 'Cocoon 1, Cocoon 2, Cocoon 3, Cocoon 4 and Cocoon 5'],
  ])('has a Cocoon on both sides, %s', (_, from, to, named) => {
    expect(analysisOf(alone({ from, to })).problems).toEqual(
      errors(`"From" and "To" share ${named}, which cannot go down and up at once. Keep each Cocoon on one side only.`),
    )
  })

  it('has neither property on', () => {
    expect(analysisOf(alone({ brightness: false })).problems).toEqual(
      errors('Neither "Brightness" nor "Motor Speed" is on. Turn on at least one.'),
    )
  })
})

describe('Random Numbers in a Drain', () => {
  const fed = (field: string, number: ScriptNode, fields: Partial<NodeFields['drain']> = {}) =>
    alone(fields, { nodes: [number], wires: [dataWire(number.id, 'flow', field)] })
  const changesOf = (s: Script) => analysisOf(s).animation!.nodes.filter((n) => 'amount' in n)

  it('give both sides the same slot when shared, with no warning', () => {
    const s = fed('brightnessAmount', random('much', 10, 90))

    expect(analysisOf(s).problems).toEqual([])
    expect(changesOf(s)).toMatchObject([
      { direction: 'down', amount: { shared: 0 }, duration: 5 },
      { direction: 'up', amount: { shared: 0 }, duration: 5 },
    ])
  })

  it.each([
    ['brightnessAmount', 'Brightness amount'],
    ['speedAmount', 'Speed amount'],
    ['seconds', 'Seconds'],
  ])('warn once when one that varies per use is wired into %s, and still export', (field, label) => {
    const s = fed(field, random('much', 1, 9, true), { motorSpeed: true })

    expect(analysisOf(s).animation).not.toBeNull()
    expect(analysisOf(s).problems).toEqual([
      {
        severity: 'warning',
        kind: 'effectWarning',
        message: `Drain: "${label}" draws a new number for every use, because the Random Number wired into it varies per use. The two sides will not change equally. Turn off its "Vary per use" to give them the same number.`,
        nodeId: 'flow',
      },
    ])
  })

  it.each(['brightnessAmount', 'speedAmount', 'seconds'])('do not warn about one that varies per use but can only give one number, wired into %s', (field) => {
    const s = fed(field, random('much', 5, 5, true), { motorSpeed: true })

    expect(analysisOf(s).animation).not.toBeNull()
    expect(analysisOf(s).problems).toEqual([])
  })

  it('do not warn about a Drain that is not wired on from Start', () => {
    const s = script({ nodes: [start, drain('flow'), random('much', 1, 9, true)], wires: [dataWire('much', 'flow', 'brightnessAmount')] })

    expect(analysisOf(s).problems).toMatchObject([{ kind: 'unreachable', nodeId: 'flow' }])
  })

  it('do nothing in the amount of a property that is off', () => {
    const { problems, animation } = analysisOf(fed('speedAmount', random('much', -5, 900, true)))

    expect(problems).toEqual([])
    expect(animation).toEqual(analysisOf(alone()).animation)
  })
})

describe('problems inside a Drain', () => {
  const problemsOf = (nodes: ScriptNode[], wires: Script['wires']) => analysisOf(script({ nodes: [start, ...nodes], wires })).problems

  it('are reported once on the Drain, in the names of its fields', () => {
    const { problems } = analysisOf(alone({ motorSpeed: true, brightnessAmount: null, speedAmount: 300, seconds: null }))

    expect(problems.map(({ message }) => message).sort()).toEqual([
      'Drain: "Brightness amount" is empty.',
      'Drain: "Seconds" is empty.',
      'Drain: "Speed amount" must be a whole number from 0 to 255.',
    ])
  })

  it('give one collision warning for the property where a Set may run at the same time', () => {
    const problems = problemsOf(
      [drain('flow', { motorSpeed: true }), setBrightness('flash', mobile, 200)],
      [wire('start', 'flow'), wire('start', 'flash')],
    )

    expect(problems).toEqual([
      {
        severity: 'warning',
        kind: 'collision',
        message:
          'Drain and Set Brightness may run at the same time, on parallel Paths, and both act on the Brightness of the whole Mobile. Whichever runs later wins: the earlier one stops part-way, and the amounts do not add up.',
        nodeId: 'flow',
        relatedNodeIds: ['flash'],
      },
    ])
  })

  it('may not have parallel Paths lead to it: one error, in the words of the Effect', () => {
    const problems = problemsOf(
      [wait('a'), wait('b'), drain('flow')],
      [wire('start', 'a'), wire('start', 'b'), wire('a', 'flow'), wire('b', 'flow')],
    )

    expect(problems.filter(({ severity }) => severity === 'error')).toEqual([
      {
        severity: 'error',
        kind: 'waitForAllMightNotComplete',
        message:
          'Drain might never complete: two Paths that split at Start can both lead to it, and it takes one Path at a time. Bring them together at a Wait for All before the Drain.',
        nodeId: 'flow',
        relatedNodeIds: ['start'],
      },
    ])
  })
})

describe('the limit warning on a Drain', () => {
  /** Sets, one after another, and then a Drain. */
  const after = (sets: ScriptNode[], fields: Partial<NodeFields['drain']>, more: { nodes?: ScriptNode[]; wires?: Script['wires'] } = {}) => {
    const ids = ['start', ...sets.map(({ id }) => id), 'flow']
    return script({
      nodes: [start, ...sets, drain('flow', fields), ...(more.nodes ?? [])],
      wires: [...ids.slice(1).map((id, i) => wire(ids[i]!, id)), ...(more.wires ?? [])],
    })
  }
  const warnings = (...messages: string[]) =>
    messages.map((message) => ({ severity: 'warning', kind: 'changeMightReachLimit', message: `Drain: ${message}`, nodeId: 'flow' }))

  it('is given once for each side, whichever of its places it is about', () => {
    const s = after([setBrightness('dim', branch('b1'), 30), setBrightness('bright', branch('b2'), 230)], {
      from: [cocoon('c1'), cocoon('c2')],
      to: [cocoon('c4'), cocoon('c5')],
    })

    expect(analysisOf(s).animation).not.toBeNull()
    expect(analysisOf(s).problems).toEqual(
      warnings(
        '"Brightness amount" could take Cocoon 1 and Cocoon 2 below 0. It would stop at 0, before it has moved by the full amount.',
        '"Brightness amount" could take Cocoon 4 and Cocoon 5 above 255. It would stop at 255, before it has moved by the full amount.',
      ),
    )
  })

  it('names only the Cocoons that could get there, and leaves the other side alone', () => {
    const s = after([setBrightness('all', mobile, 100), setBrightness('dim', cocoon('c2'), 49)], {})

    expect(analysisOf(s).problems).toEqual(
      warnings('"Brightness amount" could take Cocoon 2 below 0. It would stop at 0, before it has moved by the full amount.'),
    )
  })

  it('is given for each property by its own amount', () => {
    const s = after([setBrightness('light', mobile, 60), setMotorSpeed('spin', mobile, 60)], {
      motorSpeed: true,
      brightnessAmount: 70,
      speedAmount: 80,
    })

    expect(analysisOf(s).problems).toEqual(
      warnings(
        '"Brightness amount" could take Branch 1 below 0. It would stop at 0, before it has moved by the full amount.',
        '"Speed amount" could take Branch 1 below 0. It would stop at 0, before it has moved by the full amount.',
      ),
    )
  })

  it('reckons with the most a random amount can be', () => {
    const fed = (most: number) =>
      after([setBrightness('all', mobile, 100)], {}, { nodes: [random('much', 0, most)], wires: [dataWire('much', 'flow', 'brightnessAmount')] })

    expect(analysisOf(fed(100)).problems).toEqual([])
    expect(analysisOf(fed(101)).problems).toMatchObject([{ kind: 'changeMightReachLimit', nodeId: 'flow' }])
  })

  it('is not given when a level lands on a limit or is unknown, and a Drain back returns to the level before', () => {
    expect(analysisOf(after([setBrightness('dim', branch('b1'), 50)], {})).problems).toEqual([])
    const back = script({
      nodes: [start, setBrightness('dim', branch('b1'), 50), setBrightness('bright', branch('b2'), 205), drain('flow'), drain('back', { from: [branch('b2')], to: [branch('b1')] })],
      wires: [wire('start', 'dim'), wire('dim', 'bright'), wire('bright', 'flow'), wire('flow', 'back')],
    })
    expect(analysisOf(back).problems).toEqual([])
  })
})
