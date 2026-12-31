import { createRoot } from 'react-dom/client'
import { ClassicPreset, NodeEditor, type GetSchemes } from 'rete'
import { AreaExtensions, AreaPlugin } from 'rete-area-plugin'
import { ClassicFlow, ConnectionPlugin, createPseudoconnection, type SocketData } from 'rete-connection-plugin'
import { MinimapPlugin, type MinimapExtra } from 'rete-minimap-plugin'
import { Presets as ReactPresets, ReactPlugin, type ReactArea2D } from 'rete-react-plugin'
import {
  addNode,
  addSection,
  addWiredNode,
  canConnect,
  clearOffset,
  connect,
  copyNodes,
  definitionOf,
  deleteItems,
  deleteWithContents,
  disconnect,
  estimatedSizeOf,
  expandInPlace,
  fieldsOf,
  growAround,
  hiddenIn,
  isEffect,
  isEmptyFragment,
  layoutOf,
  moveItems,
  moveWire,
  nodeTypesFitting,
  offsetTo,
  outputsOf,
  pasteNodes,
  putInSection,
  recolorSection,
  removeSection,
  sameWire,
  sectionOf,
  sectionsOf,
  shownSize,
  VALUE,
  wiredValueKind,
  withContents,
  type LooseWire,
  type NodeType,
  type Position,
  type Script,
  type ScriptFragment,
  type ScriptNode,
  type Size,
  type SizeOf,
  type Target,
  type ValueKind,
  type Wire,
} from '../../script'
import type { Problem } from '../../analyser/problems'
import type { Menu, MenuEntry } from '../ContextMenu'
import type { ScriptStore } from '../store'
import { ControlView, CountControl, FieldControl, ValueSocketView } from './fields'
import { boxesOf, WireEnds } from './foldedWires'
import { addNodeMenu, emptyCanvasMenu, expandItem, nodeMenu, sectionMenu, wireMenu } from './menus'
import { MoveWireFlow } from './moveWireFlow'
import { createSectionControls } from './sectionControls'
import { WireView } from './WireView'

/**
 * The editor canvas: a thin Rete layer over the Script model.
 *
 * The Script in the store is the source of truth. The canvas does two things:
 *  - it turns what the artist does on it (wiring, dragging, deleting) into
 *    Script model operations on the store;
 *  - whenever the Script changes, for whatever reason, it changes Rete's
 *    Nodes and connections to match (`reconcile`).
 *
 * Sections are not Rete's: `sectionControls.ts` draws them in a layer of their
 * own and handles the pointer on them.
 *
 * What is selected is the canvas's own, and never part of the Script.
 *
 * Rete therefore never holds anything the Script does not, and anything that
 * replaces the Script (opening a file, undo, redo, paste) needs no canvas code
 * beyond the shortcut that asks for it.
 */

class CanvasNode extends ClassicPreset.Node {
  /** The type of the Script Node this was built for. */
  scriptType?: NodeType
  /** The number of rows in its lists, which moves the sockets below them. */
  rows?: number
}
class CanvasConnection extends ClassicPreset.Connection<CanvasNode, CanvasNode> {}
type Schemes = GetSchemes<CanvasNode, CanvasConnection>
type AreaExtra = ReactArea2D<Schemes> | MinimapExtra
/** The minimap plugin's types ask for Nodes that carry a size. Ours do not: see `showMeasuredNodes`. */
type Minimap = MinimapPlugin<GetSchemes<CanvasNode & { width: number; height: number }, CanvasConnection>>

export interface Canvas {
  /** A free spot near the middle of what the artist is looking at, in canvas coordinates. */
  placeForNewNode(): Position
  /** Marks the Nodes these problems belong to, and unmarks every other Node. */
  markProblems(problems: Problem[]): void
  destroy(): void
}

/** Control-flow wires all carry the same thing, so one socket type. */
const flowSocket = new ClassicPreset.Socket('flow')

/**
 * Data wires carry a number, and their sockets look unlike a control-flow
 * socket. What may be wired to what is decided by the Script model
 * (`canConnect`), not by the sockets.
 */
const valueSockets: Record<ValueKind, ClassicPreset.Socket> = {
  number: new ClassicPreset.Socket('number'),
}

/** How far the pointer may move, in pixels, between press and release for it to be a click. */
const clickTolerance = 4

/** How far above the point a wire was dropped the Node added there starts, so that the wire meets its side. */
const wireDropHeight = 40

/** `showMenu` shows the canvas's context menu, or takes it away when given `null`. */
export function createCanvas(
  container: HTMLElement,
  store: ScriptStore,
  showMenu: (menu: Menu | null) => void,
): Canvas {
  const editor = new NodeEditor<Schemes>()
  const area = new AreaPlugin<Schemes, AreaExtra>(container)
  const connection = new ConnectionPlugin<Schemes, AreaExtra>()
  const render = new ReactPlugin<Schemes, AreaExtra>({ createRoot })
  // The minimap shows the whole Script; dragging its viewport, or double-clicking it, moves the canvas.
  const minimap: Minimap = new MinimapPlugin({ boundViewport: true })

  const wireEnds = new WireEnds()

  render.addPreset(
    ReactPresets.classic.setup({
      socketPositionWatcher: wireEnds as never,
      customize: {
        control: () => ControlView,
        connection: () => WireView,
        socket: (data) => (data.payload === flowSocket ? ReactPresets.classic.Socket : ValueSocketView),
      },
    }),
  )
  render.addPreset(ReactPresets.minimap.setup({ size: 180 }))
  // Dragging from an input takes off a wire that is there; any other drag draws a new wire.
  connection.addPreset((socket) => {
    const wire = wireToTakeFrom(socket)
    // A wire from a folded Section is changed only once that is unfolded.
    if (wire && isFoldedAway(wire)) return undefined
    return wire
      ? new MoveWireFlow(wire, { lift: () => liftWire(wire), drop: (to) => dropWire(wire, to) })
      : new ClassicFlow()
  })

  editor.use(area)
  area.use(connection)
  area.use(render)
  area.use(minimap as never)
  const refreshMinimap = showMeasuredNodes(minimap, area, () => sections.shown())

  const selector = AreaExtensions.selector()
  const withCtrl = AreaExtensions.accumulateOnCtrl()
  /** Whether the Node being pressed is one of several things selected, which then stay selected so that they move together. */
  let pressedSelection = false
  const accumulating = { active: () => withCtrl.active() || pressedSelection, destroy: () => withCtrl.destroy() }
  const selectable = AreaExtensions.selectableNodes(area, selector, { accumulating })
  AreaExtensions.simpleNodesOrder(area)

  /** How large a Node is on the canvas, or will be about, before it is there. */
  const sizeOf: SizeOf = (node) => {
    const element = area.nodeViews.get(node.id)?.element
    return element?.offsetWidth ? { width: element.offsetWidth, height: element.offsetHeight } : estimatedSizeOf(node)
  }

  const sectionLayer = document.createElement('div')
  sectionLayer.className = 'sections'
  area.area.content.holder.appendChild(sectionLayer)
  const sections = createSectionControls(sectionLayer, store, {
    sizeOf,
    zoom: () => area.area.transform.k,
    selectedNodeIds: () => selectedNodeIds(),
    clearSelection(keepNodes) {
      selectWire(null)
      if (!keepNodes) void selector.unselectAll()
    },
    show: showLayout,
  })

  /** True while the canvas is being changed to match the Script, so those changes are not read back as edits. */
  let reconciling = false
  let destroyed = false

  // --- The artist's actions on the canvas become Script edits ---------------

  editor.addPipe((context) => {
    if (reconciling) return context
    switch (context.type) {
      case 'connectioncreate':
        // Returning nothing refuses the wire.
        return canConnect(store.get(), wireOf(context.data)) ? context : undefined
      case 'connectioncreated': {
        const wire = wireOf(context.data)
        store.update((script) => connect(script, wire))
        break
      }
    }
    return context
  })

  /** Notes, before Rete sees the press, whether it is on one of several things selected. */
  function onAnyPress(event: PointerEvent) {
    const ids = selectedIds()
    pressedSelection = event.button === 0 && ids.length > 1 && ids.includes(nodeIdAt(event.target) ?? '')
  }
  container.addEventListener('pointerdown', onAnyPress, true)

  /** The Node that Rete is dragging. */
  let draggedNode: string | null = null

  /** What the drag of a Node so far makes of the Script. Everything selected moves with it, and what is in the Sections. */
  function movedByDrag(script: Script, nodeId: string, to: Position): Script {
    const node = script.nodes.find(({ id }) => id === nodeId)
    if (!node) return script
    const by = { x: to.x - node.position.x, y: to.y - node.position.y }
    return moveItems(script, [...new Set([nodeId, ...selectedIds()])], by, sizeOf)
  }

  area.addPipe((context) => {
    if (context.type === 'nodepicked') draggedNode = context.data.id
    if (reconciling) return context
    if (context.type === 'nodetranslated' && context.data.id === draggedNode && sectionsOf(store.get()).length > 0) {
      sections.preview(movedByDrag(store.get(), draggedNode, context.data.position))
    }
    if (context.type === 'nodedragged') {
      const { id } = context.data
      const view = area.nodeViews.get(id)
      draggedNode = null
      const before = store.get()
      if (view) store.update((script) => movedByDrag(script, id, view.position))
      if (store.get() === before) {
        sections.refresh()
        // A click on one of several selects it alone.
        if (pressedSelection && !withCtrl.active()) {
          sections.select([])
          void selectable.select(id, false)
        }
      }
      pressedSelection = false
    }
    return context
  })

  /**
   * Shows the Nodes and wires where a Script has them: hidden in a folded
   * Section, or moved by the drag of a Section. The Nodes that Rete is dragging
   * itself, the one picked and those selected with it, are left to it.
   */
  function showLayout(script: Script, joins: ReadonlySet<string>) {
    const hidden = hiddenIn(script)
    const reteDrags = new Set(draggedNode === null ? [] : [draggedNode, ...selectedNodeIds()])
    // Rete moves all that is selected along with the Node picked last, even one moved from here.
    if (draggedNode === null) selector.release()
    for (const node of script.nodes) {
      const view = area.nodeViews.get(node.id)
      if (!view) continue
      view.element.toggleAttribute('data-hidden', hidden.has(node.id))
      view.element.toggleAttribute('data-joining', joins.has(node.id))
      const { x, y } = node.position
      if (!reteDrags.has(node.id) && (view.position.x !== x || view.position.y !== y)) void area.translate(node.id, { x, y })
    }
    const boxes = boxesOf(script)
    wireEnds.attachTo(boxes)
    for (const existing of editor.getConnections()) {
      const element = area.connectionViews.get(existing.id)?.element
      const [from, to] = [boxes.get(existing.source), boxes.get(existing.target)]
      element?.toggleAttribute('data-wire-hidden', from !== undefined && from === to)
      element?.toggleAttribute('data-wire-folded', from !== undefined || to !== undefined)
    }
    refreshMinimap()
  }

  const selectedNodeIds = () =>
    [...selector.entities.values()].filter((e) => e.label === 'node').map((e) => e.id)

  /** The Nodes and the Sections selected. */
  const selectedIds = () => [...selectedNodeIds(), ...sections.selected()]

  // --- Selecting a wire, and moving it ----------------------------------------

  /** The wire the artist clicked. A wire and Nodes are never selected together. */
  let selectedWire: Wire | null = null
  /** The wire being dragged off its input. It stays in the Script, hidden, until it is dropped. */
  let liftedWire: Wire | null = null

  const isWire = (marked: Wire | null, wire: Wire) => marked !== null && sameWire(marked, wire)

  /** Puts the marks on the wires' elements; `styles.css` draws them. */
  function applyWireMarks() {
    for (const existing of editor.getConnections()) {
      const element = area.connectionViews.get(existing.id)?.element
      if (!element) continue
      const wire = wireOf(existing)
      element.toggleAttribute('data-wire-selected', isWire(selectedWire, wire))
      element.toggleAttribute('data-wire-lifted', isWire(liftedWire, wire))
    }
  }

  /** Selects this wire instead of any other, or none. */
  function selectWire(wire: Wire | null) {
    selectedWire = wire
    applyWireMarks()
    if (!wire) return
    sections.select([])
    void selector.unselectAll()
    bringSelectedWireForward()
  }

  /** Draws the selected wire in front of the others, but behind every Node: wires come before Nodes in the page. */
  function bringSelectedWireForward() {
    const selected = editor.getConnections().find((existing) => isWire(selectedWire, wireOf(existing)))
    const element = selected && area.connectionViews.get(selected.id)?.element
    const nodeElements = new Set<Element>([...area.nodeViews.values()].map((nodeView) => nodeView.element))
    const { holder } = area.area.content
    const firstNode = [...holder.children].find((child) => nodeElements.has(child))
    if (element && firstNode && element.nextSibling !== firstNode) area.area.content.reorder(element, firstNode)
  }

  /** Whether a wire goes into or out of a folded Section, or is inside one. It can then not be changed. */
  function isFoldedAway({ from, to }: Wire): boolean {
    const hidden = hiddenIn(store.get())
    return hidden.has(from.nodeId) || hidden.has(to.nodeId)
  }

  /** The wire that dragging from this socket takes off: the selected one if it ends here, else the first that can be changed. */
  function wireToTakeFrom(socket: SocketData): Wire | undefined {
    if (socket.side !== 'input') return undefined
    const wires = store
      .get()
      .wires.filter((wire) => wire.to.nodeId === socket.nodeId && wire.to.input === socket.key)
    return wires.find((wire) => isWire(selectedWire, wire)) ?? wires.find((wire) => !isFoldedAway(wire)) ?? wires[0]
  }

  function liftWire(wire: Wire) {
    liftedWire = wire
    applyWireMarks()
  }

  /**
   * Ends the drag of a wire, as one edit: it moves to the input it was dropped
   * on, or is disconnected if it cannot go there. Dropped back where it was,
   * nothing changes.
   */
  function dropWire(wire: Wire, to: Wire['to'] | null) {
    liftedWire = null
    const moved = to && { from: wire.from, to }
    if (!isWire(moved, wire)) {
      const before = store.get()
      if (to) store.update((script) => moveWire(script, wire, to))
      if (store.get() === before) store.update((script) => disconnect(script, wire))
      // The selection goes with a wire that moved. `reconcile` clears that of one that has gone.
      else if (isWire(selectedWire, wire)) selectedWire = moved
    }
    applyWireMarks()
  }

  /** Where the canvas was pressed, off any Node or socket (they keep their presses to themselves). */
  let press: { x: number; y: number; target: EventTarget | null } | null = null

  function onPointerDown(event: PointerEvent) {
    press = event.button === 0 ? { x: event.clientX, y: event.clientY, target: event.target } : null
  }

  /** A press that moves pans the canvas, and is no click even if it comes back to where it began. */
  function onPointerMove(event: PointerEvent) {
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > clickTolerance) press = null
  }

  /** A press that did not move is a click: it selects the wire under it, or nothing. */
  function onPointerUp() {
    const pressed = press
    press = null
    if (!pressed) return
    sections.select([])
    selectWire(wireAt(pressed.target))
  }

  /** The wire this element is part of. */
  function wireAt(target: EventTarget | null): Wire | null {
    const found = editor
      .getConnections()
      .find((existing) => target instanceof Node && area.connectionViews.get(existing.id)?.element.contains(target))
    return found ? wireOf(found) : null
  }

  /** The id of the Node this element is part of. */
  function nodeIdAt(target: EventTarget | null): string | undefined {
    return [...area.nodeViews].find(([, view]) => target instanceof Node && view.element.contains(target))?.[0]
  }

  container.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)

  area.addPipe((context) => {
    if (context.type === 'nodepicked') {
      selectWire(null)
      if (!accumulating.active()) sections.select([])
    }
    return context
  })

  /** Removes the selected wire, or the selected Nodes and Sections, from the Script (Start stays). */
  function deleteSelection() {
    if (selectedWire) deleteWire(selectedWire)
    else remove(selectedIds())
  }

  function deleteWire(wire: Wire) {
    store.update((script) => disconnect(script, wire))
  }

  function remove(ids: string[]) {
    store.update((script) => deleteItems(script, ids, sizeOf))
  }

  /** What was last copied. It is plain Script data, so it outlives the Nodes it was copied from. */
  let copied: ScriptFragment = { nodes: [], wires: [] }
  /** How many times `copied` has been pasted, so each paste lands clear of the last. */
  let pastes = 0

  /** These Nodes and Sections with all that is in the Sections, as a fragment (Start is left out). */
  const fragmentOf = (ids: string[]) => copyNodes(store.get(), withContents(store.get(), ids, sizeOf))

  /** Remembers these Nodes and Sections, with the wires between them, for pasting. */
  function copy(ids: string[]) {
    const fragment = fragmentOf(ids)
    // Copying with nothing to copy (no Nodes, or only Start) keeps what was copied before.
    if (isEmptyFragment(fragment)) return
    copied = fragment
    pastes = 0
  }

  /** Copies these Nodes and Sections and removes them, with all that is in the Sections. Start stays, as it does when deleted. */
  function cut(ids: string[]) {
    copy(ids)
    store.update((script) => deleteWithContents(script, ids, sizeOf))
  }

  /** Pastes this far from where it was copied, or as near to it as a Section takes nothing in. */
  function pasteAt(offset: Position): boolean {
    return addAndSelect((script) => pasteNodes(script, copied, clearOffset(script, copied, offset, sizeOf)))
  }

  /** Pastes a little to the side of what was copied, or of the last paste. */
  function paste() {
    if (isEmptyFragment(copied)) return
    const step = (pastes + 1) * 40
    if (pasteAt({ x: step, y: step })) pastes += 1
  }

  /** Makes an edit that adds one Section, selects it, and has the artist name it. */
  function addAndName(edit: (script: Script) => Script) {
    const before = new Set(sectionsOf(store.get()).map(({ id }) => id))
    store.update(edit)
    const added = sectionsOf(store.get()).find(({ id }) => !before.has(id))
    if (!added) return
    selectWire(null)
    void selector.unselectAll()
    sections.select([added.id])
    sections.startNaming(added.id)
  }

  const putTogether = (ids: string[]) => addAndName((script) => putInSection(script, ids, sizeOf))

  /** Makes an edit that adds Nodes or Sections, selects those that are new, and says whether there were any. */
  function addAndSelect(edit: (script: Script) => Script): boolean {
    const before = store.get()
    const old = new Set([...before.nodes, ...sectionsOf(before)].map(({ id }) => id))
    store.update(edit)
    const script = store.get()
    const added = [...script.nodes, ...sectionsOf(script)].map(({ id }) => id).filter((id) => !old.has(id))
    if (added.length === 0) return false
    // What came in a new Section goes where that goes, so only the Section is selected. Hidden ones have no parent here.
    // The new Nodes are not on the canvas yet, so they are told by their corners alone.
    const { parents } = layoutOf(script, () => ({ width: 0, height: 0 }))
    const outermost = added.filter((id) => parents.has(id) && !added.includes(parents.get(id) ?? ''))
    // Once the canvas shows the new Nodes, select them, so they can be dragged into place together.
    queue = queue.then(async () => {
      if (destroyed) return
      selectWire(null)
      await selector.unselectAll()
      sections.select(outermost.filter((id) => sectionOf(store.get(), id)))
      for (const id of outermost) {
        if (editor.getNode(id)) await selectable.select(id, true)
      }
    })
    return true
  }

  function onKeyDown(event: KeyboardEvent) {
    const target = event.target
    const inField =
      target instanceof HTMLElement && target.closest('input, select, textarea, [contenteditable]') !== null
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      const key = event.key.toLowerCase()
      // Undo and redo act on the Script wherever the focus is: a field's value lives in the Script too.
      if (key === 'z' || key === 'y') {
        event.preventDefault()
        if (key === 'y' || event.shiftKey) store.redo()
        else store.undo()
      } else if (!inField && key === 'c') {
        copy(selectedIds())
      } else if (!inField && key === 'x') {
        cut(selectedIds())
      } else if (!inField && key === 'v') {
        paste()
      }
      return
    }
    if (event.key === 'Escape') {
      selectWire(null)
      sections.select([])
      void selector.unselectAll()
      return
    }
    if (event.key === 'F2' && !inField) {
      const [only, ...others] = selectedIds()
      if (only !== undefined && others.length === 0 && sectionOf(store.get(), only)) sections.startNaming(only)
      return
    }
    if (event.key !== 'Delete' && event.key !== 'Backspace') return
    if (inField) return
    deleteSelection()
  }
  window.addEventListener('keydown', onKeyDown)

  // --- The context menu --------------------------------------------------------

  let menuOpen = false
  /** The loose wire, drawn from its socket to where it was dropped while the artist picks a Node for it. */
  const droppedWire = createPseudoconnection({ isPseudo: true })

  function openMenu(at: Menu['at'], entries: MenuEntry[]) {
    closeMenu()
    menuOpen = true
    showMenu({ at, entries, close: closeMenu })
  }

  /** Takes the menu away, and the loose wire it was opened for. */
  function closeMenu() {
    if (!menuOpen) return
    menuOpen = false
    if (droppedWire.isMounted()) droppedWire.unmount(area)
    showMenu(null)
  }

  /** A point of the window, in canvas coordinates. */
  function onCanvas(at: Menu['at']): Position {
    const { x, y, k } = area.area.transform
    const { left, top } = container.getBoundingClientRect()
    return { x: Math.round((at.x - left - x) / k), y: Math.round((at.y - top - y) / k) }
  }

  /** The browser's own menu stays where there is text to copy and paste, and on the minimap. */
  const keepsBrowserMenu = (target: Element) =>
    target.closest('input:not([type="checkbox"]), textarea, [data-testid="minimap"]') !== null

  function onContextMenu(event: MouseEvent) {
    const { target } = event
    if (!(target instanceof Element) || keepsBrowserMenu(target)) return
    event.preventDefault()
    // The other button is down: something is being dragged.
    if (event.buttons & 1) return
    const at = { x: event.clientX, y: event.clientY }
    const nodeId = nodeIdAt(target)
    const wire = wireAt(target)
    const section = sectionOf(store.get(), target.closest('[data-section]')?.getAttribute('data-section') ?? '')
    const onSelection = { cut, copy, remove, putInSection: putTogether }
    if (section) {
      if (!sections.selected().includes(section.id)) {
        selectWire(null)
        void selector.unselectAll()
        sections.select([section.id])
      }
      openMenu(
        at,
        sectionMenu(section, selectedIds(), {
          ...onSelection,
          rename: () => sections.startNaming(section.id),
          toggle: () => sections.toggle(section.id),
          recolor: (color) => store.update((script) => recolorSection(script, section.id, color)),
          removeWithContents: () => store.update((script) => deleteWithContents(script, [section.id], sizeOf)),
          removeAlone: () => store.update((script) => removeSection(script, section.id, sizeOf)),
        }),
      )
    } else if (nodeId !== undefined) {
      // The menu acts on what is selected, so a Node that is not becomes the only one that is.
      let ids = selectedIds()
      if (!ids.includes(nodeId)) {
        ids = [nodeId]
        selectWire(null)
        sections.select([])
        void selectable.select(nodeId, false)
      }
      const nothingToDo = isEmptyFragment(fragmentOf(ids))
      const expand = expandItem(store.get(), nodeId, ids, (id) => addAndSelect((script) => expandInPlace(script, id, sizeOf)))
      openMenu(at, nodeMenu(ids, nothingToDo, onSelection, expand))
    } else if (wire) {
      selectWire(wire)
      openMenu(at, wireMenu(wire, deleteWire))
    } else {
      const place = onCanvas(at)
      openMenu(
        at,
        emptyCanvasMenu(!isEmptyFragment(copied), {
          paste: () => pasteAt(offsetTo(copied, place)),
          addSection: () => addAndName((script) => addSection(script, place)),
          add: (type) => store.update((script) => addNode(script, type, place)),
        }),
      )
    }
  }

  /** Keeps a press of the right button from Rete, which would clear the selection or pick up a wire. */
  function onRightPress(event: PointerEvent) {
    if (event.button === 2) event.stopPropagation()
  }
  container.addEventListener('pointerdown', onRightPress, true)
  container.addEventListener('contextmenu', onContextMenu)

  // The menu belongs to a place on the canvas and to the Script as it was when it opened.
  const unsubscribeMenu = store.subscribe(closeMenu)
  area.addPipe((context) => {
    if (context.type === 'translated' || context.type === 'zoomed') closeMenu()
    if (context.type === 'zoomed') sections.zoomed(area.area.transform.k)
    return context
  })

  // --- Dropping a new wire on empty canvas offers the Nodes that fit it --------

  /** Where the pointer was last let go: Rete does not say where a wire was dropped. */
  let released: Menu['at'] = { x: 0, y: 0 }
  /** Whether the button now held went down on a socket. */
  let pressOnSocket = false
  /** Whether the last release ended a drag from a socket or a click on the canvas, and not a move of the canvas. */
  let wirePlaced = false
  const onRelease = (event: PointerEvent) => {
    released = { x: event.clientX, y: event.clientY }
    // This comes before `onPointerUp`, which forgets the press.
    wirePlaced = pressOnSocket || press !== null
    pressOnSocket = false
  }
  window.addEventListener('pointerup', onRelease, true)

  connection.addPipe((context) => {
    // Only new wires come this way: one taken off its input has a flow of its own (`MoveWireFlow`).
    if (context.type === 'connectionpick') pressOnSocket = true
    // A wire also follows the pointer after a mere click on a socket, until the next click.
    if (context.type === 'connectiondrop' && !context.data.created && wirePlaced) {
      offerNodesFor(context.data.initial, released)
    }
    return context
  })

  function offerNodesFor(socket: SocketData, at: Menu['at']) {
    const under = document.elementFromPoint(at.x, at.y)
    if (!under || !container.contains(under) || nodeIdAt(under) !== undefined || keepsBrowserMenu(under)) return
    const { nodeId, key } = socket
    const forwards = socket.side === 'output'
    const loose: LooseWire = forwards ? { from: { nodeId, output: key } } : { to: { nodeId, input: key } }
    const end = onCanvas(at)
    // The new Node's inputs are on its left and its outputs on its right. It will be about as wide as this one.
    const width = area.nodeViews.get(nodeId)?.element.offsetWidth ?? 0
    const place = { x: forwards ? end.x : end.x - width, y: end.y - wireDropHeight }
    const fitting = nodeTypesFitting(store.get(), loose)
    openMenu(
      at,
      addNodeMenu(
        (type) => fitting.includes(type),
        (type) => store.update((script) => addWiredNode(script, type, place, loose)),
      ),
    )
    droppedWire.mount(area)
    droppedWire.render(area, end, socket)
  }

  // --- Nodes with problems are marked ----------------------------------------

  let problems: Problem[] = []

  /** Puts the marks on the Nodes' elements; `styles.css` draws them. An error outranks a warning. */
  function applyProblemMarks() {
    for (const [nodeId, view] of area.nodeViews) {
      const own = problems.filter(
        (problem) => problem.nodeId === nodeId || problem.relatedNodeIds?.includes(nodeId),
      )
      if (own.length === 0) {
        delete view.element.dataset.problem
        view.element.removeAttribute('title')
        continue
      }
      view.element.dataset.problem = own.some((problem) => problem.severity === 'error') ? 'error' : 'warning'
      view.element.title = own.map((problem) => problem.message).join('\n')
    }
  }

  // --- A Section grows with the Nodes in it ------------------------------------

  /** The size of each Node when it was last looked at, and the Script it had it in. */
  const measured = new Map<string, Size>()
  let measuredIn = store.get()

  /**
   * Looks at the size of every Node. One that grew by an edit of its fields
   * stays in its Section, which grows with it as part of that edit. The sizes
   * of a Node that was moved, or whose Sections changed, say nothing of that.
   */
  function measure() {
    if (destroyed) return
    const script = store.get()
    const placeThen = new Map(measuredIn.nodes.map((node) => [node.id, node.position]))
    const sameSections = measuredIn.sections === script.sections
    const then = new Map(measured)
    measured.clear()
    measuredIn = script
    let grown = false
    for (const node of script.nodes) {
      const now = sizeOf(node)
      const before = then.get(node.id)
      if (!sameSections || !before || placeThen.get(node.id) !== node.position) then.set(node.id, now)
      else if (now.height > before.height || now.width > before.width) grown = true
      measured.set(node.id, now)
    }
    // After an undo nothing follows from an edit: the Script is as it was then, with all that followed.
    if (grown && !store.canRedo()) store.amend((s) => growAround(s, (node) => then.get(node.id) ?? sizeOf(node), sizeOf))
  }
  const nodeSizes = new ResizeObserver(measure)

  // --- The Script becomes what is on the canvas ------------------------------

  async function reconcile(script: Script) {
    if (destroyed) return
    reconciling = true
    try {
      // A Node on the canvas is stale if the Script no longer has it, or has a Node of
      // another type under its id, as happens when the whole Script is replaced (Open, New).
      const stale = new Set(
        editor
          .getNodes()
          .filter((existing) => !script.nodes.some((n) => n.id === existing.id && n.type === existing.scriptType))
          .map((existing) => existing.id),
      )
      for (const existing of editor.getConnections()) {
        if (
          stale.has(existing.source) ||
          stale.has(existing.target) ||
          !script.wires.some((wire) => sameWire(wire, wireOf(existing)))
        ) {
          await editor.removeConnection(existing.id)
        }
      }
      for (const existing of editor.getNodes()) {
        if (stale.has(existing.id)) {
          await selector.remove({ id: existing.id, label: 'node' })
          const element = area.nodeViews.get(existing.id)?.element
          if (element) nodeSizes.unobserve(element)
          await editor.removeNode(existing.id)
        }
      }
      // Or Rete would move all that is selected along with the Node picked last.
      selector.release()
      const hidden = hiddenIn(script)
      for (const node of script.nodes) {
        const existing = editor.getNode(node.id)
        if (hidden.has(node.id)) await selector.remove({ id: node.id, label: 'node' })
        if (!existing) {
          await editor.addNode(buildNode(node, script, store))
          const element = area.nodeViews.get(node.id)?.element
          if (element) nodeSizes.observe(element)
        }
        else {
          // Wires from an output that has gone were removed above, and wires from a new one are added below.
          const outputsChanged = showOutputs(existing, node)
          const fieldsChanged = showFields(existing, node, script, store)
          if (outputsChanged || fieldsChanged) await area.update('node', node.id)
        }
        const view = area.nodeViews.get(node.id)
        if (view && (view.position.x !== node.position.x || view.position.y !== node.position.y)) {
          await area.translate(node.id, node.position)
        }
      }
      const present = editor.getConnections().map(wireOf)
      for (const wire of script.wires) {
        if (present.some((p) => sameWire(p, wire))) continue
        const from = editor.getNode(wire.from.nodeId)
        const to = editor.getNode(wire.to.nodeId)
        if (!from || !to) continue
        await editor.addConnection(new CanvasConnection(from, wire.from.output as never, to, wire.to.input as never))
      }
    } finally {
      reconciling = false
    }
    // Nodes are measured for the minimap, so redraw it once they have been laid out.
    requestAnimationFrame(() => {
      if (!destroyed) refreshMinimap()
      // Nodes that only moved do not change size, so nothing else would note where they are now.
      measure()
    })
    // Nodes and wires added just now have their elements only from here on.
    if (store.get() === script) sections.refresh()
    applyProblemMarks()
    if (!store.get().wires.some((wire) => isWire(selectedWire, wire) && !isFoldedAway(wire))) selectedWire = null
    applyWireMarks()
    bringSelectedWireForward()
  }

  // Rete's changes are asynchronous, so reconciles run one after another, each against the latest Script.
  let queue: Promise<void> = Promise.resolve()
  const scheduleReconcile = () => {
    queue = queue.then(() => reconcile(store.get())).catch((error) => console.error(error))
  }
  const unsubscribe = store.subscribe(scheduleReconcile)
  scheduleReconcile()

  return {
    placeForNewNode() {
      const { x, y, k } = area.area.transform
      const centre = { x: (container.clientWidth / 2 - x) / k, y: (container.clientHeight / 2 - y) / k }
      // Step each new Node down and right a little so they do not stack exactly.
      const step = (store.get().nodes.length % 8) * 24
      return { x: Math.round(centre.x - 90 + step), y: Math.round(centre.y - 60 + step) }
    },
    markProblems(next) {
      problems = next
      applyProblemMarks()
      sections.markProblems(next)
    },
    destroy() {
      closeMenu()
      destroyed = true
      nodeSizes.disconnect()
      sections.destroy()
      unsubscribeMenu()
      container.removeEventListener('pointerdown', onAnyPress, true)
      container.removeEventListener('pointerdown', onRightPress, true)
      container.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('pointerup', onRelease, true)
      unsubscribe()
      window.removeEventListener('keydown', onKeyDown)
      container.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      area.destroy()
    },
  }
}

/** A Rete Node for a Script Node: ports and fields straight from the catalog. */
function buildNode(node: ScriptNode, script: Script, store: ScriptStore): CanvasNode {
  const definition = definitionOf(node.type)
  const canvasNode = new CanvasNode(definition.label)
  canvasNode.id = node.id
  canvasNode.scriptType = node.type
  for (const port of definition.inputs) {
    // Several Paths may arrive at one input.
    canvasNode.addInput(port.name, new ClassicPreset.Input(flowSocket, port.label, true))
  }
  showOutputs(canvasNode, node)
  if (definition.supplies) {
    // One Value Node can feed many fields.
    canvasNode.addOutput(VALUE, new ClassicPreset.Output(valueSockets[definition.supplies], undefined, true))
  }
  if (isEffect(node)) {
    const count = new CountControl(store, node.id)
    count.index = -1
    canvasNode.addControl('count', count)
  }
  showFields(canvasNode, node, script, store)
  return canvasNode
}

/**
 * Gives a Rete Node the fields its Script Node shows (`fieldsOf`), in catalog
 * order, and says whether that changed anything. Most fields are always
 * shown; a Set's easing comes and goes with its duration. A list of places
 * that grew or shrank counts as a change, since the sockets below it move.
 */
function showFields(canvasNode: CanvasNode, node: ScriptNode, script: Script, store: ScriptStore): boolean {
  const definition = definitionOf(node.type)
  const shown = fieldsOf(script, node)
  const rows = shown
    .filter((field) => field.kind === 'places')
    .reduce((total, { name }) => total + (node.fields as unknown as Record<string, Target[]>)[name]!.length, 0)
  let changed = canvasNode.rows !== rows
  canvasNode.rows = rows
  definition.fields.forEach((field, index) => {
    // A field a Value Node can be wired into is a Rete input (a socket beside the control); any other is a control.
    const accepts = wiredValueKind(field)
    const has = accepts ? canvasNode.hasInput(field.name) : canvasNode.hasControl(field.name)
    const wanted = shown.includes(field)
    if (has === wanted) return
    changed = true
    if (!wanted) {
      if (accepts) canvasNode.removeInput(field.name)
      else canvasNode.removeControl(field.name)
      return
    }
    const control = new FieldControl(store, node.id, field)
    if (!accepts) {
      control.index = index
      canvasNode.addControl(field.name, control)
      return
    }
    // The socket is named after the field. Rete is told it takes several wires so that it leaves
    // replacing the wire already there to the Script model. It sorts after the control-flow inputs.
    const input = new ClassicPreset.Input(valueSockets[accepts], undefined, true)
    input.index = definition.inputs.length + index
    input.addControl(control)
    canvasNode.addInput(field.name, input)
  })
  return changed
}

/**
 * Gives a Rete Node the control-flow outputs its Script Node has, in order,
 * and says whether that changed anything. The outputs of most Nodes never
 * change; those of a Random Choice follow its options.
 */
function showOutputs(canvasNode: CanvasNode, node: ScriptNode): boolean {
  if (definitionOf(node.type).supplies) return false
  const ports = outputsOf(node)
  let changed = false
  for (const name of Object.keys(canvasNode.outputs)) {
    if (ports.some((port) => port.name === name)) continue
    canvasNode.removeOutput(name)
    changed = true
  }
  ports.forEach((port, index) => {
    const output = canvasNode.outputs[port.name]
    if (!output) {
      // Several wires from one output start parallel Paths.
      const added = new ClassicPreset.Output(flowSocket, port.label, true)
      added.index = index
      canvasNode.addOutput(port.name, added)
      changed = true
    } else if (output.label !== port.label || output.index !== index) {
      output.label = port.label
      output.index = index
      changed = true
    }
  })
  return changed
}

/**
 * Makes the minimap draw each Node at the size it has on the canvas, and the
 * Sections before them, and returns a function that redraws the minimap.
 * `shown` is the Script as the canvas shows it.
 *
 * The minimap plugin reads `width` and `height` from the Node, but Rete's Node
 * component also draws the Node at that size if it is set, which would stop a
 * Node growing with its fields. So the Nodes carry no size and the plugin's
 * (private) `getNodesRect` and `render` are reached into here instead. If a
 * later version of the plugin renames them, this function is the one place to fix.
 */
function showMeasuredNodes(minimap: Minimap, area: AreaPlugin<Schemes, AreaExtra>, shown: () => Script): () => void {
  const internals = minimap as unknown as {
    getNodesRect(): { left: number; top: number; width: number; height: number }[]
    render(): void
  }
  internals.getNodesRect = () => {
    const script = shown()
    const hidden = hiddenIn(script)
    const inSight = ({ id }: { id: string }) => !hidden.has(id)
    // `SectionsView` colours the Sections by their order here.
    const sections = sectionsOf(script)
      .filter(inSight)
      .map((section) => ({ left: section.position.x, top: section.position.y, ...shownSize(section) }))
    const nodes = [...area.nodeViews].filter(([id]) => !hidden.has(id)).map(([, view]) => {
      // Before a Node is first laid out it has no size; Rete's usual Node is about this big.
      const width = view.element.offsetWidth || 180
      const height = view.element.offsetHeight || 120
      return { left: view.position.x, top: view.position.y, width, height }
    })
    return [...sections, ...nodes]
  }
  return () => internals.render()
}

function wireOf(c: { source: string; sourceOutput: PropertyKey; target: string; targetInput: PropertyKey }): Wire {
  return {
    from: { nodeId: c.source, output: String(c.sourceOutput) },
    to: { nodeId: c.target, input: String(c.targetInput) },
  }
}
