import { describe, expect, it } from 'vitest'
import { dataWire, node, script, wire } from '../analyser/testing'
import { addNode, canConnect, connect, disconnect, moveNode, moveWire, newChoiceOption, newScript, removeNode, setField } from './operations'
import type { NodeFields, Script, Wire } from './types'

const instantSet: NodeFields['setBrightness'] = {
  target: { kind: 'mobile' },
  value: 100,
  perCocoon: false,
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
    ['a "Vary per Cocoon"', 'light', 'perCocoon'],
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
        fields: { target: { kind: 'mobile' }, value: 255, perCocoon: false, duration: 0, easing: 'linear' },
      },
    ])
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
