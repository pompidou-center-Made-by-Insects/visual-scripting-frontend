import { useRef, type CSSProperties, type PointerEvent } from 'react'
import { shownSize, type Section, type SectionColor, type SectionEdge } from '../../script'

/**
 * The Sections, drawn under the wires and the Nodes. An open one lets every
 * press inside it through to the canvas, but for its bar, its edges and, while
 * it is selected, a band along the inside of its edges.
 *
 * A selected one is in front of the Nodes, so that its bar and edges can be
 * reached where a Node covers them. Its area and the band stay behind, or they
 * would be in the way of the Nodes inside and their sockets.
 *
 * What a press or a double-click does is decided by `sectionControls.ts`.
 */

export interface SectionsViewProps {
  /** The Sections in sight, as they are to be drawn. */
  sections: Section[]
  /** How many Nodes a folded Section hides, by its id. */
  counts: ReadonlyMap<string, number>
  selected: ReadonlySet<string>
  /** Those that something being dragged would join. */
  lit: ReadonlySet<string>
  /** The problems of the Nodes hidden in a folded Section, by its id. */
  marks: ReadonlyMap<string, { severity: 'error' | 'warning'; messages: string[] }>
  /** The Section whose name is being typed. */
  naming: string | null
  on: {
    /** A press of the pointer that may become a drag: of the whole Section, or of one of its edges. */
    press(event: PointerEvent, sectionId: string, grip: 'move' | SectionEdge): void
    toggle(sectionId: string): void
    startNaming(sectionId: string): void
    /** The artist is done with the name, or gave up, when it is null. */
    name(sectionId: string, name: string | null): void
  }
}

const edges: { name: string; edge: SectionEdge }[] = [
  { name: 'top', edge: { x: 0, y: -1 } },
  { name: 'right', edge: { x: 1, y: 0 } },
  { name: 'bottom', edge: { x: 0, y: 1 } },
  { name: 'left', edge: { x: -1, y: 0 } },
  // After the sides, so that they lie over the ends of them.
  { name: 'top-left', edge: { x: -1, y: -1 } },
  { name: 'top-right', edge: { x: 1, y: -1 } },
  { name: 'bottom-right', edge: { x: 1, y: 1 } },
  { name: 'bottom-left', edge: { x: -1, y: 1 } },
]

const bands = ['left', 'right', 'bottom']

/** In front of the Nodes and all that is on them. */
const inFront = 10

/** What each colour looks like. */
const paints: Record<SectionColor, string> = {
  blue: '#4a7fd6',
  green: '#3f9d63',
  yellow: '#d0a512',
  orange: '#dd7a2b',
  pink: '#d4588f',
  purple: '#8a5fc9',
}

export function SectionsView(props: SectionsViewProps) {
  const bySize = [...props.sections].sort((a, b) => areaOf(b) - areaOf(a))
  return (
    <>
      {props.sections.map((section) => (
        // The smaller ones lie over the larger, whatever order they were made in.
        <SectionView key={section.id} section={section} level={bySize.indexOf(section)} levels={bySize.length} {...props} />
      ))}
      {/* The minimap draws the Sections before the Nodes (`showMeasuredNodes`), all alike, so they get their colours here. */}
      <style>
        {props.sections
          .map(
            ({ color, folded }, index) =>
              `.canvas [data-testid='minimap'] > [data-testid='minimap-node']:nth-child(${index + 1}) { background: ${paints[color]}${folded ? '' : '55'}; border: 1px solid ${paints[color]}; }`,
          )
          .join('\n')}
      </style>
    </>
  )
}

function areaOf(section: Section): number {
  const { width, height } = shownSize(section)
  return width * height
}

function SectionView({ section, level, levels, ...props }: SectionsViewProps & { section: Section; level: number; levels: number }) {
  const { id, name, color, folded, position } = section
  const { on } = props
  const mark = props.marks.get(id)
  const count = props.counts.get(id) ?? 0
  const selected = props.selected.has(id)
  const { width, height } = shownSize(section)
  const place = { left: position.x, top: position.y, width, height, '--section': paints[color] } as CSSProperties
  const lit = props.lit.has(id) ? '' : undefined
  // Under all wires, whose hit areas lie at -1.
  const behind = level - levels - 1
  /** What moves the Section when dragged, and folds or unfolds it when double-clicked. */
  const grip = {
    onPointerDown: (event: PointerEvent) => on.press(event, id, 'move'),
    onDoubleClick: (event: { stopPropagation(): void }) => {
      // The canvas would zoom.
      event.stopPropagation()
      on.toggle(id)
    },
  }

  const frame = (
    <div
      className="section"
      role="group"
      aria-label={name}
      data-section={id}
      data-folded={folded ? '' : undefined}
      data-selected={selected ? '' : undefined}
      data-lit={lit}
      data-problem={mark?.severity}
      title={mark?.messages.join('\n')}
      style={{ ...place, zIndex: selected ? inFront + level : behind }}
      {...(folded && grip)}
    >
      <div className="section-bar" {...(!folded && grip)}>
        <button
          type="button"
          className="section-arrow"
          aria-label={folded ? 'Unfold Section' : 'Fold Section'}
          aria-expanded={!folded}
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          onClick={() => on.toggle(id)}
        >
          {folded ? '▸' : '▾'}
        </button>
        {props.naming === id ? (
          <NameBox name={name} done={(typed) => on.name(id, typed)} />
        ) : (
          <span
            className="section-name"
            onDoubleClick={(event) => {
              event.stopPropagation()
              on.startNaming(id)
            }}
          >
            {name}
          </span>
        )}
      </div>
      {folded && <div className="section-count">{count === 1 ? '1 Node' : `${count} Nodes`}</div>}
      {!folded &&
        edges.map(({ name: side, edge }) => (
          <div
            key={side}
            className="section-edge"
            data-side={side}
            onPointerDown={(event) => on.press(event, id, edge)}
            onDoubleClick={(event) => event.stopPropagation()}
          />
        ))}
    </div>
  )
  return (
    <>
      {frame}
      {!folded && selected && (
        <div className="section-area" data-section={id} data-lit={lit} style={{ ...place, zIndex: behind }}>
          {bands.map((side) => (
            <div key={side} className="section-band" data-side={side} onPointerDown={(event) => on.press(event, id, 'move')} />
          ))}
        </div>
      )}
    </>
  )
}

/** The box a name is typed in. Enter, or leaving the box, keeps what was typed; Escape does not. */
function NameBox(props: { name: string; done(name: string | null): void }) {
  // Taking the box away also makes it lose the focus, which must not count as a second answer.
  const answered = useRef(false)
  const answer = (name: string | null) => {
    if (answered.current) return
    answered.current = true
    props.done(name)
  }
  return (
    <input
      className="section-name-box"
      aria-label="Section name"
      defaultValue={props.name}
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onBlur={(event) => answer(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') answer(event.currentTarget.value)
        else if (event.key === 'Escape') answer(null)
      }}
    />
  )
}
