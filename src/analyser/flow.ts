import { outputsOf } from '../script/catalog'
import type { ScriptNode } from '../script/types'
import type { AnalysedNode, AnalysedScript } from './effects'

/**
 * The control flow of a Script: the Nodes wired on from Start and the wires
 * that carry Paths between them. This is the graph every rule about Paths
 * reasons over: where they split, where they join, what can run at once.
 *
 * How the exits of a Node fire is not recorded here, because it follows from
 * the Node's type:
 *
 * - a Random Choice begins the wires of exactly one exit (one option);
 * - a Repeat begins the wires of Body once per pass, each pass after the last
 *   has ended, and the wires of Done once every pass has ended, so Body and
 *   Done never run side by side;
 * - a Wait for All begins the wires of its exit once, when every wire into it
 *   has delivered a Path (`wiresInto`), so the Paths it joins have ended by
 *   the time anything after it begins;
 * - every other Node begins all the wires of its one exit when it finishes.
 *
 * Several wires begun together are parallel Paths: an exit with two or more
 * wires is a fork.
 */
export interface Flow {
  start: AnalysedNode
  /** Start first, then every Node a wire leads to, breadth-first in wire order. These are the Nodes exported, to which the export adds `draw` steps. */
  nodes: AnalysedNode[]
  /** The control-flow outputs of a Node, each with the wires leaving by it, in wire order. */
  exits(node: ScriptNode): FlowExit[]
  /** The wires leaving a Node by the named output, in wire order. */
  wiresFrom(node: ScriptNode, output: string): FlowWire[]
  /** The wires that can bring a Path to a Node: those leaving a control-flow output of a Node wired on from Start. */
  wiresInto(node: ScriptNode): FlowWire[]
}

export interface FlowExit {
  /** The name of the output, as `outputsOf` gives it. */
  output: string
  wires: FlowWire[]
}

/** A control-flow wire between two Nodes wired on from Start: when `from` fires `output`, `to` begins. */
export interface FlowWire {
  /** The wire's place in `script.wires`, which tells it apart from every other wire. */
  index: number
  from: AnalysedNode
  output: string
  to: AnalysedNode
}

/** The single Start of a Script, or `null` when it has none or several: nothing can be said of its Paths then. */
export function singleStart(script: AnalysedScript): AnalysedNode | null {
  const starts = script.nodes.filter((node) => node.type === 'start')
  return starts.length === 1 ? starts[0]! : null
}

/** The control flow of a Script from the given Start. */
export function flowOf(script: AnalysedScript, start: AnalysedNode): Flow {
  const nodes = reachableFrom(start, script)
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const from = new Map<string, FlowWire[]>()
  const into = new Map<string, FlowWire[]>()
  const outputKey = (node: ScriptNode, output: string) => JSON.stringify([node.id, output])

  for (const node of nodes) {
    into.set(node.id, [])
    for (const port of outputsOf(node)) from.set(outputKey(node, port.name), [])
  }
  script.wires.forEach((wire, index) => {
    const source = byId.get(wire.from.nodeId)
    const to = byId.get(wire.to.nodeId)
    // A wire that leaves by an output its Node does not have carries no Path.
    const leaving = source && from.get(outputKey(source, wire.from.output))
    if (!source || !to || !leaving) return
    const flowWire: FlowWire = { index, from: source, output: wire.from.output, to }
    leaving.push(flowWire)
    into.get(to.id)!.push(flowWire)
  })

  const wiresFrom = (node: ScriptNode, output: string) => from.get(outputKey(node, output)) ?? []
  return {
    start,
    nodes,
    exits: (node) => outputsOf(node).map((port) => ({ output: port.name, wires: wiresFrom(node, port.name) })),
    wiresFrom,
    wiresInto: (node) => into.get(node.id) ?? [],
  }
}

/** Start first, then every Node a wire leads to, breadth-first in wire order. */
function reachableFrom(start: AnalysedNode, script: AnalysedScript): AnalysedNode[] {
  const byId = new Map(script.nodes.map((node) => [node.id, node]))
  const ordered = [start]
  const seen = new Set([start.id])
  for (const node of ordered) {
    for (const wire of script.wires) {
      if (wire.from.nodeId !== node.id || seen.has(wire.to.nodeId)) continue
      const next = byId.get(wire.to.nodeId)
      if (!next) continue
      seen.add(next.id)
      ordered.push(next)
    }
  }
  return ordered
}
