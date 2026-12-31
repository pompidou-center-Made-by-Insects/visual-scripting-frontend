import { definitionOf } from './catalog'
import { jsonCopy } from './jsonCopy'
import { nextNodeId } from './operations'
import { estimatedSizeOf } from './expand'
import { boundsOf, contains, layoutOf, nextSectionId, overlaps, sectionMargin, sectionOf, sectionsOf, withoutSlid, type Rect, type SizeOf } from './sections'
import type { Position, Script, ScriptNode, Section, Wire } from './types'

/**
 * Copy and paste, as Script model operations: copying takes a fragment out of a
 * Script as plain data, pasting adds that fragment to a Script as new Nodes.
 */

/** Copied Nodes with their field values, the wires that run between them, and copied Sections. */
export interface ScriptFragment {
  nodes: ScriptNode[]
  wires: Wire[]
  /** Left out when no Section was copied. */
  sections?: Section[]
}

export const isEmptyFragment = ({ nodes, sections }: ScriptFragment): boolean => nodes.length === 0 && !sections

/**
 * Copies the given Nodes and Sections, and the wires between the Nodes. Start
 * is left out, since a Script has exactly one; so are wires to anything that
 * was not copied. What is in a Section is copied only if it is given too
 * (`withContents`).
 */
export function copyNodes(script: Script, nodeIds: readonly string[]): ScriptFragment {
  const nodes = script.nodes.filter((node) => nodeIds.includes(node.id) && definitionOf(node.type).userManaged)
  const copied = new Set(nodes.map((node) => node.id))
  const wires = script.wires.filter((wire) => copied.has(wire.from.nodeId) && copied.has(wire.to.nodeId))
  const chosen = sectionsOf(script).filter(({ id }) => nodeIds.includes(id))
  if (chosen.length === 0) return jsonCopy({ nodes, wires })
  for (const { id } of chosen) copied.add(id)
  // Nothing slid in beside a copy.
  const sections = chosen.map(withoutSlid).map((section) =>
    section.folded
      ? { ...section, folded: { ...section.folded, hides: section.folded.hides.filter((id) => copied.has(id)) } }
      : section,
  )
  return jsonCopy({ nodes, wires, sections })
}

/**
 * Adds a fragment's Nodes and Sections to the Script under new ids, moved by
 * `offset`, with the wires between them. Pasting an empty fragment returns the Script unchanged.
 */
export function pasteNodes(script: Script, fragment: ScriptFragment, offset: Position): Script {
  let next = script
  const newIds = new Map<string, string>()
  for (const node of fragment.nodes) {
    if (!definitionOf(node.type).userManaged) continue
    const id = nextNodeId(next)
    newIds.set(node.id, id)
    const pasted = {
      ...jsonCopy(node),
      id,
      position: { x: node.position.x + offset.x, y: node.position.y + offset.y },
    } as ScriptNode
    next = { ...next, nodes: [...next.nodes, pasted] }
  }
  const pastedSections = fragment.sections ?? []
  for (const section of pastedSections) {
    const id = nextSectionId(next)
    newIds.set(section.id, id)
    const position = { x: section.position.x + offset.x, y: section.position.y + offset.y }
    next = { ...next, sections: [...sectionsOf(next), { ...jsonCopy(section), id, position }] }
  }
  if (newIds.size === 0) return script
  if (pastedSections.length > 0) {
    // What a folded one hides are the copies pasted with it, known only now.
    const pastedIds = new Set(pastedSections.map(({ id }) => newIds.get(id)))
    const sections = sectionsOf(next).map((section) =>
      section.folded && pastedIds.has(section.id)
        ? { ...section, folded: { ...section.folded, hides: section.folded.hides.flatMap((id) => newIds.get(id) ?? []) } }
        : section,
    )
    next = { ...next, sections }
  }

  const wires: Wire[] = []
  for (const wire of fragment.wires) {
    const from = newIds.get(wire.from.nodeId)
    const to = newIds.get(wire.to.nodeId)
    if (from && to) wires.push({ from: { ...wire.from, nodeId: from }, to: { ...wire.to, nodeId: to } })
  }
  return { ...next, wires: [...next.wires, ...wires] }
}

/** The offset that pastes a fragment with its top left corner here. Its Nodes keep their places in it. */
export function offsetTo(fragment: ScriptFragment, corner: Position): Position {
  const places = [...fragment.nodes, ...(fragment.sections ?? [])].map(({ position }) => position)
  return { x: corner.x - Math.min(...places.map(({ x }) => x)), y: corner.y - Math.min(...places.map(({ y }) => y)) }
}

/**
 * The offset nearest to the one wanted at which a fragment with a Section in
 * it lands on nothing, since a Section would take in whatever it landed on. It
 * may land inside a larger Section. A fragment of Nodes alone lands where wanted.
 */
export function clearOffset(script: Script, fragment: ScriptFragment, wanted: Position, sizeOf: SizeOf): Position {
  if (!fragment.sections) return wanted
  const block = boundsOf([...layoutOf(fragment, estimatedSizeOf).rects.values()])
  const at = ({ x, y }: Position): Rect => ({ left: block.left + x, top: block.top + y, right: block.right + x, bottom: block.bottom + y })
  const others = [...layoutOf(script, sizeOf).rects].map(([id, rect]) => {
    const section = sectionOf(script, id)
    return { rect, holds: section !== undefined && !section.folded }
  })
  /** With some room around it, so that it does not touch what is beside it. */
  const roomy = ({ left, top, right, bottom }: Rect): Rect => ({
    left: left - sectionMargin,
    top: top - sectionMargin,
    right: right + sectionMargin,
    bottom: bottom + sectionMargin,
  })
  const isClear = (offset: Position) =>
    others.every(({ rect, holds }) => !overlaps(rect, roomy(at(offset))) || (holds && contains(rect, at(offset))))
  // The nearest clear place is the wanted one, or beside something, along each axis.
  const xs = [wanted.x, ...others.flatMap(({ rect }) => [rect.right + sectionMargin - block.left, rect.left - sectionMargin - block.right])]
  const ys = [wanted.y, ...others.flatMap(({ rect }) => [rect.bottom + sectionMargin - block.top, rect.top - sectionMargin - block.bottom])]
  const away = ({ x, y }: Position) => Math.hypot(x - wanted.x, y - wanted.y)
  const nearest = xs.flatMap((x) => ys.map((y) => ({ x, y }))).sort((a, b) => away(a) - away(b))
  return nearest.find(isClear) ?? wanted
}
