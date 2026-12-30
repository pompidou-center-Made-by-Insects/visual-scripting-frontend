import { describe, expect, it } from 'vitest'
import { dataWire, node, script, wire } from '../analyser/testing'
import { copyNodes, pasteNodes } from './clipboard'
import { removeNode, setField } from './operations'
import type { Position, ScriptNode } from './types'

const at = (position: Position, placed: ScriptNode): ScriptNode => ({ ...placed, position })

const start = node('n1', 'start', {})
const light = at(
  { x: 100, y: 50 },
  node('n2', 'setBrightness', {
    target: { kind: 'branch', branchId: 'b2' },
    value: 40,
    perCocoon: true,
    duration: 1.5,
    easing: 'easeOut',
  }),
)
const hold = at({ x: 300, y: 50 }, node('n3', 'wait', { duration: 2 }))
const random = at({ x: 100, y: 200 }, node('n4', 'randomNumber', { min: 0.5, max: 2.5 }))
const last = at({ x: 500, y: 50 }, node('n5', 'wait', { duration: 3 }))

const s = script({
  nodes: [start, light, hold, random, last],
  wires: [wire('n1', 'n2'), wire('n2', 'n3'), dataWire('n4', 'n3', 'duration'), wire('n3', 'n5')],
})

describe('copy and paste', () => {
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
})
