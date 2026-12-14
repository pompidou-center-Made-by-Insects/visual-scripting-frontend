import { createRoot } from 'react-dom/client'
import { ClassicPreset, NodeEditor, type GetSchemes } from 'rete'
import { AreaExtensions, AreaPlugin } from 'rete-area-plugin'
import { ConnectionPlugin, Presets as ConnectionPresets } from 'rete-connection-plugin'
import { Presets as ReactPresets, ReactPlugin, type ReactArea2D } from 'rete-react-plugin'
import {
  canConnect,
  connect,
  definitionOf,
  disconnect,
  moveNode,
  removeNode,
  sameWire,
  VALUE,
  wiredValueKind,
  type NodeType,
  type Position,
  type Script,
  type ScriptNode,
  type ValueKind,
  type Wire,
} from '../../script'
import type { Problem } from '../../analyser/problems'
import type { ScriptStore } from '../store'
import { FieldControl, FieldControlView, ValueSocketView } from './fields'

/**
 * The editor canvas: a thin Rete layer over the Script model.
 *
 * The Script in the store is the source of truth. The canvas does two things:
 *  - it turns what the artist does on it (wiring, dragging, deleting) into
 *    Script model operations on the store;
 *  - whenever the Script changes, for whatever reason, it changes Rete's
 *    Nodes and connections to match (`reconcile`).
 *
 * Rete therefore never holds anything the Script does not, and anything that
 * replaces the Script (opening a file, undo) needs no canvas code.
 */

class CanvasNode extends ClassicPreset.Node {
  /** The type of the Script Node this was built for. */
  scriptType?: NodeType
}
class CanvasConnection extends ClassicPreset.Connection<CanvasNode, CanvasNode> {}
type Schemes = GetSchemes<CanvasNode, CanvasConnection>
type AreaExtra = ReactArea2D<Schemes>

export interface Canvas {
  /** A free spot near the middle of what the artist is looking at, in canvas coordinates. */
  placeForNewNode(): Position
  /** Removes the selected Nodes from the Script (Start stays). */
  deleteSelection(): void
  /** Marks the Nodes these problems belong to, and unmarks every other Node. */
  markProblems(problems: Problem[]): void
  destroy(): void
}

/** Control-flow wires all carry the same thing, so one socket type. */
const flowSocket = new ClassicPreset.Socket('flow')

/**
 * Data wires carry a number or a Color, and their sockets look unlike a
 * control-flow socket. What may be wired to what is decided by the Script
 * model (`canConnect`), not by the sockets.
 */
const valueSockets: Record<ValueKind, ClassicPreset.Socket> = {
  number: new ClassicPreset.Socket('number'),
  color: new ClassicPreset.Socket('color'),
}

export function createCanvas(container: HTMLElement, store: ScriptStore): Canvas {
  const editor = new NodeEditor<Schemes>()
  const area = new AreaPlugin<Schemes, AreaExtra>(container)
  const connection = new ConnectionPlugin<Schemes, AreaExtra>()
  const render = new ReactPlugin<Schemes, AreaExtra>({ createRoot })

  render.addPreset(
    ReactPresets.classic.setup({
      customize: {
        control: (data) => (data.payload instanceof FieldControl ? FieldControlView : null),
        socket: (data) => (data.payload === flowSocket ? ReactPresets.classic.Socket : ValueSocketView),
      },
    }),
  )
  connection.addPreset(ConnectionPresets.classic.setup())

  editor.use(area)
  area.use(connection)
  area.use(render)

  const selector = AreaExtensions.selector()
  AreaExtensions.selectableNodes(area, selector, { accumulating: AreaExtensions.accumulateOnCtrl() })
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
      case 'connectionremoved': {
        const wire = wireOf(context.data)
        store.update((script) => disconnect(script, wire))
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

  function deleteSelection() {
    const selected = [...selector.entities.values()].filter((e) => e.label === 'node').map((e) => e.id)
    store.update((script) => selected.reduce(removeNode, script))
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Delete' && event.key !== 'Backspace') return
    const target = event.target
    if (target instanceof HTMLElement && target.closest('input, select, textarea, [contenteditable]')) return
    deleteSelection()
  }
  window.addEventListener('keydown', onKeyDown)

  // --- Nodes with problems are marked ----------------------------------------

  let problems: Problem[] = []

  /** Puts the marks on the Nodes' elements; `styles.css` draws them. An error outranks a warning. */
  function applyMarks() {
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
        if (!editor.getNode(node.id)) await editor.addNode(buildNode(node, store))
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
    // Nodes added just now have their elements only from here on.
    applyMarks()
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
    deleteSelection,
    markProblems(next) {
      problems = next
      applyMarks()
    },
    destroy() {
      destroyed = true
      unsubscribe()
      window.removeEventListener('keydown', onKeyDown)
      area.destroy()
    },
  }
}

/** A Rete Node for a Script Node: ports and fields straight from the catalog. */
function buildNode(node: ScriptNode, store: ScriptStore): CanvasNode {
  const definition = definitionOf(node.type)
  const canvasNode = new CanvasNode(definition.label)
  canvasNode.id = node.id
  canvasNode.scriptType = node.type
  for (const port of definition.inputs) {
    // Several Paths may arrive at one input.
    canvasNode.addInput(port.name, new ClassicPreset.Input(flowSocket, port.label, true))
  }
  for (const port of definition.outputs) {
    // Several wires from one output start parallel Paths.
    canvasNode.addOutput(port.name, new ClassicPreset.Output(flowSocket, port.label, true))
  }
  if (definition.supplies) {
    // One Value Node can feed many fields.
    canvasNode.addOutput(VALUE, new ClassicPreset.Output(valueSockets[definition.supplies], undefined, true))
  }
  for (const field of definition.fields) {
    const control = new FieldControl(store, node.id, field)
    const accepts = wiredValueKind(field)
    if (!accepts) {
      canvasNode.addControl(field.name, control)
      continue
    }
    // A field a Value Node can be wired into has a socket beside it, named after the field. Rete is told
    // it takes several wires so that it leaves replacing the wire already there to the Script model.
    const input = new ClassicPreset.Input(valueSockets[accepts], undefined, true)
    input.addControl(control)
    canvasNode.addInput(field.name, input)
  }
  return canvasNode
}

function wireOf(c: { source: string; sourceOutput: PropertyKey; target: string; targetInput: PropertyKey }): Wire {
  return {
    from: { nodeId: c.source, output: String(c.sourceOutput) },
    to: { nodeId: c.target, input: String(c.targetInput) },
  }
}
