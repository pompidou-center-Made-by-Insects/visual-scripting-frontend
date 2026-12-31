import { describe, expect, it } from 'vitest'
import { node, script } from '../analyser/testing'
import {
  addSection,
  contentsOf,
  joining,
  moveItems,
  putInSection,
  recolorSection,
  renameSection,
  resizeSection,
} from './sections'
import type { Script, ScriptNode, Section } from './types'

/** Every Node in these tests is 100 by 100. */
const sizeOf = () => ({ width: 100, height: 100 })

const at = (id: string, x: number, y: number): ScriptNode => ({ ...node(id, 'wait', { duration: 1 }), position: { x, y } })

const section = (id: string, x: number, y: number, width: number, height: number, more: Partial<Section> = {}): Section => ({
  id,
  name: id,
  color: 'blue',
  position: { x, y },
  size: { width, height },
  ...more,
})

const canvas = (nodes: ScriptNode[], sections: Section[]): Script => ({ ...script({ nodes }), sections })

const placeOf = (s: Script, id: string) => [...s.nodes, ...(s.sections ?? [])].find((item) => item.id === id)!.position

describe('what belongs to a Section', () => {
  it('is every Node fully inside it, and not one across its border', () => {
    const s = canvas([at('n1', 50, 50), at('n2', 350, 50), at('n3', 900, 50)], [section('s1', 0, 0, 400, 400)])

    expect(contentsOf(s, 's1', sizeOf)).toEqual(['n1'])
  })

  it('includes a Section fully inside it, with its Nodes', () => {
    const s = canvas([at('n1', 50, 50), at('n2', 450, 50)], [section('s1', 0, 0, 600, 400), section('s2', 20, 20, 300, 300)])

    expect(contentsOf(s, 's1', sizeOf).sort()).toEqual(['n1', 'n2', 's2'])
    expect(contentsOf(s, 's2', sizeOf)).toEqual(['n1'])
  })

  it('leaves a Node where two Sections overlap to the smaller one', () => {
    const s = canvas([at('n1', 310, 50)], [section('s1', 0, 0, 500, 400), section('s2', 300, 0, 300, 300)])

    expect(contentsOf(s, 's1', sizeOf)).toEqual([])
    expect(contentsOf(s, 's2', sizeOf)).toEqual(['n1'])
  })
})

describe('moving Nodes and Sections', () => {
  const s = canvas(
    [at('n1', 50, 50), at('n2', 450, 50), at('n3', 900, 50)],
    [section('s1', 0, 0, 600, 400), section('s2', 20, 20, 300, 300)],
  )

  it('takes along everything inside, once', () => {
    const moved = moveItems(s, ['s1', 'n1', 's2'], { x: 10, y: 20 }, sizeOf)

    expect(['s1', 's2', 'n1', 'n2', 'n3'].map((id) => placeOf(moved, id))).toEqual([
      { x: 10, y: 20 },
      { x: 30, y: 40 },
      { x: 60, y: 70 },
      { x: 460, y: 70 },
      { x: 900, y: 50 },
    ])
  })

  it('takes along what a folded Section hides', () => {
    const folded = canvas([at('n1', 50, 50)], [section('s1', 0, 0, 600, 400, { folded: { hides: ['n1'], slid: {} } })])

    expect(placeOf(moveItems(folded, ['s1'], { x: 5, y: 5 }, sizeOf), 'n1')).toEqual({ x: 55, y: 55 })
  })

  it('returns the Script unchanged when nothing moves', () => {
    expect(moveItems(s, ['s1'], { x: 0, y: 0 }, sizeOf)).toBe(s)
    expect(moveItems(s, [], { x: 9, y: 0 }, sizeOf)).toBe(s)
  })

  it('tells what joins a Section, and which', () => {
    const over = moveItems(s, ['s1'], { x: 500, y: 0 }, sizeOf)

    expect(joining(s, over, sizeOf)).toEqual({ items: ['n3'], into: ['s1'] })
    expect(joining(s, moveItems(s, ['n3'], { x: -500, y: 100 }, sizeOf), sizeOf)).toEqual({ items: ['n3'], into: ['s1'] })
    expect(joining(s, moveItems(s, ['n2'], { x: 1000, y: 0 }, sizeOf), sizeOf)).toEqual({ items: [], into: [] })
  })
})

describe('making and changing a Section', () => {
  it('adds one where asked, each in the next of the six colours', () => {
    let s: Script = script({ nodes: [] })
    for (let i = 0; i < 7; i++) s = addSection(s, { x: i, y: 0 })

    expect(s.sections!.map(({ id, name }) => [id, name])[0]).toEqual(['s1', 'Section'])
    expect(s.sections!.map(({ color }) => color)).toEqual(['blue', 'green', 'yellow', 'orange', 'pink', 'purple', 'blue'])
    expect(s.sections![6]).toMatchObject({ id: 's7', position: { x: 6, y: 0 } })
  })

  it('is put around the Nodes chosen', () => {
    const s = putInSection(canvas([at('n1', 100, 100), at('n2', 500, 300), at('n3', 2000, 0)], []), ['n1', 'n2'], sizeOf)

    expect(contentsOf(s, 's1', sizeOf)).toEqual(['n1', 'n2'])
  })

  it('stays inside the Section that holds all of them', () => {
    const outer = canvas([at('n1', 5, 5)], [section('s1', 0, 0, 600, 400)])

    expect(contentsOf(putInSection(outer, ['n1'], sizeOf), 's1', sizeOf).sort()).toEqual(['n1', 's2'])
  })

  it('is renamed and recoloured, and is never without a name', () => {
    const s = canvas([], [section('s1', 0, 0, 600, 400)])

    expect(renameSection(s, 's1', '  Opening ').sections![0]!.name).toBe('Opening')
    expect(renameSection(s, 's1', '  ').sections![0]!.name).toBe('Section')
    expect(renameSection(s, 's1', 's1')).toBe(s)
    expect(recolorSection(s, 's1', 'pink').sections![0]!.color).toBe('pink')
  })

  it('is resized by an edge or a corner, with the opposite one in place', () => {
    const s = canvas([], [section('s1', 100, 100, 600, 400)])

    expect(resizeSection(s, 's1', { x: -1, y: 0 }, { x: -50, y: 30 }).sections![0]).toMatchObject({
      position: { x: 50, y: 100 },
      size: { width: 650, height: 400 },
    })
    expect(resizeSection(s, 's1', { x: 1, y: 1 }, { x: 10, y: 20 }).sections![0]).toMatchObject({
      position: { x: 100, y: 100 },
      size: { width: 610, height: 420 },
    })
  })

  it('stops at its smallest size without moving the opposite edge', () => {
    const small = resizeSection(canvas([], [section('s1', 100, 100, 600, 400)]), 's1', { x: -1, y: -1 }, { x: 5000, y: 5000 })
    const { position, size } = small.sections![0]!

    expect(size.width).toBeGreaterThan(0)
    expect(position.x + size.width).toBe(700)
    expect(position.y + size.height).toBe(500)
  })
})
