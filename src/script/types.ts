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

/** A span of numbers, both ends included. */
export interface NumberRange {
  min: number
  max: number
}

/** How a Set or a Change moves from the old value to the new one over its duration. */
export type Easing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut'

/** Which way a Change moves a level. */
export type Direction = 'up' | 'down'

/** One output of a Random Choice, and how likely it is to be the one taken. */
export interface ChoiceOption {
  /**
   * Names the option within its Node, and is the name of its output port: a
   * wire leaving by this option has it as `from.output`. It stays the same
   * when other options are added or removed.
   */
  id: string
  /** The option's share of the chance, against the other options' weights. A whole number, 1–255. */
  weight: number | null
}

// --- Nodes -----------------------------------------------------------------

/**
 * A Set: a change of one property of a Target to an absolute value over a
 * duration. A duration of 0 makes it instant.
 */
export interface SetFields<Value> {
  target: Target | null
  /** The typed value. A Value Node wired into the field takes its place. */
  value: Value | null
  /** In seconds, as the artist types it. A Value Node wired into the field takes its place. */
  duration: number | null
  /** How the change is paced. Kept while the duration is 0, when it makes no difference. */
  easing: Easing
}

/** The two properties of a Cocoon that a Node can act on. */
export type CocoonProperty = 'motorSpeed' | 'brightness'

/**
 * The fields of every Effect: a Node that stands for a ready-made arrangement
 * of ordinary Nodes (ADR 6). Adding an Effect starts here; the compiler then
 * asks for its catalog definition (`catalog.ts`) and for what it stands for
 * (`effects.ts`), and for nothing in the Analyser.
 */
export interface EffectFields {
  /** Each place of `from` goes down and each of `to` goes up, by the same amount over the same time. */
  drain: {
    from: Target[]
    to: Target[]
    /** Whether Brightness drains. While it is off, its amount is not in use. */
    brightness: boolean
    /** How far each Cocoon moves, never negative. */
    brightnessAmount: number | null
    /** The same for Motor Speed. */
    motorSpeed: boolean
    speedAmount: number | null
    seconds: number | null
  }
  /** Each Cocoon of its places jumps between random Brightness levels, on its own, and stays at the last one. */
  flicker: {
    places: Target[]
    lowest: number | null
    highest: number | null
    /** The longest it may last, in seconds. */
    seconds: number | null
    /** How long there is from one chance to jump to the next, in seconds. */
    beat: number | null
  }
  /** Its places rise to `high` and fall to `low` together, `pulses` times. */
  pulse: {
    places: Target[]
    property: CocoonProperty
    low: number | null
    high: number | null
    /** How long one rise and fall takes, in seconds. */
    seconds: number | null
    pulses: number | null
  }
  /** Its places rise to `high` and fall to `low` one after another, in the order listed. */
  wave: {
    places: Target[]
    property: CocoonProperty
    low: number | null
    high: number | null
    /** How long each rise and each fall takes, in seconds. A Value Node wired into the field takes its place. */
    seconds: number | null
  }
}

/**
 * A Change: a move of one property of a Target up or down by an amount, from
 * wherever each Cocoon is, over a duration (ADR 7). It stops at the limits of
 * the property. A duration of 0 makes it instant.
 */
export interface ChangeFields {
  target: Target | null
  direction: Direction
  /** How far to move, never negative. A Value Node wired into the field takes its place. */
  amount: number | null
  /** As on a Set. */
  duration: number | null
  /** As on a Set. */
  easing: Easing
}

/**
 * The fields of every Node type. Adding a Node type starts here: add an entry,
 * then the compiler asks for its catalog definition (`catalog.ts`) and its
 * Analyser encoder (`src/analyser/encoders.ts`). An Effect goes in `EffectFields`.
 *
 * A field is `null` while the artist has left it empty.
 */
export interface NodeFields extends EffectFields {
  start: Record<string, never>
  wait: {
    /** In seconds, as the artist types it. */
    duration: number | null
  }
  /** Continues down exactly one of its options, picked by weighted chance each time it runs. */
  randomChoice: {
    options: ChoiceOption[]
  }
  /** Motor Speed, 0–255. */
  setMotorSpeed: SetFields<number>
  changeMotorSpeed: ChangeFields
  /** Brightness, 0–255. */
  setBrightness: SetFields<number>
  changeBrightness: ChangeFields
  /**
   * Runs everything wired to its Body output `count` times, or again and again
   * until `seconds` are up, then continues from Done (ADR 7).
   */
  repeat: {
    /** Which of the two fields below is in use: the other is not shown, checked or exported. Left out means `times`. */
    runsFor?: 'times' | 'seconds'
    /** How many passes of Body, a whole number. A Random Number wired into the field takes its place. */
    count: number | null
    /**
     * How long it goes on beginning passes, in seconds, as the artist types it; a pass under way is
     * finished. A Random Number wired into the field takes its place.
     */
    seconds?: number | null
  }
  /** Continues only once every wire into it has delivered a Path. It has nothing to fill in. */
  waitForAll: Record<string, never>
  /** A Value Node: a number drawn between `min` and `max`, both included, for the Nodes it is wired into. */
  randomNumber: {
    min: number | null
    max: number | null
    /**
     * "Vary per use": every use draws a new number, and each Cocoon of a Set's
     * or a Change's Target is a use of its own. Otherwise every Node wired to the Random
     * Number shares one. Left out means off.
     */
    varyPerUse?: boolean
  }
}

export type NodeType = keyof NodeFields

export type EffectType = keyof EffectFields

/** Every Node type but the Effects: those that the Analyser's rules know and the Animation can hold. */
export type OrdinaryNodeType = Exclude<NodeType, EffectType>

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
export type EffectNode = NodeOf<EffectType>
export type OrdinaryNode = NodeOf<OrdinaryNodeType>

/** Anything a field can hold. A string is an `Easing`, a `Direction` or one of the names of a choice. */
export type FieldValue = number | boolean | string | Target | Target[] | ChoiceOption[] | null

// --- Wires -----------------------------------------------------------------

/**
 * A wire from one Node's output port to another Node's input port.
 * Port names come from the Node catalog (`outputsOf` for outputs).
 *
 * There are two kinds, told apart by where they start. A control-flow wire
 * runs from a control-flow output to a control-flow input: when the first Node
 * finishes, the second begins. A data wire runs from a Value Node's output to
 * a field of another Node, and `to.input` is that field's name: the field
 * draws its value from the Value Node instead of holding a typed one.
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
  /** The Sections that organise the canvas, oldest first. Ignored by the Analyser. Left out means none. */
  sections?: Section[]
  /** Set while Sections have been folded or unfolded since the artist last arranged the canvas. */
  atRest?: LayoutAtRest
}

// --- Sections --------------------------------------------------------------

export interface Size {
  width: number
  height: number
}

export type SectionColor = 'blue' | 'green' | 'yellow' | 'orange' | 'pink' | 'purple'

/**
 * A named area of the canvas (ADR 8). What belongs to it is not stored while
 * it is open: it is whatever lies fully inside (`layoutOf`). Its id is never
 * that of a Node, so lists of ids can hold both.
 */
export interface Section {
  id: string
  name: string
  color: SectionColor
  /** The top left corner, open or folded. */
  position: Position
  /** Its size while open. */
  size: Size
  /** Set while it is folded. */
  folded?: {
    /** The Nodes and Sections inside it, at any depth. They keep their places on the canvas, unseen. */
    hides: string[]
    slid: Slid
  }
  /** Set while it is smaller than the artist made it, because a Section inside it is folded. */
  tight?: {
    /** Its size when nothing inside it is folded. */
    size: Size
    slid: Slid
  }
}

/**
 * How the artist left the canvas before folding or unfolding anything. Once
 * the same Sections are folded again, everything goes back to it, in whatever
 * order they were folded and unfolded. What the artist moves in the meantime
 * is moved here as well.
 */
export interface LayoutAtRest {
  nodes: Record<string, Position>
  sections: Record<string, Pick<Section, 'position' | 'size' | 'folded' | 'tight'>>
  /** Whether anything was moved in the meantime, so that things may no longer fit where they were. */
  moved?: true
}

/**
 * What slid in beside a Section when it got smaller, by id, and how far, so
 * that it slides back out by as much. `over` marks what lay across its border.
 */
export type Slid = Record<string, Position & { over?: true }>
