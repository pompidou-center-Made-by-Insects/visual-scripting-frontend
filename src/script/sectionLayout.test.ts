import { describe, expect, it } from 'vitest'
import { node, script, wire } from '../analyser/testing'
import { deleteItems, deleteWithContents, expandInPlace, foldSection, growAround, removeSection, unfoldSection } from './sectionLayout'
import { addSection, contains, contentsOf, foldedSize, layoutOf, moveItems, overlaps, rectAt, resizeSection, sectionOf } from './sections'
import type { Script, ScriptNode, Section } from './types'

const { width: boxWidth, height: boxHeight } = foldedSize

/** Every Node in these tests is 100 by 100, unless a test says otherwise. */
const sizeOf = () => ({ width: 100, height: 100 })

const at = (id: string, x: number, y: number): ScriptNode => ({ ...node(id, 'wait', { duration: 1 }), position: { x, y } })

const section = (id: string, x: number, y: number, width: number, height: number): Section => ({
  id,
  name: id,
  color: 'blue',
  position: { x, y },
  size: { width, height },
})

const canvas = (nodes: ScriptNode[], sections: Section[]): Script => ({ ...script({ nodes }), sections })

const placeOf = (s: Script, id: string) => {
  const { x, y } = [...s.nodes, ...(s.sections ?? [])].find((item) => item.id === id)!.position
  return [x, y]
}

const fold = (s: Script, id: string) => foldSection(s, id, sizeOf)
const unfold = (s: Script, id: string) => unfoldSection(s, id, sizeOf)

/** The first Section, 620 by 476 at the corner of the canvas: folding it frees 400 across and 400 down. */
const opening = section('s1', 0, 0, boxWidth + 400, boxHeight + 400)
const inside = at('n1', 100, 100)

describe('folding a Section', () => {
  it('hides what is inside, and slides in what is to the right and what is below', () => {
    const folded = fold(canvas([inside, at('n2', 700, 100), at('n3', 1000, 150), at('n4', 100, 600)], [opening]), 's1')

    expect(sectionOf(folded, 's1')!.folded!.hides).toEqual(['n1'])
    expect(layoutOf(folded, sizeOf).rects.has('n1')).toBe(false)
    expect(['n1', 'n2', 'n3', 'n4'].map((id) => placeOf(folded, id))).toEqual([
      [100, 100],
      [300, 100],
      [600, 150],
      [100, 200],
    ])
  })

  it('moves nothing above it or to its left', () => {
    const s = canvas([inside, at('n2', 700, -300), at('n3', -300, 600)], [opening])
    const folded = fold(s, 's1')

    expect(folded.nodes).toEqual(s.nodes)
  })

  it('stops a group where it would land on something, keeping its layout', () => {
    // n4 is above the Section's top, so it stays, and n2 may come no nearer than beside it.
    const s = canvas([inside, at('n2', 700, 0), at('n3', 1000, 300), at('n4', 400, -50 - 50)], [opening])
    const blocked = { ...s, nodes: s.nodes.map((n) => (n.id === 'n2' ? at('n2', 700, -50) : n)) }
    const folded = fold(blocked, 's1')

    const [x2] = placeOf(folded, 'n2')
    expect(x2).toBe(520)
    expect(placeOf(folded, 'n3')).toEqual([820, 300])
  })

  it('takes along what lies across its border, with the side it sticks out of', () => {
    const folded = fold(canvas([inside, at('n2', 580, 100)], [opening]), 's1')

    expect(sectionOf(folded, 's1')!.folded!.hides).toEqual(['n1'])
    expect(placeOf(folded, 'n2')).toEqual([180, 100])
  })

  it('stops what lies across its border beside the box, not on top of it', () => {
    // n2 is level with the box, and n3 goes with it. n4 lies across the bottom border.
    const s = canvas([inside, at('n2', 580, 20), at('n3', 1000, 20), at('n4', 100, 440)], [opening])
    const folded = fold(s, 's1')

    expect([placeOf(folded, 'n2'), placeOf(folded, 'n3'), placeOf(folded, 'n4')]).toEqual([
      [boxWidth + 20, 20],
      [660, 20],
      [100, boxHeight + 20],
    ])
    expect(unfold(folded, 's1')).toEqual(s)
  })

  it('moves a Section beside it with everything in it', () => {
    const s = canvas([inside, at('n2', 750, 100)], [opening, section('s2', 700, 0, 300, 300)])
    const folded = fold(s, 's1')

    expect([placeOf(folded, 's2'), placeOf(folded, 'n2')]).toEqual([
      [300, 0],
      [350, 100],
    ])
  })
})

describe('unfolding a Section', () => {
  const s = canvas(
    [inside, at('n2', 700, 100), at('n3', 1000, 150), at('n4', 100, 600), at('n5', 580, 300), at('n6', -50, 200), at('n7', 640, 700)],
    [opening, section('s2', 1300, 0, 300, 300)],
  )

  it('brings back the exact layout when nothing changed', () => {
    expect(unfold(fold(s, 's1'), 's1')).toEqual(s)
  })

  it('brings it back whatever the order several are folded and unfolded in', () => {
    const folded = fold(fold(s, 's1'), 's2')

    expect(unfold(unfold(folded, 's1'), 's2')).toEqual(s)
    expect(unfold(unfold(folded, 's2'), 's1')).toEqual(s)
  })

  it('pushes out what was put in its way, right or down, whichever is shorter', () => {
    const folded = fold(canvas([inside], [opening]), 's1')
    const placed = { ...folded, nodes: [...folded.nodes, at('n8', 500, 100), at('n9', 100, 400)] }
    const opened = unfold(placed, 's1')

    expect(contentsOf(opened, 's1', sizeOf)).toEqual(['n1'])
    const [x8, y8] = placeOf(opened, 'n8')
    expect([x8! >= 620, y8]).toEqual([true, 100])
    const [x9, y9] = placeOf(opened, 'n9')
    expect([x9, y9! >= 476]).toEqual([100, true])
  })

  it('pushes along whatever the pushed would land on', () => {
    const folded = fold(canvas([inside], [opening]), 's1')
    const opened = unfold({ ...folded, nodes: [...folded.nodes, at('n8', 500, 100), at('n9', 650, 100)] }, 's1')
    const { rects } = layoutOf(opened, sizeOf)

    expect(contentsOf(opened, 's1', sizeOf)).toEqual(['n1'])
    expect(overlaps(rects.get('n8')!, rects.get('n9')!)).toBe(false)
    expect(placeOf(opened, 'n9')[1]).toBe(100)
  })

  it('pushes away what was put on top of the folded box, so that it does not join', () => {
    const folded = fold(canvas([inside], [opening]), 's1')
    const opened = unfold({ ...folded, nodes: [...folded.nodes, at('n8', 20, 10)] }, 's1')

    expect(contentsOf(opened, 's1', sizeOf)).toEqual(['n1'])
  })

  it('leaves its old neighbours where they are once the box was moved, and clears the new spot', () => {
    const folded = fold(canvas([inside, at('n2', 700, 100), at('n3', 3300, 100)], [opening]), 's1')
    const opened = unfold(moveItems(folded, ['s1'], { x: 3000, y: 0 }, sizeOf), 's1')

    expect(placeOf(opened, 'n2')).toEqual([300, 100])
    expect(placeOf(opened, 'n1')).toEqual([3100, 100])
    expect(contentsOf(opened, 's1', sizeOf)).toEqual(['n1'])
  })
})

describe('a canvas that changes while something is folded', () => {
  it('keeps what slid in where it is once the folded Section is deleted, whatever is folded next', () => {
    const s = canvas([inside, at('n2', 700, 100), at('n3', 100, 2100)], [opening, section('s2', 0, 2000, 400, 300)])
    const deleted = deleteItems(fold(s, 's1'), ['s1'], sizeOf)
    const again = unfold(fold(deleted, 's2'), 's2')

    expect(placeOf(again, 'n2')).toEqual([300, 100])
    expect(again.sections).toEqual(deleted.sections)
  })

  it('leaves what slid in beside a new Section there until that one is unfolded too', () => {
    // n2 goes with the new Section alone: it is level with that, and above the first.
    const folded = fold(canvas([inside, at('n2', 1300, -900)], [opening]), 's1')
    const both = fold(addSection(folded, { x: 600, y: -1000 }), 's2')
    expect(placeOf(both, 'n2')).toEqual([1080, -900])

    const one = unfold(both, 's1')
    expect(placeOf(one, 'n2')).toEqual([1080, -900])
    expect(placeOf(unfold(one, 's2'), 'n2')).toEqual([1300, -900])
  })
})

describe('folding inside another Section', () => {
  // The outer Section has room to spare to the right of the inner one, and a Node beside it.
  const inner = section('s2', 50, 50, boxWidth + 400, boxHeight + 200)
  const s = canvas(
    [at('n1', 100, 100), at('n2', 700, 60), at('n3', 1300, 100), at('n4', 100, 700)],
    [section('s1', 0, 0, 1100, 500), inner],
  )

  it('shrinks the outer one to fit what is left in it, and its neighbours slide in', () => {
    const folded = fold(s, 's2')
    const outer = sectionOf(folded, 's1')!

    expect(placeOf(folded, 'n2')).toEqual([300, 60])
    expect(outer.size.width).toBeLessThan(500)
    expect(outer.size.height).toBeLessThan(500)
    expect(contentsOf(folded, 's1', sizeOf).sort()).toEqual(['n1', 'n2', 's2'])
    // As far as the outer one shrank.
    expect(placeOf(folded, 'n3')).toEqual([1300 - (1100 - outer.size.width), 100])
    expect(placeOf(folded, 'n4')).toEqual([100, 700 - (500 - outer.size.height)])
  })

  it('brings back the exact layout when the inner one is unfolded', () => {
    expect(unfold(fold(s, 's2'), 's2')).toEqual(s)
  })

  it('brings it back when the outer one was folded in between', () => {
    const both = fold(fold(s, 's2'), 's1')

    expect(sectionOf(both, 's1')!.folded!.hides.sort()).toEqual(['n1', 'n2', 's2'])
    expect(unfold(unfold(both, 's1'), 's2')).toEqual(s)
  })

  it('brings it back whichever of two inner ones is unfolded first', () => {
    const two = canvas(
      [at('n1', 100, 100), at('n2', 100, 500), at('n3', 1300, 100)],
      [section('s1', 0, 0, 1100, 800), inner, section('s3', 50, 400, 500, 300)],
    )
    const folded = fold(fold(two, 's2'), 's3')

    expect(unfold(unfold(folded, 's2'), 's3')).toEqual(two)
    expect(unfold(unfold(folded, 's3'), 's2')).toEqual(two)
  })

  it('keeps the size the artist gives the outer one in the meantime', () => {
    const resized = resizeSection(fold(s, 's2'), 's1', { x: 1, y: 1 }, { x: 2000, y: 2000 })

    expect(sectionOf(unfold(resized, 's2'), 's1')!.size).toEqual(sectionOf(resized, 's1')!.size)
  })

  it('grows the outer one when the inner one needs more room than there is', () => {
    const folded = fold(canvas([at('n1', 100, 100)], [section('s1', 0, 0, 680, 400), inner]), 's2')
    const opened = unfold(moveItems(folded, ['s2'], { x: 20, y: 0 }, sizeOf), 's2')

    expect(contentsOf(opened, 's1', sizeOf).sort()).toEqual(['n1', 's2'])
  })
})

describe('any canvas', () => {
  /** A small random source with a seed, so that a failure comes back. */
  const randomFrom = (seed: number) => () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
  const anyCanvas = (seed: number, sections = 5): Script => {
    const random = randomFrom(seed)
    const upTo = (n: number) => Math.floor(random() * n) * 10
    return canvas(
      Array.from({ length: 12 }, (_, i) => at(`n${i + 1}`, upTo(180), upTo(140))),
      Array.from({ length: sections }, (_, i) => section(`s${i + 1}`, upTo(130), upTo(100), 240 + upTo(80), 120 + upTo(70))),
    )
  }
  const seeds = Array.from({ length: 400 }, (_, i) => i + 1)
  const inSight = (s: Script) => s.sections!.filter(({ id }) => layoutOf(s, sizeOf).rects.has(id)).map(({ id }) => id)

  it('comes back exactly when a Section is folded and unfolded', () => {
    for (const seed of seeds) {
      const s = anyCanvas(seed)
      for (const id of inSight(s)) expect(unfold(fold(s, id), id), `seed ${seed}, ${id}`).toEqual(s)
    }
  })

  /** Whether no Section lies across the border of another, as on any canvas that is kept in order. */
  const isTidy = (s: Script) => {
    const rects = s.sections!.map(({ position, size }) => rectAt(position, size))
    return rects.every((a) => rects.every((b) => a === b || !overlaps(a, b) || contains(a, b) || contains(b, a)))
  }

  it('keeps everything in the Section it was in, and comes back exactly in any order', () => {
    const tidy = Array.from({ length: 1000 }, (_, i) => i + 1).filter((seed) => isTidy(anyCanvas(seed, 3)))
    expect(tidy.length).toBeGreaterThan(50)
    for (const seed of tidy) {
      const random = randomFrom(seed + 5000)
      const pick = (ids: string[]) => ids[Math.floor(random() * ids.length)]
      const start = anyCanvas(seed, 3)
      let s = start
      const toggle = (id: string) => {
        const before = layoutOf(s, sizeOf)
        s = sectionOf(s, id)!.folded ? unfold(s, id) : fold(s, id)
        const joined = [...layoutOf(s, sizeOf).parents].filter(
          ([item, parent]) => before.rects.has(item) && before.parents.get(item) !== parent,
        )
        expect(joined, `seed ${seed}, ${id}`).toEqual([])
      }
      for (let step = 0; step < 8; step++) toggle(pick(inSight(s))!)
      for (let id; (id = pick(inSight(s).filter((shown) => sectionOf(s, shown)!.folded))); ) toggle(id)
      expect(s, `seed ${seed}`).toEqual(start)
    }
  })

  it('moves a Node back out by as much as it slid in, from where the artist put it meanwhile', () => {
    const s = canvas([inside, at('n2', 700, 100)], [opening])
    const moved = moveItems(fold(s, 's1'), ['n2'], { x: 30, y: 10 }, sizeOf)

    expect(unfold(moved, 's1')).toEqual({ ...s, nodes: [inside, at('n2', 730, 110)] })
  })
})

describe('a Section that grows by itself', () => {
  it('keeps a Node that gets taller, and pushes its neighbours away instead of taking them in', () => {
    const s = canvas([at('n1', 100, 150), at('n2', 100, 320)], [section('s1', 0, 0, 400, 300)])
    const taller = (n: ScriptNode) => ({ width: 100, height: n.id === 'n1' ? 300 : 100 })
    const grown = growAround(s, sizeOf, taller)

    expect(contentsOf(grown, 's1', taller)).toEqual(['n1'])
    expect(placeOf(grown, 'n1')).toEqual([100, 150])
    expect(placeOf(grown, 'n2')[1]).toBeGreaterThan(450)
  })

  it('changes nothing while the taller Node still fits, or lay across the border before', () => {
    const s = canvas([at('n1', 100, 50), at('n2', 350, 50)], [section('s1', 0, 0, 400, 300)])

    expect(growAround(s, sizeOf, () => ({ width: 100, height: 200 }))).toBe(s)
    expect(growAround(s, sizeOf, (n) => ({ width: 100, height: n.id === 'n2' ? 900 : 100 }))).toBe(s)
  })

  it('holds the Nodes of an Effect expanded in it, as does the Section around it, and takes in nothing else', () => {
    const pulse: ScriptNode = {
      ...node('n1', 'pulse', { places: [{ kind: 'mobile' }], property: 'brightness', low: 0, high: 9, seconds: 1, pulses: 1 }),
      position: { x: 60, y: 60 },
    }
    const s = canvas([pulse, at('n2', 500, 80)], [section('s1', 0, 0, 400, 400), section('s2', 30, 30, 300, 300)])
    const expanded = expandInPlace(s, 'n1', sizeOf)
    const made = expanded.nodes.map(({ id }) => id).filter((id) => id !== 'n2')

    expect(made.length).toBeGreaterThan(1)
    expect(contentsOf(expanded, 's2', sizeOf).sort()).toEqual(made.sort())
    expect(contentsOf(expanded, 's1', sizeOf).sort()).toEqual([...made, 's2'].sort())
  })

  it('is pushed away by an Effect expanded beside it, so that it does not take in its Nodes', () => {
    const pulse: ScriptNode = {
      ...node('n1', 'pulse', { places: [{ kind: 'mobile' }], property: 'brightness', low: 0, high: 9, seconds: 1, pulses: 1 }),
      position: { x: 0, y: 0 },
    }
    const expanded = expandInPlace(canvas([pulse, at('n2', 250, 50)], [section('s1', 200, -100, 2000, 2000)]), 'n1', sizeOf)

    expect(contentsOf(expanded, 's1', sizeOf)).toEqual(['n2'])
  })
})

describe('deleting', () => {
  const s: Script = {
    ...canvas([{ ...node('n1', 'start', {}), position: { x: 50, y: 50 } }, at('n2', 200, 50), at('n3', 900, 50)], [opening]),
    wires: [wire('n1', 'n2'), wire('n2', 'n3')],
  }

  it('leaves the Nodes of an open Section', () => {
    expect(deleteItems(s, ['s1'], sizeOf)).toEqual({ ...s, sections: [] })
  })

  it('takes everything in a folded Section with it, but Start, which is seen again', () => {
    const deleted = deleteItems(fold(s, 's1'), ['s1'], sizeOf)

    expect(deleted.nodes.map(({ id }) => id)).toEqual(['n1', 'n3'])
    expect(deleted.sections).toEqual([])
    expect(deleted.wires).toEqual([])
    expect(layoutOf(deleted, sizeOf).rects.has('n1')).toBe(true)
  })

  it('takes everything in an open Section with it only when asked to', () => {
    expect(deleteWithContents(s, ['s1'], sizeOf).nodes.map(({ id }) => id)).toEqual(['n1', 'n3'])
  })

  it('makes room for what is in a folded Section when only the Section goes', () => {
    expect(removeSection(fold(s, 's1'), 's1', sizeOf)).toEqual({ ...s, sections: [] })
  })

  it('leaves no Section remembering what is gone, since its id is given out again', () => {
    const deleted = deleteItems(fold(s, 's1'), ['n3'], sizeOf)

    expect(sectionOf(deleted, 's1')!.folded!.slid).toEqual({})
  })
})
