import { BODY, catalog, definitionOf, DONE, fieldsInUse, IN, isValueNode, NEXT, propertyLabels, wiredValueKind } from './catalog'
import { jsonCopy } from './jsonCopy'
import { cocoonsOf, targetExists, targetKey, targetOptions } from './mobile'
import { withoutCovered } from './places'
import type {
  CocoonProperty,
  Direction,
  EffectNode,
  EffectType,
  MobileSetup,
  NodeOf,
  OrdinaryNode,
  OrdinaryNodeType,
  Script,
  ScriptNode,
  Target,
  Wire,
} from './types'

/**
 * What each Effect stands for (ADR 6). This is the one definition of it:
 * whatever shows, analyses or expands an Effect reads it through
 * `expansionOf`, and puts the Nodes in the Effect's place with `replaceEffect`.
 */

/**
 * The ordinary Nodes an Effect stands for. Their ids are only names within the
 * arrangement: `replaceEffect` gives them ids of the Script. Their positions
 * mean nothing.
 */
export interface Arrangement {
  /** Exactly the Nodes that expanding would put on the canvas, a Random Number of the Effect's own included. */
  nodes: OrdinaryNode[]
  /** The wires between them. */
  wires: Wire[]
  /** The Nodes a Path into the Effect begins, side by side. */
  begins: string[]
  /** The one output from which a Path continues when the Effect has finished. */
  ends: Wire['from']
  /**
   * For each number field of the Effect, the fields its value goes to, as it
   * is or calculated with. A data wire into the field goes to all of them, and
   * a problem with any of them is reported under the Effect's field.
   */
  feeds: Record<string, Wire['to'][]>
  /** What the artist should know of the Effect, though it can be expanded: each a sentence, shown as a warning on it. */
  warnings?: string[]
}

/** What an Effect stands for, or why that cannot be said: at least one reason, each a sentence for the artist to act on. */
export type Expansion = { ok: true; arrangement: Arrangement } | { ok: false; reasons: string[] }

export function isEffect(node: ScriptNode): node is EffectNode {
  return Object.hasOwn(expansions, node.type)
}

/**
 * What the Effect stands for in this Script. A number that is empty or out of
 * range does not stop it: the Nodes then hold it too, and it is an error there.
 */
export function expansionOf(script: Script, effect: EffectNode): Expansion {
  const expand = expansions[effect.type] as (script: Script, effect: EffectNode) => Expansion
  return expand(script, effect)
}

/** How many Nodes expanding the Effect would put on the canvas, or `null` while it cannot be expanded. */
export function nodesStoodFor(script: Script, effect: EffectNode): number | null {
  const expansion = expansionOf(script, effect)
  return expansion.ok ? expansion.arrangement.nodes.length : null
}

/**
 * The Script with an arrangement in the place of an Effect, each of its Nodes
 * under the id `idOf` gives it. A wire into or out of the Effect becomes, where
 * it stands in the Script's order, the wires that do the same for the
 * arrangement, so whatever is read from that order stays as it was.
 */
export function replaceEffect(script: Script, effect: EffectNode, arrangement: Arrangement, idOf: (name: string) => string): Script {
  const at = <End extends { nodeId: string }>(end: End): End => ({ ...end, nodeId: idOf(end.nodeId) })
  const valueNodes = new Set(script.nodes.filter((node) => isValueNode(node.type)).map((node) => node.id))
  const inputsFor = (wire: Wire): Wire['to'][] =>
    valueNodes.has(wire.from.nodeId)
      ? takesWire(effect, wire.to.input) ? (arrangement.feeds[wire.to.input] ?? []) : []
      : arrangement.begins.map((nodeId) => ({ nodeId, input: IN }))

  return {
    ...script,
    nodes: script.nodes.flatMap((node): ScriptNode[] =>
      node.id === effect.id ? arrangement.nodes.map((made) => ({ ...made, id: idOf(made.id) })) : [node],
    ),
    wires: [
      ...script.wires.flatMap((wire): Wire[] => {
        if (wire.from.nodeId === effect.id) return [{ from: at(arrangement.ends), to: wire.to }]
        if (wire.to.nodeId === effect.id) return inputsFor(wire).map((to) => ({ from: wire.from, to: at(to) }))
        return [wire]
      }),
      ...arrangement.wires.map((wire) => ({ from: at(wire.from), to: at(wire.to) })),
    ],
  }
}

/** Whether a field takes a data wire. Only a Script file can hold one into a field that does not. */
function takesWire(effect: EffectNode, name: string): boolean {
  return fieldsInUse(effect).some((field) => field.name === name && wiredValueKind(field) !== null)
}

// --- The Effects -------------------------------------------------------------

/** One entry per Effect. The compiler insists on it. */
const expansions: { [T in EffectType]: (script: Script, effect: NodeOf<T>) => Expansion } = {
  /** For each property that is on, a Change down for each From place and a Change up for each To place, all at once. */
  drain: (script, effect) => {
    const { mobile } = script
    const { from, to, brightness, brightnessAmount, motorSpeed, speedAmount, seconds } = effect.fields
    const reasons = [
      ...placesReasons(mobile, effect, 'from'),
      ...placesReasons(mobile, effect, 'to'),
      ...sharedBetweenReasons(mobile, effect, 'from', 'to'),
      ...noneOnReasons(effect, ['brightness', 'motorSpeed']),
    ]
    if (reasons.length > 0) return { ok: false, reasons }

    const changes = [
      ...(brightness === true ? [{ type: 'changeBrightness', amount: brightnessAmount, field: 'brightnessAmount' } as const] : []),
      ...(motorSpeed === true ? [{ type: 'changeMotorSpeed', amount: speedAmount, field: 'speedAmount' } as const] : []),
    ].flatMap(({ type, amount, field }) => {
      const side = (places: Target[], direction: Direction) =>
        withoutCovered(mobile, places).map((target, i) => {
          const id = `${type}-${direction}-${i + 1}`
          return { id, field, node: made(id, type, { target, direction, amount, duration: seconds, easing: 'linear' }) }
        })
      return [...side(from, 'down'), ...side(to, 'up')]
    })
    const amountsFedBy = (name: string) => changes.filter(({ field }) => field === name).map(({ id }) => ({ nodeId: id, input: 'amount' }))
    return {
      ok: true,
      arrangement: {
        nodes: [...changes.map((change) => change.node), made('all', 'waitForAll', {})],
        wires: changes.map(({ id }) => path(id, 'all')),
        begins: changes.map(({ id }) => id),
        ends: { nodeId: 'all', output: NEXT },
        feeds: {
          brightnessAmount: amountsFedBy('brightnessAmount'),
          speedAmount: amountsFedBy('speedAmount'),
          seconds: changes.map(({ id }) => ({ nodeId: id, input: 'duration' })),
        },
        warnings: ['brightnessAmount', 'speedAmount', 'seconds']
          .filter((field) => variesPerUse(script, effect, field))
          .map(
            (field) =>
              `"${labelOf(effect, field)}" draws a new number for every use, because the Random Number wired into it varies per use. The two sides will not change equally. Turn off its "Vary per use" to give them the same number.`,
          ),
      },
    }
  },

  /** A Repeat. Each pass takes every place side by side up to High and then down to Low. */
  pulse: ({ mobile }, effect) => {
    const { places, property, low, high, seconds, pulses } = effect.fields
    const reasons = [...placesReasons(mobile, effect, 'places'), ...propertyReasons(effect, 'property')]
    if (reasons.length > 0) return { ok: false, reasons }

    const type = setTypes[property]
    const halfway = { duration: seconds === null ? null : seconds / 2, easing: 'easeInOut' } as const
    const paths = withoutCovered(mobile, places).map((target, i) => ({ target, rise: `rise-${i + 1}`, fall: `fall-${i + 1}` }))
    return {
      ok: true,
      arrangement: {
        nodes: [
          made('repeat', 'repeat', { runsFor: 'times', count: pulses }),
          ...paths.flatMap(({ target, rise, fall }) => [
            made(rise, type, { target, value: high, ...halfway }),
            made(fall, type, { target, value: low, ...halfway }),
          ]),
        ],
        wires: paths.flatMap(({ rise, fall }) => [path('repeat', rise, BODY), path(rise, fall)]),
        begins: ['repeat'],
        ends: { nodeId: 'repeat', output: DONE },
        feeds: {
          low: paths.map(({ fall }) => ({ nodeId: fall, input: 'value' })),
          high: paths.map(({ rise }) => ({ nodeId: rise, input: 'value' })),
          seconds: paths.flatMap(({ rise, fall }) => [rise, fall].map((nodeId) => ({ nodeId, input: 'duration' }))),
          pulses: [{ nodeId: 'repeat', input: 'count' }],
        },
      },
    }
  },

  /**
   * The first place rises. Then, one step for each next place, it rises while
   * the one before falls, and a Wait for All ends the step, so that a place
   * listed again is never moved twice at once. Last, the last place falls.
   */
  wave: ({ mobile }, effect) => {
    const { places, property, low, high, seconds } = effect.fields
    const reasons = [
      ...placesReasons(mobile, effect, 'places'),
      ...sharedInARowReasons(mobile, places),
      ...propertyReasons(effect, 'property'),
    ]
    if (reasons.length > 0) return { ok: false, reasons }

    const type = setTypes[property]
    const move = { duration: seconds, easing: 'easeInOut' } as const
    const steps = places.map((target, i) => ({ target, rise: `rise-${i + 1}`, fall: `fall-${i + 1}`, all: `all-${i + 1}` }))
    const rises = steps.map(({ target, rise }) => made(rise, type, { target, value: high, ...move }))
    const falls = steps.map(({ target, fall }) => made(fall, type, { target, value: low, ...move }))
    /** What a place's fall follows: the first place's rise, or the Wait for All that ended the step in which it rose. */
    const risen = steps.map(({ rise, all }, i) => (i === 0 ? rise : all))
    const last = steps.length - 1
    return {
      ok: true,
      arrangement: {
        nodes: [
          rises[0]!,
          ...steps.slice(1).flatMap(({ all }, i) => [falls[i]!, rises[i + 1]!, made(all, 'waitForAll', {})]),
          falls[last]!,
        ],
        wires: [
          ...steps.slice(1).flatMap(({ rise, all }, i) => {
            const { fall } = steps[i]!
            return [path(risen[i]!, fall), path(risen[i]!, rise), path(fall, all), path(rise, all)]
          }),
          path(risen[last]!, steps[last]!.fall),
        ],
        begins: [steps[0]!.rise],
        ends: { nodeId: steps[last]!.fall, output: NEXT },
        feeds: {
          low: steps.map(({ fall }) => ({ nodeId: fall, input: 'value' })),
          high: steps.map(({ rise }) => ({ nodeId: rise, input: 'value' })),
          seconds: steps.flatMap(({ rise, fall }) => [rise, fall].map((nodeId) => ({ nodeId, input: 'duration' }))),
        },
      },
    }
  },
}

// --- What Effects are built from -----------------------------------------------

/** The Set that acts on each property. */
const setTypes = { brightness: 'setBrightness', motorSpeed: 'setMotorSpeed' } as const

/** A Node of an arrangement. A field it is not given holds the catalog default, as on a Node the artist adds. */
function made<T extends OrdinaryNodeType>(id: string, type: T, fields: NodeOf<T>['fields']): OrdinaryNode {
  return { id, type, position: { x: 0, y: 0 }, fields: { ...jsonCopy(catalog[type].defaults), ...fields } } as OrdinaryNode
}

/** A control-flow wire: when `from` fires `output`, `to` begins. */
function path(from: string, to: string, output: string = NEXT): Wire {
  return { from: { nodeId: from, output }, to: { nodeId: to, input: IN } }
}

/** Why a list of places cannot be acted on: it has none, or one is no longer in the Mobile Setup. */
function placesReasons(mobile: MobileSetup, effect: EffectNode, field: string): string[] {
  const places = valueOf(effect, field) as Target[]
  if (places.length === 0) return [`"${labelOf(effect, field)}" is empty. Add at least one place.`]
  if (places.every((place) => targetExists(mobile, place))) return []
  return [`A place in "${labelOf(effect, field)}" no longer exists. Pick another, or remove it.`]
}

/** Why places cannot follow one another: each two in a row that share a Cocoon, on its own or through a Branch. */
function sharedInARowReasons(mobile: MobileSetup, places: readonly Target[]): string[] {
  const labels = new Map(targetOptions(mobile).map(({ target, label }) => [targetKey(target), label]))
  const numbered = (index: number) => `${index + 1} (${labels.get(targetKey(places[index]!))})`
  return places.slice(1).flatMap((place, i) => {
    const before = cocoonsOf(mobile, places[i]!)
    if (![...cocoonsOf(mobile, place)].some((cocoonId) => before.has(cocoonId))) return []
    return [
      `Place ${numbered(i)} and place ${numbered(i + 1)} share a Cocoon, which cannot fall and rise at once. Put another place between them, or remove one.`,
    ]
  })
}

/** Why two lists of places cannot be acted on in opposite ways: they share Cocoons, on their own, through a Branch or the whole Mobile. */
function sharedBetweenReasons(mobile: MobileSetup, effect: EffectNode, one: string, other: string): string[] {
  const cocoonsIn = (field: string) => new Set((valueOf(effect, field) as Target[]).flatMap((place) => [...cocoonsOf(mobile, place)]))
  const [ones, others] = [cocoonsIn(one), cocoonsIn(other)]
  const names = targetOptions(mobile).flatMap(({ target, label }) =>
    target.kind === 'cocoon' && ones.has(target.cocoonId) && others.has(target.cocoonId) ? [label] : [],
  )
  if (names.length === 0) return []
  const listed = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
  return [
    `"${labelOf(effect, one)}" and "${labelOf(effect, other)}" share ${listed}, which cannot go down and up at once. Keep each Cocoon on one side only.`,
  ]
}

/** Why an Effect has nothing to act on: neither of its two on/off options is on. */
function noneOnReasons(effect: EffectNode, [one, other]: [string, string]): string[] {
  if (valueOf(effect, one) === true || valueOf(effect, other) === true) return []
  return [`Neither "${labelOf(effect, one)}" nor "${labelOf(effect, other)}" is on. Turn on at least one.`]
}

/** Whether a Random Number that varies per use is wired into the field, so that the Nodes it feeds each draw their own. */
function variesPerUse(script: Script, effect: EffectNode, field: string): boolean {
  if (!takesWire(effect, field)) return false
  const wired = script.wires.filter((wire) => wire.to.nodeId === effect.id && wire.to.input === field)
  return script.nodes.some(
    (node) => node.type === 'randomNumber' && node.fields.varyPerUse && wired.some((wire) => wire.from.nodeId === node.id),
  )
}

/** Only a Script file can hold a property there is not. */
function propertyReasons(effect: EffectNode, field: string): string[] {
  if (Object.hasOwn(propertyLabels, String(valueOf(effect, field) as CocoonProperty | null))) return []
  return [`"${labelOf(effect, field)}" must be one of ${Object.values(propertyLabels).join(', ')}.`]
}

function valueOf(effect: EffectNode, field: string): unknown {
  return (effect.fields as Record<string, unknown>)[field]
}

function labelOf(effect: EffectNode, field: string): string {
  return definitionOf(effect.type).fields.find(({ name }) => name === field)?.label ?? field
}
