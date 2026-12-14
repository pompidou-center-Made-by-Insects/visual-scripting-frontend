import type { ReactNode } from 'react'
import { ClassicPreset } from 'rete'
import {
  definitionOf,
  easingLabels,
  newChoiceOption,
  optionLabel,
  setField,
  targetKey,
  targetOptions,
  weightLimits,
  type ChoiceOption,
  type Color,
  type Easing,
  type FieldDefinition,
  type FieldValue,
  type MobileSetup,
  type Target,
} from '../../script'
import { valueNodeInto } from '../../analyser/values'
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

export function FieldControlView({ data }: { data: ClassicPreset.Control }) {
  return data instanceof FieldControl ? <Field control={data} /> : null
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
  const source = valueNodeInto(script, node, field)
  // A palette or a list of options holds several inputs, which a single <label> cannot label.
  const Wrapper = field.kind === 'palette' || field.kind === 'options' ? 'div' : 'label'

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
   * One of a run of edits: typing in a box, dragging in the colour picker. A run in the same place
   * undoes together, not one keystroke at a time. `part` names the place within a field that holds
   * several (a swatch, an option's weight).
   */
  continuous(value: FieldValue, part?: string): void
}

/** The socket of a data wire: a square, where a control-flow socket is round. */
export function ValueSocketView({ data }: { data: ClassicPreset.Socket }) {
  return <div className={`value-socket ${data.name}`} title={data.name === 'color' ? 'Color' : 'Number'} />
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
    case 'color':
      return <ColorField value={isColor(value) ? value : null} onChange={change.continuous} />
    case 'easing':
      return <EasingField value={typeof value === 'string' ? value : 'linear'} onChange={change.once} />
    case 'toggle':
      return <input type="checkbox" checked={value === true} onChange={(event) => change.once(event.target.checked)} />
    case 'bound':
      return <NumberField value={typeof value === 'number' ? value : null} onChange={change.continuous} step="any" />
    case 'palette':
      return <PaletteField value={Array.isArray(value) ? (value as Color[]) : []} change={change} />
    case 'options':
      return <OptionsField value={Array.isArray(value) ? (value as ChoiceOption[]) : []} change={change} />
  }
}

function isTarget(value: FieldValue): value is Target {
  return typeof value === 'object' && value !== null && 'kind' in value
}

function isColor(value: FieldValue): value is Color {
  return typeof value === 'object' && value !== null && 'r' in value
}

function TargetField(props: { value: Target | null; onChange: (value: Target | null) => void; mobile: MobileSetup }) {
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

/** The browser's colour picker, which speaks `#rrggbb`. */
function ColorField(props: { value: Color | null; onChange: (value: Color) => void }) {
  const { r, g, b } = props.value ?? { r: 0, g: 0, b: 0 }
  const hex = '#' + [r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')
  const parse = (text: string): Color => ({
    r: parseInt(text.slice(1, 3), 16),
    g: parseInt(text.slice(3, 5), 16),
    b: parseInt(text.slice(5, 7), 16),
  })

  return <input type="color" value={hex} onChange={(event) => props.onChange(parse(event.target.value))} />
}

/** The swatches of a Random Color: each can be changed or removed, and one more added. */
function PaletteField(props: { value: Color[]; change: Change }) {
  const { value: palette, change } = props
  return (
    <span className="palette">
      {palette.map((swatch, index) => (
        <span className="swatch" key={index}>
          <ColorField
            value={swatch}
            onChange={(next) => change.continuous(palette.map((old, i) => (i === index ? next : old)), `swatch-${index}`)}
          />
          <button
            type="button"
            title="Remove this swatch"
            onClick={() => change.once(palette.filter((_, i) => i !== index))}
          >
            ×
          </button>
        </span>
      ))}
      <button
        type="button"
        title="Add a swatch"
        onClick={() => change.once([...palette, palette[palette.length - 1] ?? { r: 255, g: 255, b: 255 }])}
      >
        +
      </button>
    </span>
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

function EasingField(props: { value: Easing; onChange: (value: Easing) => void }) {
  return (
    <select value={props.value} onChange={(event) => props.onChange(event.target.value as Easing)}>
      {(Object.keys(easingLabels) as Easing[]).map((easing) => (
        <option key={easing} value={easing}>
          {easingLabels[easing]}
        </option>
      ))}
    </select>
  )
}
