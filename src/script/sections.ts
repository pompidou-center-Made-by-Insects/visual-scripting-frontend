import type { Position, Script, ScriptNode, Section, SectionColor, Size, Slid } from './types'

/**
 * Sections: named areas that organise the canvas and nothing else (ADR 8).
 *
 * An open Section does not list what is in it. A Node or a Section belongs to
 * the smallest open Section it lies fully inside, worked out from the layout
 * whenever it is needed (`layoutOf`). Only a folded Section keeps a list, of
 * what it hides.
 *
 * How large a Node is only the canvas knows, so operations that depend on it
 * are given a `SizeOf`. Folding, and everything else that makes other things
 * give way, is in `sectionLayout.ts`.
 */

/** How large a Node is on the canvas. */
export type SizeOf = (node: ScriptNode) => Size

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

/** The six colours, in the order new Sections take them. */
export const sectionColors: readonly SectionColor[] = ['blue', 'green', 'yellow', 'orange', 'pink', 'purple']

/** What a Section is called until the artist names it. */
export const defaultSectionName = 'Section'

/** The height of the bar along the top of a Section, which holds its name. */
export const sectionBarHeight = 32
/** How large the box of a folded Section is, whatever is inside. */
export const foldedSize: Size = { width: 220, height: 76 }
/** The least an open Section can be. Never less than its folded box, so folding never needs more room. */
export const minSectionSize: Size = { width: 240, height: 120 }
/** The room left between the border of a Section and what it was made, or grew, to hold. */
export const sectionMargin = 24

const newSectionSize: Size = { width: 440, height: 280 }

export const sectionsOf = (script: Pick<Script, 'sections'>): readonly Section[] => script.sections ?? []

export const sectionOf = (script: Script, id: string): Section | undefined =>
  sectionsOf(script).find((section) => section.id === id)

// --- Rectangles ------------------------------------------------------------

/** Positions are not whole numbers once the canvas is zoomed, so touching borders may be out by a hair. */
const hair = 0.01

export const overlaps = (a: Rect, b: Rect): boolean =>
  a.left < b.right - hair && b.left < a.right - hair && a.top < b.bottom - hair && b.top < a.bottom - hair

/** Whether `inner` lies fully inside `outer`. */
export const contains = (outer: Rect, inner: Rect): boolean =>
  inner.left >= outer.left - hair &&
  inner.top >= outer.top - hair &&
  inner.right <= outer.right + hair &&
  inner.bottom <= outer.bottom + hair

export const rectAt = ({ x, y }: Position, { width, height }: Size): Rect => ({
  left: x,
  top: y,
  right: x + width,
  bottom: y + height,
})

/** The smallest rectangle around these. There must be at least one. */
export const boundsOf = (rects: readonly Rect[]): Rect => ({
  left: Math.min(...rects.map((r) => r.left)),
  top: Math.min(...rects.map((r) => r.top)),
  right: Math.max(...rects.map((r) => r.right)),
  bottom: Math.max(...rects.map((r) => r.bottom)),
})

/** How large a Section is as it is now. */
export const shownSize = (section: Section): Size => (section.folded ? foldedSize : section.size)

// --- What belongs to what ----------------------------------------------------

/** The Nodes and Sections that are inside a folded one, and so not to be seen. */
export function hiddenIn(script: Pick<Script, 'sections'>): Set<string> {
  return new Set(sectionsOf(script).flatMap((section) => section.folded?.hides ?? []))
}

/** Where everything that can be seen is, and the Section each thing belongs to. */
export interface Layout {
  rects: ReadonlyMap<string, Rect>
  /** For each Node and Section in sight, the open Section it is directly inside, or null. */
  parents: ReadonlyMap<string, string | null>
}

export function layoutOf(script: Pick<Script, 'nodes' | 'sections'>, sizeOf: SizeOf): Layout {
  const hidden = hiddenIn(script)
  const sections = sectionsOf(script).filter(({ id }) => !hidden.has(id))
  const nodes = script.nodes.filter(({ id }) => !hidden.has(id))
  const rects = new Map([
    ...nodes.map((node) => [node.id, rectAt(node.position, sizeOf(node))] as const),
    ...sections.map((section) => [section.id, rectAt(section.position, shownSize(section))] as const),
  ])
  // By the size the artist gave them, so that what lies in two stays in the same one when one of them shrinks.
  const area = ({ size, tight }: Section) => (tight?.size ?? size).width * (tight?.size ?? size).height
  // Smallest first and, of two as large, the newer first: a Section can only be inside one further on.
  const open = sections.filter((section) => !section.folded).reverse().sort((a, b) => area(a) - area(b))
  const parentIn = (candidates: Section[], id: string) =>
    candidates.find((section) => contains(rects.get(section.id)!, rects.get(id)!))?.id ?? null
  const parents = new Map([
    ...nodes.map(({ id }) => [id, parentIn(open, id)] as const),
    ...sections.map((section) => {
      // One that lay across the border of another does not join it by getting smaller.
      const larger = open.slice(open.indexOf(section) + 1).filter(({ id }) => !layAcross(section, id))
      return [section.id, parentIn(larger, section.id)] as const
    }),
  ])
  return { rects, parents }
}

/** Whether something lay across the border of a Section when the Section got smaller, and was not moved by the artist since. */
function layAcross({ folded, tight }: Section, id: string): boolean {
  return (folded?.slid[id]?.over ?? tight?.slid[id]?.over) === true
}

/** Everything inside a Section, at any depth, hidden or not. */
export function contentsOf(script: Pick<Script, 'nodes' | 'sections'>, sectionId: string, sizeOf: SizeOf): string[] {
  return contentsIn(script, layoutOf(script, sizeOf).parents, sectionId)
}

/** `contentsOf`, for a layout already worked out. */
export function contentsIn(script: Pick<Script, 'sections'>, parents: Layout['parents'], sectionId: string): string[] {
  const section = sectionsOf(script).find(({ id }) => id === sectionId)
  if (!section) return []
  if (section.folded) return section.folded.hides
  const children = [...parents].filter(([, parent]) => parent === sectionId).map(([id]) => id)
  return children.flatMap((id) => [id, ...contentsIn(script, parents, id)])
}

/** These Nodes and Sections, with everything inside the Sections, each once. */
export function withContents(script: Script, ids: readonly string[], sizeOf: SizeOf): string[] {
  const { parents } = layoutOf(script, sizeOf)
  return [...new Set(ids.flatMap((id) => [id, ...contentsIn(script, parents, id)]))]
}

/** What an edit puts into a Section, or into another one than before, and which Sections those are. */
export function joining(before: Script, after: Script, sizeOf: SizeOf): { items: string[]; into: string[] } {
  const was = layoutOf(before, sizeOf).parents
  const now = layoutOf(after, sizeOf).parents
  const items = [...now].flatMap(([id, parent]) => (parent !== null && was.get(id) !== parent ? [id] : []))
  return { items, into: [...new Set(items.map((id) => now.get(id)!))] }
}

// --- Edits -------------------------------------------------------------------

/** Ids are `s1`, `s2`, …: the next one is past the highest in use. No Node may have it either. */
export function nextSectionId(script: Script): string {
  const highest = [...script.nodes, ...sectionsOf(script)].reduce((max, { id }) => {
    const n = id.startsWith('s') ? Number(id.slice(1)) : 0
    return Number.isInteger(n) && n > max ? n : max
  }, 0)
  return `s${highest + 1}`
}

/** Adds an open Section with its top left corner here. */
export function addSection(script: Script, position: Position, size: Size = newSectionSize): Script {
  const sections = sectionsOf(script)
  const last = sections.at(-1)
  const color = sectionColors[last ? (sectionColors.indexOf(last.color) + 1) % sectionColors.length : 0]!
  return {
    ...script,
    sections: [...sections, { id: nextSectionId(script), name: defaultSectionName, color, position, size }],
  }
}

/** Adds a Section around these Nodes and Sections. If they are all directly in one Section, it stays inside that one. */
export function putInSection(script: Script, ids: readonly string[], sizeOf: SizeOf): Script {
  const { rects, parents } = layoutOf(script, sizeOf)
  const chosen = ids.filter((id) => rects.has(id))
  if (chosen.length === 0) return script
  const around = boundsOf(chosen.map((id) => rects.get(id)!))
  let left = around.left - sectionMargin
  let top = around.top - sectionMargin - sectionBarHeight
  let right = Math.max(around.right + sectionMargin, left + minSectionSize.width)
  let bottom = Math.max(around.bottom + sectionMargin, top + minSectionSize.height)

  const homes = new Set(chosen.map((id) => parents.get(id)))
  const [home] = homes
  const outer = homes.size === 1 && home ? rects.get(home) : undefined
  if (outer) {
    // Shifted to fit, and cut off where it cannot.
    const shift = (low: number, high: number, from: number, to: number): [number, number] => {
      const by = low < from ? from - low : high > to ? to - high : 0
      return [Math.max(low + by, from), Math.min(high + by, to)]
    }
    ;[left, right] = shift(left, right, outer.left, outer.right)
    ;[top, bottom] = shift(top, bottom, outer.top, outer.bottom)
  }
  return addSection(script, { x: left, y: top }, { width: right - left, height: bottom - top })
}

/** Moves these Nodes and Sections, and everything inside the Sections. */
export function moveItems(script: Script, ids: readonly string[], by: Position, sizeOf: SizeOf): Script {
  if (ids.length === 0 || (by.x === 0 && by.y === 0)) return script
  const moving = new Set(withContents(script, ids, sizeOf))
  const moved = <Item extends { id: string; position: Position }>(item: Item): Item =>
    moving.has(item.id) ? { ...item, position: { x: item.position.x + by.x, y: item.position.y + by.y } } : item
  const nodes = script.nodes.map(moved)
  return withSections({ ...script, nodes, atRest: movedAtRest(script, moving, by) }, (section) =>
    // Where a Section is dragged to nothing slid in beside it, so nothing has to slide back out.
    ids.includes(section.id) ? withoutSlid(moved(section)) : placedAnew(moved(section), ids),
  )
}

/**
 * The layout at rest with these moved as well. A folded Section leaves what
 * was beside it behind when it is moved, so then there is nothing to go back to.
 */
function movedAtRest({ atRest, ...script }: Script, moving: ReadonlySet<string>, by: Position): Script['atRest'] {
  if (!atRest || sectionsOf(script).some(({ id, folded }) => folded && moving.has(id))) return undefined
  const moved = <Places extends Record<string, unknown>>(places: Places, move: (place: Places[string]) => Places[string]): Places =>
    Object.fromEntries(Object.entries(places).map(([id, place]) => [id, moving.has(id) ? move(place as Places[string]) : place])) as Places
  const shift = ({ x, y }: Position): Position => ({ x: x + by.x, y: y + by.y })
  return {
    nodes: moved(atRest.nodes, shift),
    sections: moved(atRest.sections, (section) => ({ ...section, position: shift(section.position) })),
    moved: true,
  }
}

/** The side of a Section an edge is on: -1 for left or top, 1 for right or bottom, 0 for neither. A corner is on two. */
export interface SectionEdge {
  x: -1 | 0 | 1
  y: -1 | 0 | 1
}

/** Moves an edge or a corner of an open Section, as far as its smallest size allows. The opposite one stays in place. */
export function resizeSection(script: Script, sectionId: string, edge: SectionEdge, by: Position): Script {
  const along = (side: -1 | 0 | 1, at: number, length: number, least: number, move: number): [number, number] => {
    // A Section cut to fit inside another may be below the least size: it can stay so, but not shrink.
    const resized = Math.max(length + side * move, Math.min(least, length))
    return [side === -1 ? at + length - resized : at, resized]
  }
  const resized = withSections(script, (section) => {
    if (section.id !== sectionId) return placedAnew(section, [sectionId])
    if (section.folded) return section
    const { position, size } = section
    const [x, width] = along(edge.x, position.x, size.width, minSectionSize.width, by.x)
    const [y, height] = along(edge.y, position.y, size.height, minSectionSize.height, by.y)
    if (width === size.width && height === size.height) return section
    // The artist's size is the one to keep, even while something inside is folded.
    const { tight: _, ...rest } = section
    return { ...rest, position: { x, y }, size: { width, height } }
  })
  return resized === script ? script : withoutRest(resized)
}

export function renameSection(script: Script, sectionId: string, name: string): Script {
  const given = name.trim() || defaultSectionName
  return withSections(script, (section) =>
    section.id === sectionId && section.name !== given ? { ...section, name: given } : section,
  )
}

export function recolorSection(script: Script, sectionId: string, color: SectionColor): Script {
  return withSections(script, (section) =>
    section.id === sectionId && section.color !== color ? { ...section, color } : section,
  )
}

// --- Helpers -------------------------------------------------------------------

/** Changes the Sections one by one. The Script is the same one if none of them changed. */
export function withSections(script: Script, change: (section: Section) => Section): Script {
  const before = sectionsOf(script)
  const sections = before.map(change)
  return sections.every((section, i) => section === before[i]) ? script : { ...script, sections }
}

/** The Script with the layout it has now as the one the artist left. */
export function withoutRest(script: Script): Script {
  if (!script.atRest) return script
  const { atRest: _, ...rest } = script
  return rest
}

/** The Section with nothing remembered of what slid in beside it. */
export function withoutSlid(section: Section): Section {
  const { folded, tight } = section
  if (!folded && !tight) return section
  return {
    ...section,
    ...(folded && { folded: { ...folded, slid: {} } }),
    ...(tight && { tight: { ...tight, slid: {} } }),
  }
}

/** The Section with the artist having placed these anew: whether they lay across its border before no longer counts. */
function placedAnew(section: Section, ids: readonly string[]): Section {
  const { folded, tight } = section
  if (!ids.some((id) => layAcross(section, id))) return section
  const anew = (slid: Slid): Slid =>
    Object.fromEntries(Object.entries(slid).map(([id, { x, y, over }]) => [id, over && !ids.includes(id) ? { x, y, over } : { x, y }]))
  return {
    ...section,
    ...(folded && { folded: { ...folded, slid: anew(folded.slid) } }),
    ...(tight && { tight: { ...tight, slid: anew(tight.slid) } }),
  }
}

/** Drops these ids from all that Sections remember, for Nodes and Sections that are gone: an id may be given out again. */
export function forgetInSections(script: Script, ids: readonly string[]): Script {
  const gone = new Set(ids)
  const kept = <Value>(remembered: Record<string, Value>): Record<string, Value> =>
    Object.fromEntries(Object.entries(remembered).filter(([id]) => !gone.has(id)))
  const forget = <S extends Pick<Section, 'folded' | 'tight'>>(section: S): S => {
    const { folded, tight } = section
    const named = [...(folded?.hides ?? []), ...Object.keys(folded?.slid ?? {}), ...Object.keys(tight?.slid ?? {})]
    if (!named.some((id) => gone.has(id))) return section
    return {
      ...section,
      ...(folded && { folded: { hides: folded.hides.filter((id) => !gone.has(id)), slid: kept(folded.slid) } }),
      ...(tight && { tight: { ...tight, slid: kept(tight.slid) } }),
    }
  }
  const forgotten = withSections(script, forget)
  const { atRest } = forgotten
  if (!atRest) return forgotten
  const sections = Object.fromEntries(Object.entries(kept(atRest.sections)).map(([id, section]) => [id, forget(section)]))
  return { ...forgotten, atRest: { ...atRest, nodes: kept(atRest.nodes), sections } }
}
