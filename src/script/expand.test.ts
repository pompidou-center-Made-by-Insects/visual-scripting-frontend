import { describe, expect, it } from 'vitest'
import { dataWire, node, script, wire } from '../analyser/testing'
import { BODY, DONE } from './catalog'
import { isEffect, nodesStoodFor } from './effects'
import { arrangeLeftToRight, expandEffect } from './expand'
import { recordEdit, startHistory, undoEdit } from './history'
import type { NodeFields, OrdinaryNode, Script, ScriptNode, Target } from './types'

const cocoon = (cocoonId: string): Target => ({ kind: 'cocoon', cocoonId })

const at = (x: number, y: number, made: ScriptNode): ScriptNode => ({ ...made, position: { x, y } })
const pulse = (id: string, fields: Partial<NodeFields['pulse']> = {}) =>
  node(id, 'pulse', { places: [cocoon('c1'), cocoon('c4')], property: 'brightness', low: 5, high: 200, seconds: 3, pulses: 4, ...fields })
const wait = (id: string) => node(id, 'wait', { duration: 1 })

/** Start leads to a Wait, a Pulse and another Wait, in that order, and the Pulse on to two more. A Random Number feeds it. */
const wired = script({
  nodes: [
    at(10, 20, node('n1', 'start', {})),
    at(300, 20, wait('n2')),
    at(300, 200, pulse('n7')),
    at(320, 210, wait('n3')),
    at(700, 200, wait('n4')),
    at(700, 400, wait('n5')),
    at(10, 400, node('n6', 'randomNumber', { min: 1, max: 9 })),
  ],
  wires: [
    wire('n1', 'n2'),
    wire('n1', 'n7'),
    wire('n7', 'n5'),
    dataWire('n6', 'n7', 'high'),
    wire('n1', 'n3'),
    wire('n7', 'n4'),
    dataWire('n6', 'n7', 'pulses'),
    dataWire('n6', 'n4', 'duration'),
  ],
})

const newNodes = (before: Script, after: Script) => after.nodes.filter((n) => !before.nodes.some((old) => old.id === n.id))

describe('expanding an Effect', () => {
  it('puts the Nodes it stands for in its place, under new ids, holding the values it had', () => {
    const after = expandEffect(wired, 'n7')

    const set = { duration: 1.5, easing: 'easeInOut' }
    expect(newNodes(wired, after).map(({ id, type, fields }) => ({ id, type, fields }))).toEqual([
      { id: 'n8', type: 'repeat', fields: expect.objectContaining({ runsFor: 'times', count: 4 }) },
      { id: 'n9', type: 'setBrightness', fields: { ...set, target: cocoon('c1'), value: 200 } },
      { id: 'n10', type: 'setBrightness', fields: { ...set, target: cocoon('c1'), value: 5 } },
      { id: 'n11', type: 'setBrightness', fields: { ...set, target: cocoon('c4'), value: 200 } },
      { id: 'n12', type: 'setBrightness', fields: { ...set, target: cocoon('c4'), value: 5 } },
    ])
    expect(after.nodes.some((n) => n.id === 'n7')).toBe(false)
  })

  it('keeps the wires in and out, Random Numbers included, where they were in the order', () => {
    expect(expandEffect(wired, 'n7').wires).toEqual([
      wire('n1', 'n2'),
      wire('n1', 'n8'),
      wire('n8', 'n5', DONE),
      dataWire('n6', 'n9', 'value'),
      dataWire('n6', 'n11', 'value'),
      wire('n1', 'n3'),
      wire('n8', 'n4', DONE),
      dataWire('n6', 'n8', 'count'),
      dataWire('n6', 'n4', 'duration'),
      wire('n8', 'n9', BODY),
      wire('n9', 'n10'),
      wire('n8', 'n11', BODY),
      wire('n11', 'n12'),
    ])
  })

  it('leaves every other Node as it was, copies of the Effect included', () => {
    const copy = at(300, 700, pulse('n20'))
    const before = { ...wired, nodes: [...wired.nodes, copy] }
    const after = expandEffect(before, 'n7')

    expect(after.nodes.filter((n) => before.nodes.includes(n))).toEqual(before.nodes.filter((n) => n.id !== 'n7'))
    expect(after.nodes).toContain(copy)
    expect(after.mobile).toBe(before.mobile)
  })

  it('makes as many Nodes as the Effect says it stands for', () => {
    for (const places of [[cocoon('c1')], [cocoon('c1'), { kind: 'branch', branchId: 'b1' }, cocoon('c5')]] as Target[][]) {
      const before = script({ nodes: [pulse('n1', { places })] })
      const effect = before.nodes.find(isEffect)!

      expect(expandEffect(before, 'n1').nodes).toHaveLength(nodesStoodFor(before, effect)!)
    }
  })

  it('lays its Nodes out left to right from where it was', () => {
    const [repeat, rise1, fall1, rise4, fall4] = newNodes(wired, expandEffect(wired, 'n7')).map((n) => n.position)

    expect(repeat).toEqual({ x: 300, y: 200 })
    expect(rise1!.x).toBeGreaterThan(repeat!.x)
    expect(fall1!.x).toBeGreaterThan(rise1!.x)
    expect([rise4!.x, fall4!.x]).toEqual([rise1!.x, fall1!.x])
    expect([rise1!.y, fall1!.y]).toEqual([200, 200])
    expect(rise4!.y).toBeGreaterThan(rise1!.y)
    expect(fall4!.y).toBe(rise4!.y)
  })

  it('is undone in one step', () => {
    const history = recordEdit(startHistory(wired), expandEffect(wired, 'n7'), 0)

    expect(undoEdit(history).script).toBe(wired)
  })

  it('changes nothing for an Effect that cannot be expanded, another Node, or one that is not there', () => {
    const empty = script({ nodes: [pulse('n1', { places: [] }), wait('n2')] })

    for (const id of ['n1', 'n2', 'n3']) expect(expandEffect(empty, id)).toBe(empty)
  })
})

describe('laying out an arrangement', () => {
  const set = (id: string) => node(id, 'setBrightness', { target: null, value: 0, duration: 0, easing: 'linear' }) as OrdinaryNode
  const choice = (id: string) => node(id, 'randomChoice', { options: [{ id: 'o1', weight: 1 }, { id: 'o2', weight: 1 }] }) as OrdinaryNode
  const places = (nodes: OrdinaryNode[], wires: Script['wires']) =>
    new Map(arrangeLeftToRight(nodes, wires, { x: 100, y: 50 }).map((n) => [n.id, n.position]))

  it('puts a Node to the right of every Node that leads to it, and Nodes that begin together in one column', () => {
    const all = node('all', 'waitForAll', {}) as OrdinaryNode
    const placed = places([set('a'), set('b'), set('c'), all], [wire('a', 'c'), wire('a', 'all'), wire('c', 'all'), wire('b', 'all')])

    expect(placed.get('a')).toEqual({ x: 100, y: 50 })
    expect(placed.get('b')!.x).toBe(100)
    expect(placed.get('b')!.y).toBeGreaterThan(50)
    expect(placed.get('c')!.x).toBeGreaterThan(100)
    expect(placed.get('all')!.x).toBeGreaterThan(placed.get('c')!.x)
  })

  it('puts a Node beneath a wire that passes over its column', () => {
    const placed = places([choice('a'), set('b'), choice('c')], [wire('a', 'b', 'o1'), wire('b', 'c'), wire('a', 'c', 'o2')])

    expect(placed.get('c')!.y).toBe(50)
    expect(placed.get('b')!.y).toBeGreaterThan(50)
  })

  it('puts a Random Number one column before the first Node it feeds, beneath what is there', () => {
    const random = (id: string) => node(id, 'randomNumber', { min: 0, max: 1 }) as OrdinaryNode
    const chain = [wire('a', 'b'), wire('b', 'c')]
    const later = places([random('r'), set('a'), set('b'), set('c')], [...chain, dataWire('r', 'c', 'value')])
    const first = places([random('r'), set('a'), set('b'), set('c')], [...chain, dataWire('r', 'a', 'value')])

    expect(later.get('r')!.x).toBe(later.get('b')!.x)
    expect(later.get('r')!.y).toBeGreaterThan(later.get('b')!.y)
    expect(first.get('r')).toEqual({ x: 100, y: 50 })
    expect(first.get('a')!.x).toBeGreaterThan(100)
  })
})
