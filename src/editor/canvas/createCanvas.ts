import { createRoot } from 'react-dom/client'
import { ClassicPreset, NodeEditor, type GetSchemes } from 'rete'
import { AreaExtensions, AreaPlugin } from 'rete-area-plugin'
import { ClassicFlow, ConnectionPlugin, type SocketData } from 'rete-connection-plugin'
import { MinimapPlugin, type MinimapExtra } from 'rete-minimap-plugin'
import { Presets as ReactPresets, ReactPlugin, type ReactArea2D } from 'rete-react-plugin'
import {
  canConnect,
  connect,
  copyNodes,
  definitionOf,
  disconnect,
  fieldsOf,
  moveNode,
  moveWire,
  outputsOf,
  pasteNodes,
  removeNode,
  sameWire,
  VALUE,
  wiredValueKind,
  type NodeType,
  type Position,
  type Script,
  type ScriptFragment,
  type ScriptNode,
  type ValueKind,
  type Wire,
} from '../../script'
import type { Problem } from '../../analyser/problems'
import type { ScriptStore } from '../store'
import { FieldControl, FieldControlView, ValueSocketView } from './fields'
import { MoveWireFlow } from './moveWireFlow'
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
 * What is selected is the canvas's own, and never part of the Script.
 *
 * Rete therefore never holds anything the Script does not, and anything that
 * replaces the Script (opening a file, undo, redo, paste) needs no canvas code
 * beyond the shortcut that asks for it.
 */

class CanvasNode extends ClassicPreset.Node {
  /** The type of the Script Node this was built for. */
  scriptType?: NodeType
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

export function createCanvas(container: HTMLElement, store: ScriptStore): Canvas {
  const editor = new NodeEditor<Schemes>()
  const area = new AreaPlugin<Schemes, AreaExtra>(container)
  const connection = new ConnectionPlugin<Schemes, AreaExtra>()
  const render = new ReactPlugin<Schemes, AreaExtra>({ createRoot })
  // The minimap shows the whole Script; dragging its viewport, or double-clicking it, moves the canvas.
  const minimap: Minimap = new MinimapPlugin({ boundViewport: true })

  render.addPreset(
    ReactPresets.classic.setup({
      customize: {
        control: (data) => (data.payload instanceof FieldControl ? FieldControlView : null),
        connection: () => WireView,
        socket: (data) => (data.payload === flowSocket ? ReactPresets.classic.Socket : ValueSocketView),
      },
    }),
  )
  render.addPreset(ReactPresets.minimap.setup({ size: 180 }))
  // Dragging from an input takes off a wire that is there; any other drag draws a new wire.
  connection.addPreset((socket) => {
    const wire = wireToTakeFrom(socket)
    return wire
      ? new MoveWireFlow(wire, { lift: () => liftWire(wire), drop: (to) => dropWire(wire, to) })
      : new ClassicFlow()
  })

  editor.use(area)
  area.use(connection)
  area.use(render)
  area.use(minimap as never)
  const refreshMinimap = showMeasuredNodes(minimap, editor, area)

  const selector = AreaExtensions.selector()
  const selectable = AreaExtensions.selectableNodes(area, selector, {
    accumulating: AreaExtensions.accumulateOnCtrl(),
  })
  AreaExtensions.simpleNodesOrder(area)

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

  area.addPipe((context) => {
    if (!reconciling && context.type === 'nodedragged') {
      // Dragging one of several selected Nodes moves them all.
      store.update((script) =>
        script.nodes.reduce((moved, node) => {
          const view = area.nodeViews.get(node.id)
          return view ? moveNode(moved, node.id, { x: view.position.x, y: view.position.y }) : moved
        }, script),
      )
    }
    return context
  })

  const selectedNodeIds = () =>
    [...selector.entities.values()].filter((e) => e.label === 'node').map((e) => e.id)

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

  /** The wire that dragging from this socket takes off: the selected one if it ends here, else the first. */
  function wireToTakeFrom(socket: SocketData): Wire | undefined {
    if (socket.side !== 'input') return undefined
    const wires = store
      .get()
      .wires.filter((wire) => wire.to.nodeId === socket.nodeId && wire.to.input === socket.key)
    return wires.find((wire) => isWire(selectedWire, wire)) ?? wires[0]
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
    const { target } = pressed
    const clicked = editor
      .getConnections()
      .find((existing) => target instanceof Node && area.connectionViews.get(existing.id)?.element.contains(target))
    selectWire(clicked ? wireOf(clicked) : null)
  }
  container.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)

  area.addPipe((context) => {
    if (context.type === 'nodepicked') selectWire(null)
    return context
  })

  /** Removes the selected wire, or the selected Nodes, from the Script (Start stays). */
  function deleteSelection() {
    const wire = selectedWire
    if (wire) {
      store.update((script) => disconnect(script, wire))
      return
    }
    const selected = selectedNodeIds()
    store.update((script) => selected.reduce(removeNode, script))
  }

  /** What was last copied. It is plain Script data, so it outlives the Nodes it was copied from. */
  let copied: ScriptFragment = { nodes: [], wires: [] }
  /** How many times `copied` has been pasted, so each paste lands clear of the last. */
  let pastes = 0

  /** Remembers the selected Nodes, with the wires between them, for pasting (Start is left out). */
  function copySelection() {
    const fragment = copyNodes(store.get(), selectedNodeIds())
    // Copying with nothing to copy (nothing selected, or only Start) keeps what was copied before.
    if (fragment.nodes.length === 0) return
    copied = fragment
    pastes = 0
  }

  /** Adds what was last copied to the Script as new Nodes, and selects them. */
  function paste() {
    const before = new Set(store.get().nodes.map((node) => node.id))
    const step = (pastes + 1) * 40
    store.update((script) => pasteNodes(script, copied, { x: step, y: step }))
    const pasted = store
      .get()
      .nodes.filter((node) => !before.has(node.id))
      .map((node) => node.id)
    if (pasted.length === 0) return
    pastes += 1
    // Once the canvas shows the new Nodes, select them, so they can be dragged into place or pasted over.
    queue = queue.then(async () => {
      if (destroyed) return
      selectWire(null)
      await selector.unselectAll()
      for (const id of pasted) {
        if (editor.getNode(id)) await selectable.select(id, true)
      }
    })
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
        copySelection()
      } else if (!inField && key === 'v') {
        paste()
      }
      return
    }
    if (event.key === 'Escape') {
      selectWire(null)
      void selector.unselectAll()
      return
    }
    if (event.key !== 'Delete' && event.key !== 'Backspace') return
    if (inField) return
    deleteSelection()
  }
  window.addEventListener('keydown', onKeyDown)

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
          await editor.removeNode(existing.id)
        }
      }
      for (const node of script.nodes) {
        const existing = editor.getNode(node.id)
        if (!existing) await editor.addNode(buildNode(node, script, store))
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
    })
    // Nodes and wires added just now have their elements only from here on.
    applyProblemMarks()
    if (!store.get().wires.some((wire) => isWire(selectedWire, wire))) selectedWire = null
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
    },
    destroy() {
      destroyed = true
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
  showFields(canvasNode, node, script, store)
  return canvasNode
}

/**
 * Gives a Rete Node the fields its Script Node shows (`fieldsOf`), in catalog
 * order, and says whether that changed anything. Most fields are always
 * shown; a Set's easing comes and goes with its duration.
 */
function showFields(canvasNode: CanvasNode, node: ScriptNode, script: Script, store: ScriptStore): boolean {
  const definition = definitionOf(node.type)
  const shown = fieldsOf(script, node)
  let changed = false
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
 * Makes the minimap draw each Node at the size it has on the canvas, and
 * returns a function that redraws the minimap.
 *
 * The minimap plugin reads `width` and `height` from the Node, but Rete's Node
 * component also draws the Node at that size if it is set, which would stop a
 * Node growing with its fields. So the Nodes carry no size and the plugin's
 * (private) `getNodesRect` and `render` are reached into here instead. If a
 * later version of the plugin renames them, this function is the one place to fix.
 */
function showMeasuredNodes(
  minimap: Minimap,
  editor: NodeEditor<Schemes>,
  area: AreaPlugin<Schemes, AreaExtra>,
): () => void {
  const internals = minimap as unknown as {
    getNodesRect(): { left: number; top: number; width: number; height: number }[]
    render(): void
  }
  internals.getNodesRect = () =>
    editor.getNodes().flatMap((node) => {
      const view = area.nodeViews.get(node.id)
      if (!view) return []
      // Before a Node is first laid out it has no size; Rete's usual Node is about this big.
      const width = view.element.offsetWidth || 180
      const height = view.element.offsetHeight || 120
      return [{ left: view.position.x, top: view.position.y, width, height }]
    })
  return () => internals.render()
}

function wireOf(c: { source: string; sourceOutput: PropertyKey; target: string; targetInput: PropertyKey }): Wire {
  return {
    from: { nodeId: c.source, output: String(c.sourceOutput) },
    to: { nodeId: c.target, input: String(c.targetInput) },
  }
}
