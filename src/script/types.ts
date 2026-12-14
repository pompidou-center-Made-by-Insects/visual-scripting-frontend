/**
 * The Script model: a Script as plain data.
 *
 * Nothing in `src/script` may import Rete, React or any browser API. This is
 * what is saved, opened and handed to the Analyser.
 */

// --- Mobile Setup ----------------------------------------------------------

/** Cocoons and Branches have stable ids so a Target survives renaming and reordering. */
export interface Cocoon {
  id: string
  name: string
}

export interface Branch {
  id: string
  name: string
  cocoonIds: string[]
}

export interface MobileSetup {
  cocoons: Cocoon[]
  branches: Branch[]
}

/** What a Node acts on: one Cocoon, one Branch, or the whole Mobile. */
export type Target =
  | { kind: 'cocoon'; cocoonId: string }
  | { kind: 'branch'; branchId: string }
  | { kind: 'mobile' }

/** The red, green and blue light of a Cocoon, each 0–255. */
export interface Color {
  r: number
  g: number
  b: number
}

/** How a Ramp moves from the old value to the new one. */
export type Easing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut'

// --- Nodes -----------------------------------------------------------------

/** A Set: an instant change of one property of a Target to an absolute value. */
export interface SetFields<Value> {
  target: Target | null
  value: Value | null
}

/** A Ramp: a gradual change of one property of a Target to an absolute value. */
export interface RampFields<Value> extends SetFields<Value> {
  /** In seconds, as the artist types it. */
  duration: number | null
  easing: Easing
}

/**
 * The fields of every Node type. Adding a Node type starts here: add an entry,
 * then the compiler asks for its catalog definition (`catalog.ts`) and its
 * Analyser encoder (`src/analyser/encoders.ts`).
 *
 * A field is `null` while the artist has left it empty.
 */
export interface NodeFields {
  start: Record<string, never>
  /** White Level, 0–255. */
  setWhiteLevel: SetFields<number>
  wait: {
    /** In seconds, as the artist types it. */
    duration: number | null
  }
  /** Motor Speed, 0–255. */
  setMotorSpeed: SetFields<number>
  rampMotorSpeed: RampFields<number>
  rampWhiteLevel: RampFields<number>
  setColor: SetFields<Color>
  rampColor: RampFields<Color>
  /** Brightness, 0–255. */
  setBrightness: SetFields<number>
  rampBrightness: RampFields<number>
}

export type NodeType = keyof NodeFields

export interface Position {
  x: number
  y: number
}

export type NodeOf<T extends NodeType> = {
  [K in T]: {
    id: string
    type: K
    /** Where the Node sits on the canvas. Ignored by the Analyser. */
    position: Position
    fields: NodeFields[K]
  }
}[T]

export type ScriptNode = NodeOf<NodeType>

/** Anything a field can hold. */
export type FieldValue = number | Target | Color | Easing | null

// --- Wires -----------------------------------------------------------------

/**
 * A wire from one Node's output port to another Node's input port.
 * Port names come from the Node catalog.
 */
export interface Wire {
  from: { nodeId: string; output: string }
  to: { nodeId: string; input: string }
}

// --- Script ----------------------------------------------------------------

export interface Script {
  mobile: MobileSetup
  nodes: ScriptNode[]
  wires: Wire[]
}
