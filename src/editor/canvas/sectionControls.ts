import { createElement, type PointerEvent as ReactPointerEvent } from 'react'
import { createRoot } from 'react-dom/client'
import type { Problem } from '../../analyser/problems'
import {
  foldSection,
  hiddenIn,
  joining,
  moveItems,
  renameSection,
  resizeSection,
  sectionOf,
  sectionsOf,
  unfoldSection,
  type Position,
  type Script,
  type SectionEdge,
  type SizeOf,
} from '../../script'
import type { ScriptStore } from '../store'
import { SectionsView, type SectionsViewProps } from './SectionsView'

/**
 * The Sections on the canvas: draws them, and turns what the artist does to
 * them into Script model operations. Rete knows nothing of Sections, so
 * selecting and dragging them is done here.
 *
 * During a drag the store keeps the Script as it was. What the drag would make
 * of it is worked out by the same operation as the edit at its end, and only
 * shown (`preview`).
 */

export interface SectionControls {
  /** The Script as the canvas shows it: the store's, or what a drag would make of it. */
  shown(): Script
  selected(): string[]
  /** Selects these Sections and no other. Nodes are left as they are. */
  select(ids: string[]): void
  /** Shows the Script of the store, and gives up a drag that began with another. */
  refresh(): void
  /** Shows what a drag, of Nodes and Sections together, would make of the Script. */
  preview(script: Script): void
  /** Lets the artist type the name of a Section. */
  startNaming(id: string): void
  toggle(id: string): void
  markProblems(problems: Problem[]): void
  /** Keeps the edges as easy to point at however far the canvas is zoomed out. */
  zoomed(zoom: number): void
  destroy(): void
}

/** How far the pointer moves, in pixels, before a press is a drag. */
const dragThreshold = 4

export function createSectionControls(
  layer: HTMLElement,
  store: ScriptStore,
  canvas: {
    sizeOf: SizeOf
    zoom(): number
    selectedNodeIds(): string[]
    /** Selects no Node, unless `keepNodes`, and no wire. */
    clearSelection(keepNodes: boolean): void
    /** Shows the rest of the canvas as this Script has it. `joins` are the Nodes that would join a Section. */
    show(script: Script, joins: ReadonlySet<string>): void
  },
): SectionControls {
  const root = createRoot(layer)
  let shown = store.get()
  let selected = new Set<string>()
  let lit: ReadonlySet<string> = new Set()
  let naming: string | null = null
  let problems: Problem[] = []
  /** Stops following the drag under way, if there is one. */
  let endDrag: (() => void) | null = null
  /** The Script the drag under way began with. */
  let draggedFrom: Script | null = null

  function render() {
    const hidden = hiddenIn(shown)
    const nodeIds = new Set(shown.nodes.map(({ id }) => id))
    const sections = sectionsOf(shown).filter(({ id }) => !hidden.has(id))
    const folded = sections.filter((section) => section.folded)
    const props: SectionsViewProps = {
      sections,
      counts: new Map(folded.map(({ id, folded }) => [id, folded!.hides.filter((item) => nodeIds.has(item)).length])),
      selected,
      lit,
      marks: new Map(folded.flatMap(({ id, folded }) => markOf(folded!.hides).map((mark) => [id, mark] as const))),
      naming,
      on: { press, toggle, startNaming, name },
    }
    root.render(createElement(SectionsView, props))
  }

  /** The mark for the problems of these Nodes, or none. An error outranks a warning. */
  function markOf(nodeIds: string[]) {
    const own = problems.filter(
      ({ nodeId, relatedNodeIds }) =>
        (nodeId !== undefined && nodeIds.includes(nodeId)) || relatedNodeIds?.some((id) => nodeIds.includes(id)),
    )
    if (own.length === 0) return []
    const severity = own.some((problem) => problem.severity === 'error') ? ('error' as const) : ('warning' as const)
    return [{ severity, messages: [...new Set(own.map(({ message }) => message))] }]
  }

  function show(script: Script, joins: { items: string[]; into: string[] }) {
    shown = script
    lit = new Set(joins.into)
    canvas.show(script, new Set(joins.items))
    render()
  }

  const preview = (script: Script) => show(script, joining(store.get(), script, canvas.sizeOf))

  function select(ids: string[]) {
    selected = new Set(ids)
    render()
  }

  function press(event: ReactPointerEvent, id: string, grip: 'move' | SectionEdge) {
    if (event.button !== 0) return
    // The canvas would move, and clear the selection.
    event.stopPropagation()
    endDrag?.()
    const wasSelected = selected.has(id)
    const adding = event.ctrlKey || event.metaKey
    if (!wasSelected) {
      canvas.clearSelection(adding)
      select(adding ? [...selected, id] : [id])
    }

    const before = store.get()
    draggedFrom = before
    const from = { x: event.clientX, y: event.clientY }
    const ids = grip === 'move' ? [...selected, ...canvas.selectedNodeIds()] : [id]
    let dragged: Script | null = null

    const onMove = (move: PointerEvent) => {
      const by = { x: move.clientX - from.x, y: move.clientY - from.y }
      if (!dragged && Math.hypot(by.x, by.y) < dragThreshold) return
      const onCanvas: Position = { x: Math.round(by.x / canvas.zoom()), y: Math.round(by.y / canvas.zoom()) }
      dragged =
        grip === 'move' ? moveItems(before, ids, onCanvas, canvas.sizeOf) : resizeSection(before, id, grip, onCanvas)
      preview(dragged)
    }
    const onUp = () => {
      const result = dragged
      endDrag?.()
      if (result && result !== before) store.update(() => result)
      else refresh()
      // A click on one of several selects it alone.
      if (!result && wasSelected && !adding) {
        canvas.clearSelection(false)
        select([id])
      }
    }
    const onCancel = () => {
      endDrag?.()
      refresh()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    endDrag = () => {
      endDrag = null
      draggedFrom = null
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
  }

  function refresh() {
    // The canvas may only now have caught up with the edit before the drag.
    if (draggedFrom === store.get()) return
    endDrag?.()
    const script = store.get()
    const hidden = hiddenIn(script)
    const inSight = (id: string) => !hidden.has(id) && sectionOf(script, id) !== undefined
    selected = new Set([...selected].filter(inSight))
    if (naming !== null && !inSight(naming)) naming = null
    show(script, { items: [], into: [] })
  }

  function toggle(id: string) {
    store.update((script) =>
      sectionOf(script, id)?.folded ? unfoldSection(script, id, canvas.sizeOf) : foldSection(script, id, canvas.sizeOf),
    )
  }

  function startNaming(id: string) {
    naming = id
    render()
  }

  function name(id: string, typed: string | null) {
    naming = null
    render()
    if (typed !== null) store.update((script) => renameSection(script, id, typed))
  }

  return {
    shown: () => shown,
    selected: () => [...selected],
    select,
    refresh,
    preview,
    startNaming,
    toggle,
    markProblems(next) {
      problems = next
      render()
    },
    zoomed(zoom) {
      layer.style.setProperty('--edge', `${8 * Math.max(1, 1 / zoom)}px`)
    },
    destroy() {
      endDrag?.()
      // React does not allow this while it is rendering, as it is when the canvas is taken away.
      setTimeout(() => root.unmount())
    },
  }
}
