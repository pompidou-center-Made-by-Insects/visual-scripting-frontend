import { describe, expect, it } from 'vitest'
import { dataWire, node, script, wire } from '../analyser/testing'
import { copyNodes, pasteNodes, pasteNodesAt } from './clipboard'
import { removeNode, setField } from './operations'
import type { Position, ScriptNode } from './types'

const at = (position: Position, placed: ScriptNode): ScriptNode => ({ ...placed, position })

const start = node('n1', 'start', {})
const light = at(
  { x: 100, y: 50 },
  node('n2', 'setBrightness', {
    target: { kind: 'branch', branchId: 'b2' },
    value: 40,
    duration: 1.5,
    easing: 'easeOut',
  }),
)
const hold = at({ x: 300, y: 50 }, node('n3', 'wait', { duration: 2 }))
const random = at({ x: 100, y: 200 }, node('n4', 'randomNumber', { min: 0.5, max: 2.5, varyPerUse: true }))
const last = at({ x: 500, y: 50 }, node('n5', 'wait', { duration: 3 }))

const s = script({
  nodes: [start, light, hold, random, last],
  wires: [wire('n1', 'n2'), wire('n2', 'n3'), dataWire('n4', 'n3', 'duration'), wire('n3', 'n5')],
})

describe('copy and paste', () => {
  it('gives a copied Effect a list of places of its own', () => {
    const glow = node('n1', 'pulse', { places: [{ kind: 'mobile' }], property: 'brightness', low: 0, high: 9, seconds: 1, pulses: 1 })
    const one = script({ nodes: [glow] })
    const both = pasteNodes(one, copyNodes(one, ['n1']), { x: 0, y: 0 })

    expect(both.nodes).toEqual([glow, { ...glow, id: 'n2' }])
    expect(setField(both, 'n2', 'places', []).nodes[0]).toEqual(glow)
  })

  it('copies the Nodes asked for but Start, and only the wires between them', () => {
    expect(copyNodes(s, ['n1', 'n2', 'n3'])).toEqual({ nodes: [light, hold], wires: [wire('n2', 'n3')] })
  })

  it('duplicates the copied Nodes with their fields and the wires between them, under fresh ids and offset', () => {
    const pasted = pasteNodes(s, copyNodes(s, ['n2', 'n3', 'n4']), { x: 30, y: 40 })

    // The wires from Start (n1) and to n5 are not among the new ones: neither was copied.
    expect(pasted).toEqual({
      mobile: s.mobile,
      nodes: [
        ...s.nodes,
        { ...light, id: 'n6', position: { x: 130, y: 90 } },
        { ...hold, id: 'n7', position: { x: 330, y: 90 } },
        { ...random, id: 'n8', position: { x: 130, y: 240 } },
      ],
      wires: [...s.wires, wire('n6', 'n7'), dataWire('n8', 'n7', 'duration')],
    })
  })

  it('never duplicates Start', () => {
    const pasted = pasteNodes(s, copyNodes(s, ['n1', 'n2']), { x: 30, y: 30 })

    expect(pasted.nodes.map((n) => n.type).filter((type) => type === 'start')).toHaveLength(1)
    expect(pasted.nodes).toHaveLength(6)
    expect(pasted.wires).toEqual(s.wires)
  })

  it('does not paste a Start that a fragment holds', () => {
    expect(pasteNodes(s, { nodes: [start], wires: [] }, { x: 30, y: 30 })).toBe(s)
  })

  it('changes nothing when only Start, or nothing, was copied', () => {
    expect(pasteNodes(s, copyNodes(s, ['n1']), { x: 30, y: 30 })).toBe(s)
    expect(pasteNodes(s, copyNodes(s, []), { x: 30, y: 30 })).toBe(s)
  })

  it('gives fresh ids each time the same fragment is pasted', () => {
    const fragment = copyNodes(s, ['n2', 'n3'])
    const twice = pasteNodes(pasteNodes(s, fragment, { x: 30, y: 30 }), fragment, { x: 60, y: 60 })

    expect(twice.nodes.slice(5).map((n) => [n.id, n.position.x])).toEqual([
      ['n6', 130],
      ['n7', 330],
      ['n8', 160],
      ['n9', 360],
    ])
    expect(twice.wires.slice(4)).toEqual([wire('n6', 'n7'), wire('n8', 'n9')])
  })

  it('pastes the Nodes as they were when copied, whatever became of them since', () => {
    const fragment = copyNodes(s, ['n3'])
    const since = removeNode(setField(s, 'n3', 'duration', 9), 'n3')
    const pasted = pasteNodes(since, fragment, { x: 0, y: 0 })

    expect(pasted.nodes.at(-1)?.fields).toEqual({ duration: 2 })
  })

  it('pastes at a point with the top left corner of the group there, keeping its layout', () => {
    // The corner is n2's left and top; n4 is 150 below it and n3 is 200 to its right.
    const pasted = pasteNodesAt(s, copyNodes(s, ['n2', 'n3', 'n4']), { x: 1000, y: 700 })

    expect(pasted.nodes.slice(5).map((n) => [n.type, n.position])).toEqual([
      ['setBrightness', { x: 1000, y: 700 }],
      ['wait', { x: 1200, y: 700 }],
      ['randomNumber', { x: 1000, y: 850 }],
    ])
    expect(pasted.wires.slice(4)).toEqual([wire('n6', 'n7'), dataWire('n8', 'n7', 'duration')])
  })

  it('takes the corner from the whole group when no one Node is at it', () => {
    const lowLeft = at({ x: 10, y: 90 }, node('a', 'wait', { duration: 1 }))
    const highRight = at({ x: 60, y: 20 }, node('b', 'wait', { duration: 1 }))
    const pasted = pasteNodesAt(s, { nodes: [lowLeft, highRight], wires: [] }, { x: 0, y: 0 })

    expect(pasted.nodes.slice(5).map((n) => n.position)).toEqual([
      { x: 0, y: 70 },
      { x: 50, y: 0 },
    ])
  })

  it('changes nothing when nothing copied is pasted at a point', () => {
    expect(pasteNodesAt(s, copyNodes(s, []), { x: 5, y: 5 })).toBe(s)
  })
})
