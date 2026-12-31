import type { NodeId } from 'rete'
import { DOMSocketPosition } from 'rete-render-utils'
import { foldedSize, hiddenIn, sectionBarHeight, sectionsOf, type Position, type Script, type Section } from '../../script'

/** The folded Section to be seen that each hidden Node is in: the outermost. */
export function boxesOf(script: Script): Map<string, Section> {
  const hidden = hiddenIn(script)
  const boxes = sectionsOf(script).filter((section) => section.folded && !hidden.has(section.id))
  return new Map(boxes.flatMap((box) => box.folded!.hides.map((id) => [id, box] as const)))
}

/**
 * Where wires begin and end: at the sockets, as Rete has it, but for a Node
 * hidden in a folded Section at the side of its box.
 */
export class WireEnds extends DOMSocketPosition<never, never> {
  private boxes: ReadonlyMap<string, Section> = new Map()

  listen(nodeId: NodeId, side: 'input' | 'output', key: string, change: (position: Position) => void): () => void {
    return super.listen(nodeId, side, key, (position) => {
      const box = this.boxes.get(nodeId)
      if (!box) return change(position)
      change({
        x: box.position.x + (side === 'input' ? 0 : foldedSize.width),
        y: box.position.y + (foldedSize.height + sectionBarHeight) / 2,
      })
    })
  }

  /** Redraws the wires of Nodes that are hidden in one of these boxes, or were before. */
  attachTo(boxes: ReadonlyMap<string, Section>) {
    const changed = new Set([...this.boxes.keys(), ...boxes.keys()])
    this.boxes = boxes
    for (const nodeId of changed) this.emitter.emit({ nodeId })
  }
}
