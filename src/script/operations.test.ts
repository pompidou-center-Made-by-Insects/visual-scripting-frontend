import { describe, expect, it } from 'vitest'
import { dataWire, node, script, wire } from '../analyser/testing'
import { addNode, addWiredNode, canConnect, connect, disconnect, moveNode, moveWire, newChoiceOption, newScript, nodeTypesFitting, removeNode, setField } from './operations'
import type { NodeFields, Script, Wire } from './types'

const instantSet: NodeFields['setBrightness'] = {
  target: { kind: 'mobile' },
  value: 100,
  duration: 0,
  easing: 'linear',
}

/** Asserts a wire is refused, and that trying to add it leaves the Script as it was. */
function expectRefused(s: Script, refused: Wire) {
  expect(canConnect(s, refused)).toBe(false)
  expect(connect(s, refused)).toBe(s)
}

/** Asserts a wire may be added, and that adding it puts it after the wires already there. */
function expectAdded(s: Script, added: Wire) {
  expect(canConnect(s, added)).toBe(true)
  expect(connect(s, added).wires).toEqual([...s.wires, added])
}

describe('wiring control flow', () => {
  const start = node('start', 'start', {})
  const a = node('a', 'wait', { duration: 1 })
  const b = node('b', 'wait', { duration: 1 })
  const c = node('c', 'wait', { duration: 1 })
  const d = node('d', 'wait', { duration: 1 })

  it('allows a forward wire', () => {
    expectAdded(script({ nodes: [start, a] }), wire('start', 'a'))
  })

  it('allows a second way forward to the same Node', () => {
    expectAdded(script({ nodes: [a, b, c], wires: [wire('a', 'b'), wire('b', 'c')] }), wire('a', 'c'))
  })

  it('refuses a wire straight back to the Node that leads here', () => {
    expectRefused(script({ nodes: [a, b], wires: [wire('a', 'b')] }), wire('b', 'a'))
  })

  it('refuses a wire that closes a cycle through several Nodes', () => {
    const chain = script({ nodes: [a, b, c, d], wires: [wire('a', 'b'), wire('b', 'c'), wire('c', 'd')] })

    expectRefused(chain, wire('d', 'a'))
    expectRefused(chain, wire('d', 'b'))
  })

  it('refuses a wire from the Body of a Repeat back to the Repeat', () => {
    const repeating = script({ nodes: [node('again', 'repeat', { count: 2 }), a], wires: [wire('again', 'a', 'body')] })

    expectRefused(repeating, wire('a', 'again'))
  })

  it('refuses a wire from a Node to itself', () => {
    expectRefused(script({ nodes: [a] }), wire('a', 'a'))
  })

  it('refuses a wire that is already there', () => {
    expectRefused(script({ nodes: [a, b], wires: [wire('a', 'b')] }), wire('a', 'b'))
  })

  it('allows both outputs of a Repeat to lead to the same Node', () => {
    const repeating = script({ nodes: [node('again', 'repeat', { count: 2 }), a], wires: [wire('again', 'a', 'body')] })

    expectAdded(repeating, wire('again', 'a', 'done'))
  })

  it('refuses a wire leaving a Node by an output it does not have', () => {
    const choice = node('choice', 'randomChoice', { options: [{ id: 'o1', weight: 1 }] })
    const s = script({ nodes: [a, b, node('again', 'repeat', { count: 2 }), choice] })

    expectRefused(s, wire('a', 'b', 'done'))
    expectRefused(s, wire('again', 'b', 'next'))
    expectRefused(s, wire('choice', 'b', 'o2'))
    expectAdded(s, wire('choice', 'b', 'o1'))
  })

  it('refuses a wire into Start, which has no input', () => {
    expectRefused(script({ nodes: [start, a] }), wire('a', 'start'))
  })

  it('refuses a wire to or from a Node that is not in the Script', () => {
    const s = script({ nodes: [a] })

    expectRefused(s, wire('a', 'missing'))
    expectRefused(s, wire('missing', 'a'))
  })
})

describe('choosing whether a Repeat runs a number of times or for some seconds', () => {
  const random = node('random', 'randomNumber', { min: 1, max: 3 })
  const again = node('again', 'repeat', { count: 4, seconds: 5 })
  const a = node('a', 'wait', { duration: 1 })
  const s = script({
    nodes: [random, again, a],
    wires: [wire('again', 'a', 'body'), dataWire('random', 'again', 'count'), dataWire('random', 'a', 'duration')],
  })
  const forSeconds = setField(s, 'again', 'runsFor', 'seconds')

  it('removes the data wire into the field no longer in use, in the same edit, and no other wire', () => {
    expect(forSeconds.wires).toEqual([wire('again', 'a', 'body'), dataWire('random', 'a', 'duration')])

    const wired = connect(forSeconds, dataWire('random', 'again', 'seconds'))
    expect(wired.wires).toHaveLength(3)
    expect(setField(wired, 'again', 'runsFor', 'times').wires).toEqual(forSeconds.wires)
  })

  it('keeps what was typed in both fields', () => {
    expect(forSeconds.nodes[1]!.fields).toEqual({ runsFor: 'seconds', count: 4, seconds: 5 })
  })

  it('keeps the wire when the same is chosen again', () => {
    expect(setField(s, 'again', 'runsFor', 'times').wires).toEqual(s.wires)
  })

  it('lets a Random Number be wired only into the field in use', () => {
    expect(canConnect(s, dataWire('random', 'again', 'seconds'))).toBe(false)
    expect(canConnect(forSeconds, dataWire('random', 'again', 'seconds'))).toBe(true)
    expect(canConnect(forSeconds, dataWire('random', 'again', 'count'))).toBe(false)
  })
})

describe('wiring a Value Node', () => {
  const nodes = [
    node('start', 'start', {}),
    node('random', 'randomNumber', { min: 0.5, max: 2.5 }),
    node('other', 'randomNumber', { min: 1, max: 3 }),
    node('light', 'setBrightness', instantSet),
    node('motor', 'setMotorSpeed', instantSet),
    node('hold', 'wait', { duration: 1 }),
    node('again', 'repeat', { count: 2 }),
    node('choice', 'randomChoice', { options: [{ id: 'o1', weight: 1 }] }),
  ]
  const s = script({ nodes })

  it.each([
    ['a Brightness', 'light', 'value'],
    ['a Motor Speed', 'motor', 'value'],
    ["a Set's duration", 'light', 'duration'],
    ["a Wait's duration", 'hold', 'duration'],
    ['a Repeat count', 'again', 'count'],
  ])('connects to %s', (_field, to, field) => {
    expectAdded(s, dataWire('random', to, field))
  })

  it.each([
    ['a Target', 'light', 'target'],
    ['an Easing', 'light', 'easing'],
    ['a "Vary per use"', 'other', 'varyPerUse'],
    ["a Random Choice's weights", 'choice', 'options'],
    ['a bound of another Value Node', 'other', 'min'],
    ['a field the Node does not have', 'hold', 'value'],
  ])('does not connect to %s', (_field, to, field) => {
    expectRefused(s, dataWire('random', to, field))
  })

  it('does not join a data wire to a control-flow input, nor a control-flow wire to a field', () => {
    expectRefused(s, dataWire('random', 'hold', 'in'))
    expectRefused(s, wire('random', 'hold'))
    expectRefused(s, { from: { nodeId: 'start', output: 'next' }, to: { nodeId: 'hold', input: 'duration' } })
    expectRefused(s, wire('start', 'random'))
  })

  it('refuses a data wire that is already there', () => {
    const wired = script({ nodes, wires: [dataWire('random', 'hold', 'duration')] })

    expectRefused(wired, dataWire('random', 'hold', 'duration'))
  })

  it('feeds several fields at once', () => {
    const wired = script({ nodes, wires: [dataWire('random', 'light', 'value')] })

    expectAdded(wired, dataWire('random', 'light', 'duration'))
    expectAdded(wired, dataWire('random', 'motor', 'value'))
  })

  it('takes the place of the Value Node already wired into the field, and of nothing else', () => {
    const wired = script({
      nodes,
      wires: [
        wire('start', 'light'),
        dataWire('random', 'light', 'value'),
        dataWire('random', 'light', 'duration'),
        dataWire('random', 'motor', 'value'),
      ],
    })

    expect(connect(wired, dataWire('other', 'light', 'value')).wires).toEqual([
      wire('start', 'light'),
      dataWire('random', 'light', 'duration'),
      dataWire('random', 'motor', 'value'),
      dataWire('other', 'light', 'value'),
    ])
  })

  it('leaves control-flow wires into one Node side by side', () => {
    const wired = script({ nodes, wires: [wire('start', 'hold')] })

    expectAdded(wired, wire('light', 'hold'))
  })
})

describe('removing a wire', () => {
  const nodes = [node('start', 'start', {}), node('a', 'wait', { duration: 1 }), node('b', 'wait', { duration: 1 })]
  const s = script({ nodes, wires: [wire('start', 'a'), wire('start', 'b')] })

  it('removes that wire only', () => {
    expect(disconnect(s, wire('start', 'a')).wires).toEqual([wire('start', 'b')])
  })

  it('changes nothing when the wire is not there', () => {
    expect(disconnect(s, wire('a', 'b'))).toBe(s)
  })
})

describe('moving a wire', () => {
  const nodes = [
    node('a', 'wait', { duration: 1 }),
    node('b', 'wait', { duration: 1 }),
    node('c', 'wait', { duration: 1 }),
    node('d', 'wait', { duration: 1 }),
  ]

  it('takes it off its input and into another, and leaves the others alone', () => {
    const s = script({ nodes, wires: [wire('a', 'c'), wire('b', 'c')] })

    expect(moveWire(s, wire('a', 'c'), wire('a', 'd').to).wires).toEqual([wire('b', 'c'), wire('a', 'd')])
    expect(s.wires).toEqual([wire('a', 'c'), wire('b', 'c')])
  })

  it('keeps the output it leaves by', () => {
    const again = node('again', 'repeat', { count: 2 })
    const s = script({ nodes: [...nodes, again], wires: [wire('again', 'a', 'body'), wire('again', 'b', 'done')] })

    expect(moveWire(s, wire('again', 'a', 'body'), wire('again', 'c').to).wires).toEqual([
      wire('again', 'b', 'done'),
      wire('again', 'c', 'body'),
    ])
  })

  it('leaves the wire where it was when the other input refuses it', () => {
    const s = script({ nodes, wires: [wire('a', 'b'), wire('b', 'c'), wire('b', 'd')] })

    // Back to a Node that leads here, to its own Node, and beside a wire already there.
    expect(moveWire(s, wire('b', 'c'), wire('b', 'a').to)).toBe(s)
    expect(moveWire(s, wire('b', 'c'), wire('b', 'b').to)).toBe(s)
    expect(moveWire(s, wire('b', 'c'), wire('b', 'd').to)).toBe(s)
  })

  it('changes nothing when moved to where it is', () => {
    const s = script({ nodes, wires: [wire('a', 'b')] })

    expect(moveWire(s, wire('a', 'b'), wire('a', 'b').to)).toBe(s)
  })

  it('changes nothing when the wire is not there', () => {
    const s = script({ nodes, wires: [wire('a', 'b')] })

    expect(moveWire(s, wire('a', 'c'), wire('a', 'd').to)).toBe(s)
  })

  it('takes the place of the Value Node already wired into the field a data wire is moved to', () => {
    const s = script({
      nodes: [...nodes, node('one', 'randomNumber', { min: 1, max: 2 }), node('two', 'randomNumber', { min: 3, max: 4 })],
      wires: [dataWire('one', 'a', 'duration'), dataWire('two', 'b', 'duration')],
    })

    expect(moveWire(s, dataWire('one', 'a', 'duration'), dataWire('one', 'b', 'duration').to).wires).toEqual([
      dataWire('one', 'b', 'duration'),
    ])
  })
})

describe('adding, moving and removing Nodes', () => {
  it('starts a new Script with one Start and the Mobile as built', () => {
    const s = newScript()

    expect(s.nodes.map((n) => n.type)).toEqual(['start'])
    expect(s.wires).toEqual([])
    expect(s.mobile.branches.map((branch) => branch.cocoonIds.length)).toEqual([3, 2])
  })

  it('adds a Node with its default fields, under an id past the highest in use', () => {
    const s = script({ nodes: [node('n1', 'start', {}), node('n7', 'wait', { duration: 3 })] })

    expect(addNode(s, 'setBrightness', { x: 10, y: 20 }).nodes.slice(2)).toEqual([
      {
        id: 'n8',
        type: 'setBrightness',
        position: { x: 10, y: 20 },
        fields: { target: { kind: 'mobile' }, value: 255, duration: 0, easing: 'linear' },
      },
    ])
  })

  it('adds a Wave with every Cocoon of the Mobile Setup in order, at the end of a wire too', () => {
    const cocoons = ['b', 'a', 'c'].map((id) => ({ id, name: id }))
    const s = script({ nodes: [node('n1', 'start', {})], mobile: { cocoons, branches: [] } })
    const fields = {
      places: ['b', 'a', 'c'].map((cocoonId) => ({ kind: 'cocoon', cocoonId })),
      property: 'brightness',
      low: 0,
      high: 255,
      seconds: 1,
    }

    expect(addNode(s, 'wave', { x: 0, y: 0 }).nodes[1]?.fields).toEqual(fields)
    const loose = { from: { nodeId: 'n1', output: 'next' } }
    expect(addWiredNode(s, 'wave', { x: 0, y: 0 }, loose).nodes[1]?.fields).toEqual(fields)
  })

  it('does not add or remove Start', () => {
    const s = script({ nodes: [node('start', 'start', {})] })

    expect(addNode(s, 'start', { x: 0, y: 0 })).toBe(s)
    expect(removeNode(s, 'start')).toBe(s)
  })

  it('removes a Node with the wires into and out of it', () => {
    const [start, a, b] = [node('start', 'start', {}), node('a', 'wait', { duration: 1 }), node('b', 'wait', { duration: 1 })]
    const s = script({ nodes: [start, a, b], wires: [wire('start', 'a'), wire('a', 'b'), wire('start', 'b')] })

    expect(removeNode(s, 'a')).toEqual(script({ nodes: [start, b], wires: [wire('start', 'b')] }))
  })

  it('moves a Node, and changes nothing when it is already there', () => {
    const s = script({ nodes: [node('a', 'wait', { duration: 1 }), node('b', 'wait', { duration: 1 })] })
    const moved = moveNode(s, 'a', { x: 30, y: 40 })

    expect(moved.nodes.map((n) => n.position)).toEqual([
      { x: 30, y: 40 },
      { x: 0, y: 0 },
    ])
    expect(moveNode(moved, 'a', { x: 30, y: 40 })).toBe(moved)
  })
})

describe('editing a field', () => {
  it('sets that field and leaves the Script it was given as it was', () => {
    const s = script({ nodes: [node('light', 'setBrightness', instantSet), node('hold', 'wait', { duration: 1 })] })

    expect(setField(s, 'light', 'duration', 2.5)).toEqual(
      script({ nodes: [node('light', 'setBrightness', { ...instantSet, duration: 2.5 }), node('hold', 'wait', { duration: 1 })] }),
    )
    expect(s.nodes[0]?.fields).toEqual(instantSet)
  })

  it('changes nothing for a field the Node does not have', () => {
    const s = script({ nodes: [node('hold', 'wait', { duration: 1 })] })

    expect(setField(s, 'hold', 'easing', 'easeIn')).toBe(s)
  })

  it('keeps a wire into the field, whose typed value it overrides', () => {
    const s = script({
      nodes: [node('random', 'randomNumber', { min: 0.5, max: 2.5 }), node('hold', 'wait', { duration: 1 })],
      wires: [dataWire('random', 'hold', 'duration')],
    })

    expect(setField(s, 'hold', 'duration', 4).wires).toEqual(s.wires)
  })
})

describe('editing the options of a Random Choice', () => {
  const options = [
    { id: 'o1', weight: 1 },
    { id: 'o2', weight: 2 },
    { id: 'o3', weight: 3 },
  ]
  const s = script({
    nodes: [
      node('start', 'start', {}),
      node('choice', 'randomChoice', { options }),
      node('other', 'randomChoice', { options }),
      node('a', 'wait', { duration: 1 }),
      node('b', 'wait', { duration: 1 }),
    ],
    wires: [
      wire('start', 'choice'),
      wire('choice', 'a', 'o1'),
      wire('choice', 'a', 'o2'),
      wire('choice', 'b', 'o2'),
      wire('choice', 'b', 'o3'),
      wire('other', 'b', 'o2'),
    ],
  })

  it('removes the wires leaving a removed option, and no others', () => {
    const edited = setField(s, 'choice', 'options', [
      { id: 'o1', weight: 1 },
      { id: 'o3', weight: 3 },
    ])

    expect(edited.wires).toEqual([
      wire('start', 'choice'),
      wire('choice', 'a', 'o1'),
      wire('choice', 'b', 'o3'),
      wire('other', 'b', 'o2'),
    ])
  })

  it('keeps every wire when only a weight changes', () => {
    const edited = setField(s, 'choice', 'options', [
      { id: 'o1', weight: 9 },
      { id: 'o2', weight: null },
      { id: 'o3', weight: 3 },
    ])

    expect(edited.wires).toEqual(s.wires)
  })

  it('gives a new option an id no option has', () => {
    expect(
      newChoiceOption([
        { id: 'o1', weight: 1 },
        { id: 'o3', weight: 3 },
      ]),
    ).toEqual({ id: 'o4', weight: 1 })
  })
})

describe('adding a Node at the loose end of a wire', () => {
  const start = node('n1', 'start', {})
  const hold = node('n2', 'wait', { duration: 1 })
  const random = node('n3', 'randomNumber', { min: 0, max: 5 })
  const s = script({ nodes: [start, hold, random], wires: [wire('n1', 'n2')] })
  const place = { x: 40, y: 60 }

  it('adds the Node where asked, with its defaults, and wires it on', () => {
    const added = addWiredNode(s, 'wait', place, { from: { nodeId: 'n2', output: 'next' } })

    expect(added.nodes).toEqual([...s.nodes, { id: 'n4', type: 'wait', position: place, fields: { duration: 1 } }])
    expect(added.wires).toEqual([...s.wires, wire('n2', 'n4')])
  })

  it('wires a Value Node into the first field that takes a number', () => {
    const loose = { from: { nodeId: 'n3', output: 'value' } }

    expect(addWiredNode(s, 'setBrightness', place, loose).wires.at(-1)).toEqual(dataWire('n3', 'n4', 'value'))
    expect(addWiredNode(s, 'changeBrightness', place, loose).wires.at(-1)).toEqual(dataWire('n3', 'n4', 'amount'))
    expect(addWiredNode(s, 'wait', place, loose).wires.at(-1)).toEqual(dataWire('n3', 'n4', 'duration'))
    expect(addWiredNode(s, 'repeat', place, loose).wires.at(-1)).toEqual(dataWire('n3', 'n4', 'count'))
  })

  it('wires backwards from an input, out of the first output of the new Node', () => {
    const loose = { to: { nodeId: 'n2', input: 'in' } }

    expect(addWiredNode(s, 'repeat', place, loose).wires.at(-1)).toEqual(wire('n4', 'n2', 'body'))
    expect(addWiredNode(s, 'randomChoice', place, loose).wires.at(-1)).toEqual(wire('n4', 'n2', 'o1'))
  })

  it('wires a new Value Node into a field', () => {
    const added = addWiredNode(s, 'randomNumber', place, { to: { nodeId: 'n2', input: 'duration' } })

    expect(added.wires.at(-1)).toEqual(dataWire('n4', 'n2', 'duration'))
  })

  it('changes nothing for a Node that does not fit, or for Start', () => {
    expect(addWiredNode(s, 'randomNumber', place, { from: { nodeId: 'n1', output: 'next' } })).toBe(s)
    expect(addWiredNode(s, 'waitForAll', place, { from: { nodeId: 'n3', output: 'value' } })).toBe(s)
    expect(addWiredNode(s, 'start', place, { to: { nodeId: 'n2', input: 'in' } })).toBe(s)
  })

  it('names the Node types that fit, in catalog order', () => {
    const path = ['wait', 'randomChoice', 'repeat', 'waitForAll', 'setMotorSpeed', 'changeMotorSpeed', 'setBrightness', 'changeBrightness', 'drain', 'flicker', 'pulse', 'wave']

    expect(nodeTypesFitting(s, { from: { nodeId: 'n1', output: 'next' } })).toEqual(path)
    expect(nodeTypesFitting(s, { to: { nodeId: 'n2', input: 'in' } })).toEqual(path)
    expect(nodeTypesFitting(s, { from: { nodeId: 'n3', output: 'value' } })).toEqual([
      'wait',
      'repeat',
      'setMotorSpeed',
      'changeMotorSpeed',
      'setBrightness',
      'changeBrightness',
      'drain',
      'flicker',
      'pulse',
      'wave',
    ])
    expect(nodeTypesFitting(s, { to: { nodeId: 'n2', input: 'duration' } })).toEqual(['randomNumber'])
  })
})

describe('an Effect', () => {
  const s = script({
    nodes: [
      node('start', 'start', {}),
      node('random', 'randomNumber', { min: 1, max: 2 }),
      node('glow', 'pulse', { places: [{ kind: 'mobile' }], property: 'brightness', low: 0, high: 255, seconds: 2, pulses: 3 }),
      node('spark', 'flicker', { places: [{ kind: 'mobile' }], lowest: 0, highest: 255, seconds: 5, beat: 0.1 }),
      node('hold', 'wait', { duration: 1 }),
    ],
  })

  it('is wired into a Path like any other Node', () => {
    expectAdded(s, wire('start', 'glow'))
    expectAdded(s, wire('glow', 'hold'))
  })

  it('takes a Random Number in the number fields it uses as they are, and not in one it calculates with', () => {
    for (const field of ['low', 'high', 'pulses']) expectAdded(s, dataWire('random', 'glow', field))
    for (const field of ['seconds', 'places', 'property']) expectRefused(s, dataWire('random', 'glow', field))
    expectAdded(s, dataWire('random', 'spark', 'beat'))
    for (const field of ['places', 'lowest', 'highest', 'seconds']) expectRefused(s, dataWire('random', 'spark', field))
  })
})
