import { isEffect } from './effects'
import { estimatedSizeOf, expandEffect } from './expand'
import { removeNode } from './operations'
import {
  boundsOf,
  contains,
  contentsIn,
  forgetInSections,
  hiddenIn,
  layoutOf,
  minSectionSize,
  overlaps,
  rectAt,
  sectionMargin,
  sectionOf,
  sectionsOf,
  shownSize,
  withContents,
  withoutRest,
  type Layout,
  type Rect,
  type SizeOf,
} from './sections'
import type { LayoutAtRest, Position, Script, Section, Size, Slid } from './types'

/**
 * The edits that change how much room a Section takes, and so make other
 * things give way: folding, unfolding, and growing to hold what is in it.
 *
 * Whatever they move, nothing changes which Section it is in, except by being
 * hidden or shown. Only the artist puts things into a Section (ADR 8).
 */

/** The room left between things that are pushed apart, and that a slide stops at. */
const gap = 20

/** Folds a Section to a small box, hiding what is inside, and closes up the room this frees to its right and below. */
export function foldSection(script: Script, sectionId: string, sizeOf: SizeOf): Script {
  const section = sectionOf(script, sectionId)
  if (!section || section.folded || hiddenIn(script).has(sectionId)) return script
  const { parents } = layoutOf(script, sizeOf)
  const room = new Room(script, parents, sizeOf)
  room.fold(sectionId)
  return backToRest(script, room.script(), sizeOf)
}

/**
 * Opens a folded Section again. What slid in when it was folded slides back
 * out by as much, and whatever else is in the way is pushed right or down.
 */
export function unfoldSection(script: Script, sectionId: string, sizeOf: SizeOf): Script {
  if (!sectionOf(script, sectionId)?.folded || hiddenIn(script).has(sectionId)) return script
  const room = new Room(script, layoutOf(script, sizeOf).parents, sizeOf)
  room.unfold(sectionId)
  return backToRest(script, room.script(), sizeOf)
}

/**
 * After folding or unfolding: if the same Sections are folded as when the
 * artist last arranged the canvas, everything goes back to where it was then.
 * Sliding things to and fro does not always end there by itself, since how
 * far they can slide depends on what else is folded at the time.
 */
function backToRest(before: Script, after: Script, sizeOf: SizeOf): Script {
  const atRest = before.atRest ?? layoutNow(before)
  const same = sectionsOf(after).every(({ id, folded }) => {
    // One made since then was not there to be folded, so it has to be open.
    return (atRest.sections[id]?.folded === undefined) === (folded === undefined)
  })
  if (!same) return { ...after, atRest }

  const restored = withoutRest({
    ...after,
    nodes: after.nodes.map((node) => ({ ...node, position: atRest.nodes[node.id] ?? node.position })),
    sections: sectionsOf(after).map((section) => {
      const { id, name, color } = section
      return atRest.sections[id] ? { id, name, color, ...atRest.sections[id] } : section
    }),
  })
  const count = Object.keys(atRest.nodes).length + Object.keys(atRest.sections).length
  const unchanged = !atRest.moved && count === after.nodes.length + sectionsOf(after).length &&
    [...after.nodes, ...sectionsOf(after)].every(({ id }) => id in atRest.nodes || id in atRest.sections)
  return unchanged || fitsAs(restored, after, sizeOf) ? restored : withoutRest(after)
}

function layoutNow(script: Script): LayoutAtRest {
  return {
    nodes: Object.fromEntries(script.nodes.map(({ id, position }) => [id, position])),
    sections: Object.fromEntries(
      sectionsOf(script).map(({ id, position, size, folded, tight }) => [
        id,
        { position, size, ...(folded && { folded }), ...(tight && { tight }) },
      ]),
    ),
  }
}

/** Whether a layout has everything in the same Section as another, and nothing over anything else that is apart in the other. */
function fitsAs(layout: Script, other: Script, sizeOf: SizeOf): boolean {
  const [now, then] = [layoutOf(layout, sizeOf), layoutOf(other, sizeOf)]
  const ids = [...then.parents.keys()]
  if (now.parents.size !== ids.length || ids.some((id) => now.parents.get(id) !== then.parents.get(id))) return false
  return ids.every((a, i) =>
    ids.slice(i + 1).every((b) => {
      if (then.parents.get(a) !== then.parents.get(b)) return true
      return !overlaps(now.rects.get(a)!, now.rects.get(b)!) || overlaps(then.rects.get(a)!, then.rects.get(b)!)
    }),
  )
}

/** Grows the Sections whose Nodes got larger, just enough to keep them. The Nodes' sizes were `before` and are `now`. */
export function growAround(script: Script, before: SizeOf, now: SizeOf): Script {
  const { rects, parents } = layoutOf(script, before)
  const room = new Room(script, parents, now)
  for (const node of script.nodes) {
    const home = parents.get(node.id)
    if (home && !contains(room.rect(home), rectAt(node.position, now(node))) && rects.has(node.id)) room.fitAround(node.id)
  }
  const grown = room.script()
  return grown === script ? script : withoutRest(grown)
}

/**
 * Expands an Effect (`expandEffect`). The Nodes it stands for stay in the
 * Section it was in, which grows to hold them, and a Section they would
 * otherwise land in is pushed away.
 */
export function expandInPlace(script: Script, nodeId: string, sizeOf: SizeOf): Script {
  const effect = script.nodes.find(({ id }) => id === nodeId)
  if (!effect || !isEffect(effect)) return script
  const { parents, rects } = layoutOf(script, sizeOf)
  const expanded = expandEffect(script, nodeId)
  if (expanded === script) return script

  const old = new Set(script.nodes.map(({ id }) => id))
  const made = expanded.nodes.filter(({ id }) => !old.has(id))
  const home = parents.get(nodeId) ?? null
  const madeParents = new Map([...parents].filter(([id]) => id !== nodeId))
  for (const { id } of made) madeParents.set(id, home)
  // The new Nodes are not on the canvas yet, so nobody has measured them.
  const sizes: SizeOf = (node) => (old.has(node.id) ? sizeOf(node) : estimatedSizeOf(node))
  const room = new Room(forgetInSections(expanded, [nodeId]), madeParents, sizes)
  room.clearSectionsFrom(made.map(({ id }) => id), rects.get(nodeId)!)
  if (home) room.fitAround(made[0]!.id)
  return withoutRest(room.script())
}

// --- Deleting ------------------------------------------------------------------

/**
 * Deletes these Nodes and Sections. An open Section goes alone and leaves
 * what is in it; a folded one takes it along. Start always stays.
 */
export function deleteItems(script: Script, ids: readonly string[], sizeOf: SizeOf): Script {
  const folded = ids.filter((id) => sectionOf(script, id)?.folded)
  return remove(script, [...ids, ...withContents(script, folded, sizeOf)])
}

/** Deletes these Nodes and Sections with everything inside the Sections. Start always stays. */
export function deleteWithContents(script: Script, ids: readonly string[], sizeOf: SizeOf): Script {
  return remove(script, withContents(script, ids, sizeOf))
}

/** Deletes a Section and leaves what is in it. A folded one is unfolded first, which makes room for it. */
export function removeSection(script: Script, sectionId: string, sizeOf: SizeOf): Script {
  return remove(unfoldSection(script, sectionId, sizeOf), [sectionId])
}

function remove(script: Script, ids: readonly string[]): Script {
  const without = ids.reduce(removeNode, script)
  const gone = sectionsOf(without).filter(({ id }) => ids.includes(id))
  // Nodes are forgotten as they are removed.
  if (gone.length === 0) return without
  const sections = sectionsOf(without).filter((section) => !gone.includes(section))
  const left = forgetInSections({ ...without, sections }, ids)
  // What slid in beside a folded one stays there, since that can no longer be unfolded.
  return gone.some(({ folded }) => folded) ? withoutRest(left) : left
}

// --- Making and closing up room --------------------------------------------------

type Axis = 'x' | 'y'

const axes: readonly Axis[] = ['x', 'y']

/**
 * A Script being rearranged. What is in what is settled at the start and does
 * not change, whatever moves: `parents` says it, as in `Layout`.
 */
class Room {
  private readonly places: Map<string, Position>
  private readonly sizes: Map<string, Size>
  /** The Sections as they are by now, but for their positions. */
  private readonly sections: Map<string, Section>

  constructor(
    private readonly before: Script,
    private readonly parents: Layout['parents'],
    sizeOf: SizeOf,
  ) {
    this.places = new Map([...before.nodes, ...sectionsOf(before)].map(({ id, position }) => [id, position]))
    this.sizes = new Map(before.nodes.map((node) => [node.id, sizeOf(node)]))
    this.sections = new Map(sectionsOf(before).map((section) => [section.id, section]))
  }

  /** The Script as rearranged, or the one given if nothing changed. */
  script(): Script {
    const placed = <Item extends { id: string; position: Position }>(item: Item): Item => {
      const position = this.places.get(item.id)!
      return position.x === item.position.x && position.y === item.position.y ? item : { ...item, position }
    }
    const nodes = this.before.nodes.map(placed)
    const sections = sectionsOf(this.before).map(({ id }) => placed(this.sections.get(id)!))
    const same =
      nodes.every((node, i) => node === this.before.nodes[i]) &&
      sections.every((section, i) => section === this.before.sections![i])
    return same ? this.before : { ...this.before, nodes, sections }
  }

  rect(id: string): Rect {
    const section = this.sections.get(id)
    const size = section ? shownSize(section) : this.sizes.get(id)!
    return rectAt(this.places.get(id)!, size)
  }

  fold(id: string) {
    const from = this.rect(id)
    const hides = this.contents(id)
    const slid: Slid = {}
    this.change(id, { folded: { hides, slid } })
    this.closeUp(id, from, slid)
    this.fitAround(id, true)
  }

  unfold(id: string) {
    const from = this.rect(id)
    const { hides, slid } = this.sections.get(id)!.folded!
    this.change(id, { folded: undefined })
    // A Node inside may have grown unseen.
    const shown = hides.filter((hidden) => !this.hidden().has(hidden)).map((shownId) => this.rect(shownId))
    if (shown.length > 0) this.change(id, { size: sizeToHold(this.rect(id), boundsOf(shown)) })
    this.makeRoom(id, from, { ...slid }, true)
    this.fitAround(id)
  }

  /**
   * Fits the Section around this Node or Section to what is in it, and so on
   * outwards. A Section only grows, unless something in it is folded: then it
   * is as small as holds the rest, up to the size the artist gave it.
   */
  fitAround(id: string, justFolded = false) {
    const outerId = this.parents.get(id)
    if (!outerId) return
    const inside = this.directlyIn(outerId)
    const isShrunk = (other: string) => {
      const section = this.sections.get(other)
      return section !== undefined && (section.folded !== undefined || section.tight !== undefined)
    }
    const from = this.rect(outerId)
    const held = boundsOf(inside.map((other) => this.rect(other)))
    let outer = this.sections.get(outerId)!
    const nowTight = isShrunk(id) && (justFolded || outer.tight !== undefined)
    // The first in it to get smaller: from here on its own size is remembered.
    if (nowTight && (!outer.tight || !inside.some((other) => other !== id && isShrunk(other)))) {
      outer = { ...outer, tight: { size: outer.size, slid: outer.tight?.slid ?? {} } }
    }
    const { tight } = outer
    // Filled in below. The one the Script holds is not to be changed.
    const slid = { ...tight?.slid }
    if (tight && inside.some(isShrunk)) {
      this.change(outerId, { size: snugSize(from, held, tight.size), tight: { size: tight.size, slid } })
    } else {
      const own = tight ? rectAt(this.places.get(outerId)!, tight.size) : from
      this.change(outerId, { size: sizeToHold(own, held), tight: undefined })
    }
    const to = this.rect(outerId)
    if (to.right === from.right && to.bottom === from.bottom) return
    this.closeUp(outerId, from, slid)
    this.makeRoom(outerId, from, slid, false)
    this.fitAround(outerId, justFolded)
  }

  /** Pushes away the Sections beside these new Nodes that they lie over. `was` is where their Effect was. */
  clearSectionsFrom(nodeIds: string[], was: Rect) {
    const around = boundsOf(nodeIds.map((id) => this.rect(id)))
    const beside = this.directlyIn(this.parents.get(nodeIds[0]!) ?? null).filter((id) => !nodeIds.includes(id))
    for (const id of beside) {
      const rect = this.rect(id)
      if (!this.sections.has(id) || !overlaps(rect, around) || overlaps(rect, was)) continue
      this.push(id, shortestWayOut(rect, around), beside)
    }
  }

  // --- Neighbours: what is directly in the same Section, or directly on the canvas ---

  /** Slides in what is right of and below a Section that was as large as `from`, and notes in `slid` how far. */
  private closeUp(id: string, from: Rect, slid: Slid) {
    const to = this.rect(id)
    const beside = this.beside(id)
    const right = beside.filter((other) => isRightOf(this.rect(other), from))
    const below = beside.filter((other) => !right.includes(other) && isBelow(this.rect(other), from))
    // What lies across the border of a Section would slide over its folded box.
    const across = this.sections.get(id)!.folded ? beside.filter((other) => overlaps(this.rect(other), from)) : []
    // Noted for Sections anywhere, not only beside this one: by getting smaller it may come to fit in any of them.
    const related = new Set([id, ...this.contents(id), ...this.around(id)])
    for (const other of [...beside, ...this.sectionsInSight()]) {
      if (related.has(other)) continue
      if (overlaps(this.rect(other), from)) slid[other] = { x: 0, y: 0, ...slid[other], over: true }
    }
    for (const [axis, group, freed] of [
      ['x', right, from.right - to.right],
      ['y', below, from.bottom - to.bottom],
    ] as const) {
      const by = Math.min(
        this.roomToSlide(axis, group, [...beside, ...this.sectionsElsewhere(id)], freed),
        this.roomToSlide(axis, group.filter((other) => across.includes(other)), [id], freed),
      )
      if (by <= 0) continue
      for (const other of group) this.shift(other, axis, -by)
      // Where Sections lie over each other, one could slide over something in the other.
      if (this.misplaced().length > 0) {
        for (const other of group) this.shift(other, axis, by)
        continue
      }
      for (const other of group) {
        const before = slid[other] ?? { x: 0, y: 0 }
        slid[other] = { ...before, [axis]: before[axis] + by }
      }
    }
  }

  /** How far a group can slide left or up, up to `most`, before one of it would land on something else. */
  private roomToSlide(axis: Axis, group: string[], others: string[], most: number): number {
    let room = most
    const [near, far] = sides[axis]
    const across = axis === 'x' ? 'y' : 'x'
    for (const mover of group.map((id) => this.rect(id))) {
      for (const other of others.filter((id) => !group.includes(id)).map((id) => this.rect(id))) {
        // Things that lie over each other stay as they are.
        if (overlaps(mover, other)) return 0
        if (inLine(mover, other, across) && other[far] <= mover[near]) {
          room = Math.min(room, mover[near] - other[far] - gap)
        }
      }
    }
    return Math.max(room, 0)
  }

  /**
   * Clears the way for a Section that was as large as `from` and has grown:
   * what slid in slides back out, then what is still in the way is pushed.
   */
  private makeRoom(id: string, from: Rect, slid: Slid, unfolding: boolean) {
    const to = this.rect(id)
    const grown = { x: to.right - from.right, y: to.bottom - from.bottom }
    if (grown.x <= 0 && grown.y <= 0) return
    const beside = this.beside(id)
    const wasAt = new Map(beside.map((other) => [other, this.rect(other)]))

    const returned: [string, Axis][] = []
    for (const axis of axes) {
      for (const other of beside) {
        const by = Math.min(slid[other]?.[axis] ?? 0, Math.max(grown[axis], 0))
        // What the artist has since put on another side stays there.
        if (by <= 0 || !isStillBeside(axis, wasAt.get(other)!, from)) continue
        slid[other] = { ...slid[other]!, [axis]: slid[other]![axis] - by }
        this.shift(other, axis, by)
        returned.push([other, axis])
      }
    }
    for (const [other, axis] of returned) this.pushOn(other, wasAt.get(other)!, axis, beside, wasAt)

    const takenIn = this.misplaced()
    for (const other of beside) {
      const rect = this.rect(other)
      if (!overlaps(rect, to)) continue
      const layAcross = slid[other]?.over || (!unfolding && overlaps(wasAt.get(other)!, from))
      if (layAcross && !contains(to, rect) && !this.contents(other).some((item) => takenIn.includes(item))) continue
      this.push(other, shortestWayOut(rect, to), beside)
    }
  }

  private push(id: string, way: { axis: Axis; by: number }, beside: string[]) {
    const before = this.rect(id)
    this.shift(id, way.axis, way.by)
    this.pushOn(id, before, way.axis, beside)
  }

  /**
   * Pushes along what something has landed on by moving from `before`, the same
   * way. `wasAt` says where the others were then, if some of them moved too.
   */
  private pushOn(id: string, before: Rect, axis: Axis, beside: string[], wasAt?: ReadonlyMap<string, Rect>) {
    const [near, far] = sides[axis]
    for (const other of beside) {
      if (other === id) continue
      const rect = this.rect(other)
      const now = this.rect(id)
      if (!overlaps(rect, now)) continue
      // Things that lay over each other may go on doing so, as long as neither ends up in the other.
      const was = wasAt?.get(other) ?? rect
      const joins = (contains(now, rect) && !contains(before, was)) || (contains(rect, now) && !contains(was, before))
      if (overlaps(was, before) && !joins) continue
      this.push(other, { axis, by: now[far] + gap - rect[near] }, beside)
    }
  }

  private beside(id: string): string[] {
    return this.directlyIn(this.parents.get(id) ?? null).filter((other) => other !== id)
  }

  /** The Sections in sight that are neither beside this one, nor in it or in one beside it, nor around it. */
  private sectionsElsewhere(id: string): string[] {
    const outer = this.parents.get(id) ?? null
    if (!outer) return []
    const near = new Set([outer, ...this.around(outer), ...this.contents(outer)])
    return this.sectionsInSight().filter((other) => !near.has(other))
  }

  private sectionsInSight(): string[] {
    const hidden = this.hidden()
    return [...this.sections.keys()].filter((id) => !hidden.has(id))
  }

  private directlyIn(sectionId: string | null): string[] {
    return [...this.parents].filter(([, parent]) => parent === sectionId).map(([id]) => id)
  }

  /** The Sections around this one, from the inside out. */
  private around(id: string): string[] {
    const outer = this.parents.get(id)
    return outer ? [outer, ...this.around(outer)] : []
  }

  /** What would by now belong to another Section than it should. */
  private misplaced(): string[] {
    const { parents } = layoutOf(this.script(), (node) => this.sizes.get(node.id)!)
    return [...parents].filter(([id, parent]) => this.parents.has(id) && this.parents.get(id) !== parent).map(([id]) => id)
  }

  /** Everything inside a Section, at any depth. */
  private contents(id: string): string[] {
    return contentsIn({ sections: [...this.sections.values()] }, this.parents, id)
  }

  private hidden(): Set<string> {
    return hiddenIn({ sections: [...this.sections.values()] })
  }

  /** Moves a Node, or a Section with everything in it. */
  private shift(id: string, axis: Axis, by: number) {
    for (const moving of [id, ...this.contents(id)]) {
      const place = this.places.get(moving)!
      this.places.set(moving, { ...place, [axis]: place[axis] + by })
    }
  }

  /** Changes a Section. A part changed to undefined is taken off it. */
  private change(id: string, to: Partial<Section>) {
    const section = { ...this.sections.get(id)!, ...to }
    if (!section.folded) delete section.folded
    if (!section.tight) delete section.tight
    this.sections.set(id, section)
  }
}

// --- Geometry --------------------------------------------------------------------

/** The sides of a rectangle that come first and last along each axis. */
const sides = { x: ['left', 'right'], y: ['top', 'bottom'] } as const

/** Whether two rectangles share some of an axis, so that one moving along the other axis could meet the other. */
function inLine(a: Rect, b: Rect, axis: Axis): boolean {
  const [near, far] = sides[axis]
  return a[near] < b[far] && b[near] < a[far]
}

/** Whether something goes with the right side of a Section: it is past it, or lies across it, and is not above the Section. */
function isRightOf(rect: Rect, section: Rect): boolean {
  if (rect.bottom <= section.top) return false
  return rect.left >= section.right || (overlaps(rect, section) && rect.left > section.left && rect.right > section.right)
}

/** Whether something goes with the bottom of a Section, as `isRightOf` for its right side. */
function isBelow(rect: Rect, section: Rect): boolean {
  if (rect.right <= section.left) return false
  return rect.top >= section.bottom || (overlaps(rect, section) && rect.top > section.top && rect.bottom > section.bottom)
}

/** Whether what slid in along an axis is still on that side of the Section. */
function isStillBeside(axis: Axis, rect: Rect, section: Rect): boolean {
  return axis === 'x'
    ? rect.right > section.right && rect.bottom > section.top
    : rect.bottom > section.bottom && rect.right > section.left
}

/** The shorter of the ways right and down that take a rectangle clear of another. */
function shortestWayOut(rect: Rect, from: Rect): { axis: Axis; by: number } {
  const right = from.right + gap - rect.left
  const down = from.bottom + gap - rect.top
  return right <= down ? { axis: 'x', by: right } : { axis: 'y', by: down }
}

/** The size of a Section, grown where it does not hold these bounds. */
function sizeToHold(section: Rect, held: Rect): Size {
  const width = section.right - section.left
  const height = section.bottom - section.top
  return {
    width: held.right <= section.right ? width : held.right + sectionMargin - section.left,
    height: held.bottom <= section.bottom ? height : held.bottom + sectionMargin - section.top,
  }
}

/** The size that just holds these bounds, up to `most` where that is enough. */
function snugSize(section: Rect, held: Rect, most: Size): Size {
  const snug = (needed: number, least: number, own: number) =>
    Math.max(needed, Math.min(Math.max(needed + sectionMargin, least), own))
  return {
    width: snug(held.right - section.left, minSectionSize.width, most.width),
    height: snug(held.bottom - section.top, minSectionSize.height, most.height),
  }
}
