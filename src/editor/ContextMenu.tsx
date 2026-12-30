import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'

/**
 * The menu that opens at the pointer. It shows whatever entries it is given;
 * what they are and what they do is decided by whoever opens it (`canvas/`).
 */

export type MenuEntry =
  | {
      kind: 'action'
      label: string
      shortcut?: string
      disabled?: boolean
      /** Why the item is greyed out, a sentence each, shown while it is pointed at or has the focus. With none, it is not greyed out. */
      disabledBecause?: string[]
      run(): void
    }
  | { kind: 'submenu'; label: string; entries: MenuEntry[] }
  | { kind: 'heading'; label: string }

export interface Menu {
  /** Where it opens, in pixels from the top left of the window. */
  at: { x: number; y: number }
  entries: MenuEntry[]
  /** Asks for the menu to be taken away. Called before the chosen action runs, or when nothing is chosen. */
  close(): void
}

export function ContextMenu({ menu }: { menu: Menu }) {
  const root = useRef<HTMLDivElement>(null)
  const { x, y } = menu.at

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node && root.current?.contains(event.target))) menu.close()
    }
    // While the press is on its way down: the canvas keeps some presses to itself.
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('resize', menu.close)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('resize', menu.close)
    }
  }, [menu])

  return (
    <div ref={root} onContextMenu={(event) => event.preventDefault()}>
      <MenuPanel
        label="Canvas menu"
        entries={menu.entries}
        beside={{ left: x, right: x, top: y, bottom: y }}
        focus="panel"
        close={menu.close}
      />
    </div>
  )
}

type Edges = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>

/** Places an element to the right of these edges, level with their top; to the left or upwards where there is no room. */
function usePlaceBeside(ref: RefObject<HTMLElement>, beside: Edges | null) {
  const { left, right, top, bottom } = beside ?? {}
  useLayoutEffect(() => {
    if (left === undefined || right === undefined || top === undefined || bottom === undefined) return
    const element = ref.current!
    const { width, height } = element.getBoundingClientRect()
    element.style.left = `${Math.max(0, right + width <= window.innerWidth ? right : left - width)}px`
    element.style.top = `${Math.max(0, top + height <= window.innerHeight ? top : bottom - height)}px`
  }, [ref, left, right, top, bottom])
}

function MenuPanel(props: {
  label: string
  entries: MenuEntry[]
  /** What the panel opens beside (`usePlaceBeside`). */
  beside: Edges
  /** Where the focus goes: opened with the pointer, a submenu leaves it where it is. */
  focus: 'panel' | 'first' | 'none'
  close(): void
  /** Goes back from a submenu to the menu it opened from. */
  back?(): void
}) {
  const { entries, beside, focus, close, back } = props
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState<{ index: number; beside: Edges; focus: 'first' | 'none' } | null>(null)

  usePlaceBeside(panel, beside)

  /** This panel's own items that take the focus, without those of an open submenu. */
  const items = () => [...panel.current!.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled)')]

  useLayoutEffect(() => {
    if (focus === 'panel') panel.current!.focus({ preventScroll: true })
    if (focus === 'first') items()[0]?.focus({ preventScroll: true })
  }, [focus])

  function openSubmenu(index: number, item: HTMLElement, focus: 'first' | 'none') {
    const { left, right, top, bottom } = item.getBoundingClientRect()
    setOpen({ index, beside: { left, right, top, bottom }, focus })
  }

  function onKeyDown(event: KeyboardEvent) {
    // The menu has the keyboard while it is open: no shortcut of the canvas acts behind it.
    event.stopPropagation()
    const all = items()
    const current = all.indexOf(document.activeElement as HTMLButtonElement)
    switch (event.key) {
      case 'Escape':
        close()
        break
      case 'ArrowDown':
        all[(current + 1) % all.length]?.focus()
        setOpen(null)
        break
      case 'ArrowUp':
        all[current <= 0 ? all.length - 1 : current - 1]?.focus()
        setOpen(null)
        break
      case 'ArrowRight': {
        const item = all[current]
        if (item?.ariaHasPopup) openSubmenu(Number(item.dataset.index), item, 'first')
        break
      }
      case 'ArrowLeft':
        back?.()
        break
      case 'Tab':
        // The focus stays in the menu.
        break
      default:
        // The browser's own keys work as ever: Enter and Space click the item, F5 reloads.
        return
    }
    event.preventDefault()
  }

  return (
    <div className="context-menu" role="menu" aria-label={props.label} tabIndex={-1} ref={panel} onKeyDown={onKeyDown}>
      {entries.map((entry, index) => {
        switch (entry.kind) {
          case 'heading':
            return <h3 key={index}>{entry.label}</h3>
          case 'action':
            if (entry.disabledBecause?.length) {
              return <ExplainedItem key={index} label={entry.label} reasons={entry.disabledBecause} onPoint={() => setOpen(null)} />
            }
            return (
              <button
                key={index}
                type="button"
                role="menuitem"
                disabled={entry.disabled}
                onPointerEnter={(event) => {
                  event.currentTarget.focus()
                  setOpen(null)
                }}
                onClick={() => {
                  close()
                  entry.run()
                }}
              >
                {entry.label}
                {entry.shortcut && <kbd aria-hidden="true">{entry.shortcut}</kbd>}
              </button>
            )
          case 'submenu':
            return (
              <button
                key={index}
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={open?.index === index}
                data-index={index}
                onPointerEnter={(event) => {
                  event.currentTarget.focus()
                  openSubmenu(index, event.currentTarget, 'none')
                }}
                // A click by keyboard has no `detail`.
                onClick={(event) => openSubmenu(index, event.currentTarget, event.detail === 0 ? 'first' : 'none')}
              >
                {entry.label}
                <span aria-hidden="true">▸</span>
              </button>
            )
        }
      })}
      {entries.map((entry, index) =>
        entry.kind === 'submenu' && open?.index === index ? (
          <MenuPanel
            key={index}
            label={entry.label}
            entries={entry.entries}
            beside={open.beside}
            focus={open.focus}
            close={close}
            back={() => {
              panel.current?.querySelector<HTMLElement>(`:scope > [data-index="${index}"]`)?.focus()
              setOpen(null)
            }}
          />
        ) : null,
      )}
    </div>
  )
}

/**
 * An item that is greyed out and says why. The browser gives a `disabled` button
 * neither the focus nor, reliably, the pointer, so this one is only marked as disabled.
 */
function ExplainedItem(props: { label: string; reasons: string[]; onPoint(): void }) {
  const { label, reasons, onPoint } = props
  const id = useId()
  const tooltip = useRef<HTMLDivElement>(null)
  /** Where the item is, while it has the focus. */
  const [focused, setFocused] = useState<Edges | null>(null)
  usePlaceBeside(tooltip, focused)

  return (
    <>
      <button
        type="button"
        role="menuitem"
        aria-disabled="true"
        aria-describedby={id}
        onPointerEnter={(event) => {
          event.currentTarget.focus()
          onPoint()
        }}
        onFocus={(event) => setFocused(event.currentTarget.getBoundingClientRect())}
        onBlur={() => setFocused(null)}
      >
        {label}
      </button>
      <div className="context-menu-reason" role="tooltip" id={id} ref={tooltip} hidden={!focused}>
        {reasons.map((reason) => (
          <p key={reason}>{reason}</p>
        ))}
      </div>
    </>
  )
}
