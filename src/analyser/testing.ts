/**
 * Helpers for stating a Script as plain data in the tests of the Analyser and the Script model.
 * They only fill in what a test does not care about (canvas positions, the
 * usual Mobile Setup); they never go through the editor.
 */
import { IN, NEXT, VALUE } from '../script/catalog'
import type { MobileSetup, NodeFields, NodeOf, NodeType, Script, ScriptNode, Target, Wire } from '../script/types'

/** The Mobile as built: Branch 1 = Cocoons 1–3, Branch 2 = Cocoons 4–5. */
export const builtMobile: MobileSetup = {
  cocoons: [
    { id: 'c1', name: 'Cocoon 1' },
    { id: 'c2', name: 'Cocoon 2' },
    { id: 'c3', name: 'Cocoon 3' },
    { id: 'c4', name: 'Cocoon 4' },
    { id: 'c5', name: 'Cocoon 5' },
  ],
  branches: [
    { id: 'b1', name: 'Branch 1', cocoonIds: ['c1', 'c2', 'c3'] },
    { id: 'b2', name: 'Branch 2', cocoonIds: ['c4', 'c5'] },
  ],
}

/** The Target that is one Cocoon, by its id. */
export function cocoon(cocoonId: string): Target {
  return { kind: 'cocoon', cocoonId }
}

/** The Target that is one Branch, by its id. */
export function branch(branchId: string): Target {
  return { kind: 'branch', branchId }
}

/** A Node as plain data, without a canvas position to think about. */
export function node<T extends NodeType>(id: string, type: T, fields: NodeFields[T]): ScriptNode {
  return { id, type, position: { x: 0, y: 0 }, fields } as NodeOf<T> as ScriptNode
}

/** A control-flow wire: when `from` finishes, begin `to`. `output` names the output of `from` it leaves by, for a Node with several. */
export function wire(from: string, to: string, output: string = NEXT): Wire {
  return { from: { nodeId: from, output }, to: { nodeId: to, input: IN } }
}

/** A data wire: the field `field` of `to` draws its value from the Value Node `from`. */
export function dataWire(from: string, to: string, field: string): Wire {
  return { from: { nodeId: from, output: VALUE }, to: { nodeId: to, input: field } }
}

export function script(parts: { nodes: ScriptNode[]; wires?: Wire[]; mobile?: MobileSetup }): Script {
  return { mobile: parts.mobile ?? builtMobile, nodes: parts.nodes, wires: parts.wires ?? [] }
}
