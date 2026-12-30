import type { ReactNode } from 'react'
import { ClassicPreset } from 'rete'
import {
  definitionOf,
  directionLabels,
  easingLabels,
  isEffect,
  movePlace,
  newChoiceOption,
  newPlace,
  nodesStoodFor,
  optionLabel,
  removePlace,
  setField,
  targetKey,
  targetOptions,
  weightLimits,
  type ChoiceOption,
  type FieldDefinition,
  type FieldValue,
  type MobileSetup,
  type Target,
} from '../../script'
import { valueNodeConnectedToField } from '../../analyser/values'
import { useScript, type ScriptStore } from '../store'

/**
 * A field of a Node, shown on the canvas.
 *
 * Rete only knows that a field exists. Its value is read from, and written
 * to, the Script in the store, so there is nothing to keep in sync.
 */
export class FieldControl extends ClassicPreset.Control {
  constructor(
    readonly store: ScriptStore,
    readonly nodeId: string,
    readonly field: FieldDefinition,
  ) {
    super()
  }
}

/** How many Nodes an Effect stands for, shown on it above its fields. */
export class CountControl extends ClassicPreset.Control {
  constructor(
    readonly store: ScriptStore,
    readonly nodeId: string,
  ) {
    super()
  }
}

export function ControlView({ data }: { data: ClassicPreset.Control }) {
  if (data instanceof FieldControl) return <Field control={data} />
  return data instanceof CountControl ? <Count control={data} /> : null
}

function Count({ control }: { control: CountControl }) {
  const script = useScript(control.store)
  const node = script.nodes.find((n) => n.id === control.nodeId)
  if (!node || !isEffect(node)) return null
  const count = nodesStoodFor(script, node)
  return (
    <p className="effect-count">
      {count === null ? 'Stands for no Nodes yet' : `Stands for ${count} ${count === 1 ? 'Node' : 'Nodes'}`}
    </p>
  )
}

function Field({ control }: { control: FieldControl }) {
  const { store, nodeId, field } = control
  const script = useScript(store)
  const node = script.nodes.find((n) => n.id === nodeId)
  if (!node) return null

  const value = (node.fields as Record<string, FieldValue>)[field.name] ?? null
  const change: Change = {
    once: (next) => store.update((s) => setField(s, nodeId, field.name, next)),
    continuous: (next, part = '') =>
      store.update((s) => setField(s, nodeId, field.name, next), `field:${nodeId}:${field.name}:${part}`),
  }
  // A Value Node wired into the field takes the place of the typed value, which is kept for when the wire goes.
  const source = valueNodeConnectedToField(script, node, field)
  // A list of options or places holds several inputs, which a single <label> cannot label.
  const Wrapper = field.kind === 'options' || field.kind === 'places' ? 'div' : 'label'

  return (
    // Keep presses inside a field from dragging the Node or zooming the canvas.
    <Wrapper
      className="field"
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <span className="field-label">{field.label}</span>
      {source ? (
        <span className="field-wired">from {definitionOf(source.type).label}</span>
      ) : (
        renderField(field, value, change, script.mobile)
      )}
    </Wrapper>
  )
}

/**
 * How a field writes its value to the Script, which decides how the edit is undone.
 */
interface Change {
  /** A single act: a click that picks, toggles, adds or removes. It is one undo step of its own. */
  once(value: FieldValue): void
  /**
   * One of a run of edits: typing in a box. A run in the same place undoes together, not one
   * keystroke at a time. `part` names the place within a field that holds several (an option's
   * weight).
   */
  continuous(value: FieldValue, part?: string): void
}

/** The socket of a data wire: a square, where a control-flow socket is round. */
export function ValueSocketView({ data }: { data: ClassicPreset.Socket }) {
  return <div className={`value-socket ${data.name}`} title="Number" />
}

/** One case per kind of field. A new kind of field is added here and to `FieldDefinition`. */
function renderField(
  field: FieldDefinition,
  value: FieldValue,
  change: Change,
  mobile: MobileSetup,
): ReactNode {
  switch (field.kind) {
    case 'target':
      return <TargetField value={isTarget(value) ? value : null} onChange={change.once} mobile={mobile} />
    case 'number':
      return (
        <NumberField
          value={typeof value === 'number' ? value : null}
          onChange={change.continuous}
          min={field.min}
          max={field.max}
          step={1}
        />
      )
    case 'seconds':
      return (
        <NumberField value={typeof value === 'number' ? value : null} onChange={change.continuous} min={0} step={0.1} />
      )
    case 'easing':
      return <NamedField labels={easingLabels} value={value} onChange={change.once} />
    case 'direction':
      return <NamedField labels={directionLabels} value={value} onChange={change.once} />
    case 'places':
      return <PlacesField label={field.label} value={Array.isArray(value) ? (value as Target[]) : []} onChange={change.once} mobile={mobile} />
    case 'choice':
      return <NamedField labels={field.labels} value={value} onChange={change.once} />
    case 'toggle':
      return <input type="checkbox" checked={value === true} onChange={(event) => change.once(event.target.checked)} />
    case 'bound':
      return <NumberField value={typeof value === 'number' ? value : null} onChange={change.continuous} step="any" />
    case 'options':
      return <OptionsField value={Array.isArray(value) ? (value as ChoiceOption[]) : []} change={change} />
  }
}

function isTarget(value: FieldValue): value is Target {
  return typeof value === 'object' && value !== null && 'kind' in value
}

function TargetField(props: {
  value: Target | null
  onChange: (value: Target | null) => void
  mobile: MobileSetup
  /** Says what the list is for where no label on the page does. */
  label?: string
}) {
  const options = targetOptions(props.mobile)
  const selected = props.value ? targetKey(props.value) : ''
  const known = options.some((option) => targetKey(option.target) === selected)
  const ofKind = (kind: Target['kind']) =>
    options
      .filter((option) => option.target.kind === kind)
      .map((option) => (
        <option key={targetKey(option.target)} value={targetKey(option.target)}>
          {option.label}
        </option>
      ))

  return (
    <select
      aria-label={props.label}
      value={selected}
      onChange={(event) =>
        props.onChange(options.find((o) => targetKey(o.target) === event.target.value)?.target ?? null)
      }
    >
      {!known && <option value={selected}>{selected === '' ? 'Choose…' : 'No longer in the Mobile'}</option>}
      {ofKind('mobile')}
      <optgroup label="Branches">{ofKind('branch')}</optgroup>
      <optgroup label="Cocoons">{ofKind('cocoon')}</optgroup>
    </select>
  )
}

function NumberField(props: {
  value: number | null
  onChange: (value: number | null) => void
  min?: number
  max?: number
  /** `1` keeps to whole numbers. */
  step: number | 'any'
}) {
  const parse = (text: string): number | null => {
    if (text.trim() === '') return null
    const number = Number(text)
    if (!Number.isFinite(number)) return null
    const whole = typeof props.step === 'number' && props.step >= 1 ? Math.round(number) : number
    return Math.min(props.max ?? Infinity, Math.max(props.min ?? -Infinity, whole))
  }

  return (
    <input
      type="number"
      value={props.value ?? ''}
      min={props.min}
      max={props.max}
      step={props.step}
      onChange={(event) => props.onChange(parse(event.target.value))}
    />
  )
}

/**
 * The options of a Random Choice: the weight of each can be changed, an option
 * removed, and one more added. Each option is an output of the Node, labelled
 * the same way, so removing one removes its wires (`setField` sees to it).
 */
function OptionsField(props: { value: ChoiceOption[]; change: Change }) {
  const { value: options, change } = props
  const total = options.reduce((sum, option) => sum + (option.weight ?? 0), 0)
  return (
    <span className="options">
      {options.map((option, index) => (
        <span className="option" key={option.id}>
          <span className="option-name">{optionLabel(index)}</span>
          <NumberField
            value={option.weight}
            onChange={(weight) =>
              change.continuous(
                options.map((old) => (old.id === option.id ? { ...old, weight } : old)),
                option.id,
              )
            }
            min={weightLimits.min}
            max={weightLimits.max}
            step={1}
          />
          <span className="option-chance" title="How often this option is taken">
            {option.weight !== null && total > 0 ? `${Math.round((option.weight / total) * 100)}%` : '–'}
          </span>
          <button
            type="button"
            title="Remove this option, and the wires from it"
            // A Random Choice keeps at least one option.
            disabled={options.length <= 1}
            onClick={() => change.once(options.filter((old) => old.id !== option.id))}
          >
            ×
          </button>
        </span>
      ))}
      <button type="button" title="Add an option" onClick={() => change.once([...options, newChoiceOption(options)])}>
        + Option
      </button>
    </span>
  )
}

/**
 * The places of an Effect, in order: each can be picked, moved up or down and
 * removed, and one more added. The same place may be listed twice.
 */
function PlacesField(props: {
  /** Tells the lists of an Effect with several apart, whose places are numbered alike. */
  label: string
  value: Target[]
  onChange: (value: Target[]) => void
  mobile: MobileSetup
}) {
  const { label, value: places, onChange, mobile } = props
  return (
    <span className="places" role="group" aria-label={label}>
      {places.map((place, index) => {
        const number = index + 1
        return (
          // A place has no id: it is only its Target and where it stands in the list.
          <span className="place" key={index}>
            <TargetField
              label={`Place ${number}`}
              value={place}
              onChange={(target) => target && onChange(places.map((old, i) => (i === index ? target : old)))}
              mobile={mobile}
            />
            <button
              type="button"
              title="Move up"
              aria-label={`Move place ${number} up`}
              disabled={index === 0}
              onClick={() => onChange(movePlace(places, index, -1))}
            >
              ↑
            </button>
            <button
              type="button"
              title="Move down"
              aria-label={`Move place ${number} down`}
              disabled={index === places.length - 1}
              onClick={() => onChange(movePlace(places, index, 1))}
            >
              ↓
            </button>
            <button
              type="button"
              title="Remove this place"
              aria-label={`Remove place ${number}`}
              onClick={() => onChange(removePlace(places, index))}
            >
              ×
            </button>
          </span>
        )
      })}
      <button type="button" title="Add a place" onClick={() => onChange([...places, newPlace(mobile, places)])}>
        + Place
      </button>
    </span>
  )
}

/** A field that is one of a few names, such as an Easing: a list of them as the artist reads them. */
function NamedField<Name extends string>(props: {
  labels: Record<Name, string>
  value: FieldValue
  onChange: (value: Name) => void
}) {
  const names = Object.keys(props.labels) as Name[]
  return (
    <select
      value={typeof props.value === 'string' ? props.value : names[0]}
      onChange={(event) => props.onChange(event.target.value as Name)}
    >
      {names.map((name) => (
        <option key={name} value={name}>
          {props.labels[name]}
        </option>
      ))}
    </select>
  )
}
