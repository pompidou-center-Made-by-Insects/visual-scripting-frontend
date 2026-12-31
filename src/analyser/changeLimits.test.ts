import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import { BODY, DONE } from '../script/catalog'
import type { Script, ScriptNode, Target, Wire } from '../script/types'
import { analyse } from './analyse'
import { dataWire, node, script, wire } from './testing'

const start = node('start', 'start', {})
const first: Target = { kind: 'cocoon', cocoonId: 'c1' }
const wait = (id: string, duration = 1) => node(id, 'wait', { duration })
const set = (id: string, value: number, target: Target = first) => node(id, 'setBrightness', { target, value, duration: 1, easing: 'linear' })
const change = (direction: 'up' | 'down') => (id: string, amount: number, target: Target = first) =>
  node(id, 'changeBrightness', { target, direction, amount, duration: 1, easing: 'linear' })
const up = change('up')
const down = change('down')
const choice = (id: string, ...options: string[]) => node(id, 'randomChoice', { options: options.map((o) => ({ id: o, weight: 1 })) })
const times = (id: string, count: number) => node(id, 'repeat', { count })
const forSeconds = (id: string, seconds: number) => node(id, 'repeat', { runsFor: 'seconds', count: null, seconds })
const all = (id: string) => node(id, 'waitForAll', {})
const random = (id: string, min: number, max: number, varyPerUse = false) => node(id, 'randomNumber', { min, max, varyPerUse })

/** Wires the Nodes one after another. */
const chain = (...ids: string[]): Wire[] => ids.slice(1).map((id, i) => wire(ids[i]!, id))
const warningsOf = (s: Script) => analyse(s, unoR3).problems.filter((problem) => problem.kind === 'changeMightReachLimit')
/** The Changes that are warned about. The Script must be one that exports: the warning never blocks it. */
const warnedIn = (nodes: ScriptNode[], wires: Wire[]) => {
  const s = script({ nodes: [start, ...nodes], wires })
  expect(analyse(s, unoR3).animation).not.toBeNull()
  return warningsOf(s).map((problem) => problem.nodeId)
}
/** The same, for Nodes that follow one another from Start. */
const warnedInLine = (...nodes: ScriptNode[]) => warnedIn(nodes, chain('start', ...nodes.map((n) => n.id)))

describe('the warning that a Change could reach a limit', () => {
  it('names the Change, its field, the Cocoon and the limit, and still exports', () => {
    const { problems, animation } = analyse(
      script({ nodes: [start, set('set', 200), up('n', 56)], wires: chain('start', 'set', 'n') }),
      unoR3,
    )

    expect(problems).toEqual([
      {
        severity: 'warning',
        kind: 'changeMightReachLimit',
        message: 'Change Brightness: "Amount" could take Cocoon 1 above 255. It would stop at 255, before it has moved by the full amount.',
        nodeId: 'n',
      },
    ])
    expect(animation).not.toBeNull()
  })
})

describe('a level the editor can work out', () => {
  it.each<[string, ScriptNode[], string[]]>([
    ['up past 255', [set('set', 200), up('n', 56)], ['n']],
    ['up to exactly 255', [set('set', 200), up('n', 55)], []],
    ['down past 0', [set('set', 40), down('n', 41)], ['n']],
    ['down to exactly 0', [set('set', 40), down('n', 40)], []],
    ['by the Changes on the way', [set('set', 100), up('a', 100), wait('w'), down('b', 50), up('n', 106)], ['n']],
    ['by the Changes on the way, just within', [set('set', 100), up('a', 100), wait('w'), down('b', 50), up('n', 105)], []],
    ['by the latest Set', [set('a', 250), set('b', 100), up('n', 100)], []],
    // The first Change stops at 255, so the second begins there.
    ['after stopping at a limit', [set('set', 200), up('a', 100), down('n', 255)], ['a']],
    ['from 255 when all of it stopped there', [set('set', 200), up('a', 100), down('b', 200), down('n', 56)], ['a', 'n']],
    ['from 0 when all of it stopped there', [set('set', 40), down('a', 100), up('b', 200), up('n', 56)], ['a', 'n']],
  ])('is followed %s', (_what, nodes, warned) => {
    expect(warnedInLine(...nodes)).toEqual(warned)
  })

  it('is that of each Cocoon, and only those that could pass the limit are named', () => {
    const s = script({
      nodes: [start, set('all', 100, { kind: 'mobile' }), set('two', 200, { kind: 'branch', branchId: 'b2' }), up('n', 100, { kind: 'mobile' })],
      wires: chain('start', 'all', 'two', 'n'),
    })
    expect(warningsOf(s).map((problem) => problem.message)).toEqual([
      'Change Brightness: "Amount" could take Cocoon 4 and Cocoon 5 above 255. It would stop at 255, before it has moved by the full amount.',
    ])
  })

  it('names the whole Target when all of it could pass the limit', () => {
    const s = script({
      nodes: [start, set('set', 10, { kind: 'mobile' }), down('n', 11, { kind: 'branch', branchId: 'b2' })],
      wires: chain('start', 'set', 'n'),
    })
    expect(warningsOf(s).map((problem) => problem.message)).toEqual([
      'Change Brightness: "Amount" could take Branch 2 below 0. It would stop at 0, before it has moved by the full amount.',
    ])
  })

  it('is known after an Effect that sets it', () => {
    const pulse = node('glow', 'pulse', { places: [{ kind: 'mobile' }], property: 'brightness', low: 30, high: 200, seconds: 2, pulses: 3 })
    // A Pulse ends at its low level.
    expect(warnedInLine(pulse, up('n', 225))).toEqual([])
    expect(warnedInLine(pulse, up('n', 226))).toEqual(['n'])
  })

  it('keeps Motor Speed and Brightness apart', () => {
    const faster = node('n', 'changeMotorSpeed', { target: first, direction: 'up', amount: 100, duration: 0, easing: 'linear' })
    const motor = node('motor', 'setMotorSpeed', { target: first, value: 200, duration: 0, easing: 'linear' })
    expect(warnedInLine(set('light', 200), faster)).toEqual([])
    expect(warnedInLine(set('light', 0), motor, faster)).toEqual(['n'])
  })

  it('holds past a parallel Path that leaves the property alone, with a Wait for All after both or not', () => {
    const nodes = [set('set', 200), wait('w'), wait('v'), all('both'), up('n', 100)]
    expect(warnedIn(nodes, [...chain('start', 'set', 'both', 'n'), ...chain('start', 'w', 'both')])).toEqual(['n'])
    expect(warnedIn(nodes.filter(({ id }) => id !== 'both'), [...chain('start', 'set', 'n'), ...chain('start', 'w', 'v')])).toEqual(['n'])
  })
})

describe('a level nobody can know', () => {
  it('gives no warning for a Change with no Set before it, though one comes after it', () => {
    expect(warnedInLine(up('n', 255), set('set', 0))).toEqual([])
  })

  it('gives no warning for a Set of another Cocoon', () => {
    expect(warnedInLine(set('set', 200, { kind: 'cocoon', cocoonId: 'c2' }), up('n', 100))).toEqual([])
  })

  it('gives no warning when only some of the ways to the Change have a Set', () => {
    const nodes = [choice('c', 'x', 'y'), set('set', 200), wait('w'), up('n', 100)]
    const oneWay = [wire('start', 'c'), wire('c', 'set', 'x'), wire('set', 'n')]
    expect(warnedIn(nodes, [...oneWay, wire('c', 'w', 'y'), wire('w', 'n')])).toEqual([])
    expect(warnedIn(nodes.filter(({ id }) => id !== 'w'), [...oneWay, wire('c', 'n', 'y')])).toEqual([])
  })

  it('gives no warning beside a parallel Node on the same property, nor after it until another Set', () => {
    const nodes = [set('set', 200), up('n', 100), set('beside', 10), all('both'), up('after', 250), set('again', 200), up('known', 100)]
    const wires = [...chain('start', 'set', 'n', 'both', 'after', 'again', 'known'), ...chain('set', 'beside', 'both')]
    expect(warnedIn(nodes, wires)).toEqual(['known'])
  })

  it('gives no warning for a Change that two Paths may run at once', () => {
    const nodes = [set('set', 200), wait('a'), wait('b'), up('n', 100)]
    expect(warnedIn(nodes, [...chain('start', 'set', 'a', 'n'), ...chain('set', 'b', 'n')])).toEqual([])
  })

  it('gives no warning for a level or an amount that is empty', () => {
    const empty = node('set', 'setBrightness', { target: first, value: null, duration: 1, easing: 'linear' })
    expect(warningsOf(script({ nodes: [start, empty, up('n', 255)], wires: chain('start', 'set', 'n') }))).toEqual([])
    const none = node('n', 'changeBrightness', { target: first, direction: 'up', amount: null, duration: 1, easing: 'linear' })
    expect(warningsOf(script({ nodes: [start, set('set', 200), none], wires: chain('start', 'set', 'n') }))).toEqual([])
  })

  it('gives no warning in a Script whose wires lead back round', () => {
    const s = script({ nodes: [start, set('set', 200), up('n', 100)], wires: [...chain('start', 'set', 'n'), wire('n', 'set')] })
    expect(warningsOf(s)).toEqual([])
  })
})

describe('a random level', () => {
  const fed = (range: ScriptNode, by: ScriptNode, ...feeds: [string, string][]) =>
    warnedIn([set('set', 100), by, range], [...chain('start', 'set', by.id), ...feeds.map(([to, field]) => dataWire(range.id, to, field))])

  it.each([true, false])('is as far as its range goes (vary per use: %s)', (vary) => {
    expect(fed(random('r', 0, 155, vary), up('n', 100), ['set', 'value'])).toEqual([])
    expect(fed(random('r', 0, 156, vary), up('n', 100), ['set', 'value'])).toEqual(['n'])
    expect(fed(random('r', 100, 255, vary), down('n', 100), ['set', 'value'])).toEqual([])
    expect(fed(random('r', 99, 255, vary), down('n', 100), ['set', 'value'])).toEqual(['n'])
  })

  it.each([true, false])('takes in the most a random amount can be (vary per use: %s)', (vary) => {
    expect(fed(random('r', 0, 155, vary), up('n', 0), ['n', 'amount'])).toEqual([])
    expect(fed(random('r', 0, 156, vary), up('n', 0), ['n', 'amount'])).toEqual(['n'])
  })

  it('is the same number for every Node that shares it, so what goes up by it can come down by it', () => {
    const shared = [dataWire('r', 'a', 'amount'), dataWire('r', 'n', 'amount')]
    const nodes = (vary: boolean) => [set('set', 0), up('a', 0), down('n', 0), random('r', 0, 200, vary)]
    expect(warnedIn(nodes(false), [...chain('start', 'set', 'a', 'n'), ...shared])).toEqual([])
    expect(warnedIn(nodes(true), [...chain('start', 'set', 'a', 'n'), ...shared])).toEqual(['n'])
  })

  it('is another number in the next pass of a Repeat', () => {
    // Up by one number at the end of a pass, down by the next one at the start of the next pass.
    const nodes = [set('set', 100), times('rep', 2), down('n', 0), up('a', 0), random('r', 0, 60)]
    const wires = [...chain('start', 'set', 'rep'), wire('rep', 'n', BODY), wire('n', 'a'), dataWire('r', 'n', 'amount'), dataWire('r', 'a', 'amount')]
    expect(warnedIn(nodes, wires)).toEqual([])
    expect(warnedIn([set('set', 59), ...nodes.slice(1)], wires)).toEqual(['n'])
    // The number the last pass left is still in its slot after Done.
    const after = [...wires, wire('rep', 'last', DONE), dataWire('r', 'last', 'amount')]
    expect(warnedIn([set('set', 195), ...nodes.slice(1), up('last', 0)], after)).toEqual([])
    expect(warnedIn([set('set', 196), ...nodes.slice(1), up('last', 0)], after)).toEqual(['last'])
  })

  it('does not count on a shared number that a Repeat beside it draws again', () => {
    const nodes = [set('set', 0), up('a', 0), wait('w'), down('n', 0), forSeconds('rep', 5), wait('beat'), random('r', 1, 200)]
    const other = node('other', 'setMotorSpeed', { target: first, value: 0, duration: 0, easing: 'linear' })
    const wires = [...chain('start', 'set', 'a', 'w', 'n'), ...chain('start', 'rep'), wire('rep', 'beat', BODY), wire('beat', 'other')]
    const reads = [dataWire('r', 'a', 'amount'), dataWire('r', 'n', 'amount'), dataWire('r', 'other', 'value')]
    expect(warnedIn([...nodes, other], [...wires, ...reads])).toEqual(['n'])
  })
})

describe('a level that depends on a Random Choice', () => {
  const between = (low: number, high: number, n: ScriptNode) =>
    warnedIn(
      [choice('c', 'x', 'y'), set('low', low), set('high', high), n],
      [wire('start', 'c'), wire('c', 'low', 'x'), wire('c', 'high', 'y'), wire('low', 'n'), wire('high', 'n')],
    )

  it('is as low and as high as any option can leave it', () => {
    expect(between(50, 155, up('n', 100))).toEqual([])
    expect(between(50, 156, up('n', 100))).toEqual(['n'])
    expect(between(50, 156, down('n', 50))).toEqual([])
    expect(between(49, 156, down('n', 50))).toEqual(['n'])
  })

  it('takes in an option that leaves the level alone', () => {
    const s = [set('set', 100), choice('c', 'x', 'y'), up('a', 100), up('n', 55)]
    const wires = [...chain('start', 'set', 'c'), wire('c', 'a', 'x'), wire('a', 'n'), wire('c', 'n', 'y')]
    expect(warnedIn(s, wires)).toEqual([])
    expect(warnedIn([...s.slice(0, 3), up('n', 56)], wires)).toEqual(['n'])
    expect(warnedIn([...s.slice(0, 3), down('n', 101)], wires)).toEqual(['n'])
  })

  it('keeps the options apart until they come back together', () => {
    const nodes = [choice('c', 'x', 'y'), set('low', 0), set('high', 255), up('rise', 255), down('fall', 255)]
    const wires = [wire('start', 'c'), wire('c', 'low', 'x'), wire('c', 'high', 'y'), wire('low', 'rise'), wire('high', 'fall')]
    expect(warnedIn(nodes, wires)).toEqual([])
  })
})

describe('a level moved on every pass of a Repeat', () => {
  const passes = (repeat: ScriptNode, from: number, more: ScriptNode[] = [], extra: Wire[] = []) =>
    warnedIn([set('set', from), repeat, up('n', 10), ...more], [...chain('start', 'set', 'rep'), wire('rep', 'n', BODY), ...extra])

  it('goes as far as a count of passes takes it', () => {
    expect(passes(times('rep', 5), 205)).toEqual([])
    expect(passes(times('rep', 5), 206)).toEqual(['n'])
  })

  it('goes as far as the most a random count can be, and as little as the least', () => {
    const count = [random('r', 2, 5)]
    const wires = [dataWire('r', 'rep', 'count')]
    expect(passes(times('rep', 1), 205, count, wires)).toEqual([])
    expect(passes(times('rep', 1), 206, count, wires)).toEqual(['n'])
    const done = (amount: number) => passes(times('rep', 1), 100, [...count, down('done', amount)], [...wires, wire('rep', 'done', DONE)])
    expect(done(120)).toEqual([])
    expect(done(121)).toEqual(['done'])
  })

  it('goes as far as the passes that begin before the time is up take it', () => {
    // A pass takes 1 second: 5 begin in 5 seconds, and 6 in 5.5.
    expect(passes(forSeconds('rep', 5), 205)).toEqual([])
    expect(passes(forSeconds('rep', 5), 206)).toEqual(['n'])
    expect(passes(forSeconds('rep', 5.5), 205)).toEqual(['n'])
    // There is always one pass.
    expect(passes(forSeconds('rep', 0), 245)).toEqual([])
    expect(passes(forSeconds('rep', 0), 246)).toEqual(['n'])
  })

  it('goes as far as the shortest passes take it, and as little as the longest', () => {
    // Passes of 1.5 to 2 seconds in 6 seconds: 3 or 4 of them.
    const beat = [wait('w'), random('r', 0.5, 1, true)]
    const wires = [wire('n', 'w'), dataWire('r', 'w', 'duration')]
    expect(passes(forSeconds('rep', 6), 215, beat, wires)).toEqual([])
    expect(passes(forSeconds('rep', 6), 216, beat, wires)).toEqual(['n'])
    const done = (amount: number) => passes(forSeconds('rep', 6), 100, [...beat, down('done', amount)], [...wires, wire('rep', 'done', DONE)])
    expect(done(130)).toEqual([])
    expect(done(131)).toEqual(['done'])
  })

  it('does not creep when every pass puts it back', () => {
    expect(passes(times('rep', 255), 100, [down('back', 10)], [wire('n', 'back')])).toEqual([])
    expect(passes(forSeconds('rep', 3600), 100, [set('back', 0)], [wire('n', 'back')])).toEqual([])
  })

  it('is unknown in the first pass when only the Body sets it, after the Change', () => {
    const nodes = [times('rep', 3), up('n', 200), set('set', 200), up('done', 100)]
    const wires = [wire('start', 'rep'), wire('rep', 'n', BODY), wire('n', 'set'), wire('rep', 'done', DONE)]
    expect(warnedIn(nodes, wires)).toEqual(['done'])
  })

  it('takes in Repeats within Repeats', () => {
    const nested = (from: number) =>
      warnedIn(
        [set('set', from), times('outer', 4), times('inner', 5), up('n', 10)],
        [...chain('start', 'set', 'outer'), wire('outer', 'inner', BODY), wire('inner', 'n', BODY)],
      )
    expect(nested(55)).toEqual([])
    expect(nested(56)).toEqual(['n'])
  })
})
