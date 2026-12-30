import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'

/**
 * The menu that opens at the pointer. It shows whatever entries it is given;
 * what they are and what they do is decided by whoever opens it (`canvas/`).
 */

export type MenuEntry =
  | { kind: 'action'; label: string; shortcut?: string; disabled?: boolean; run(): void }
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

function MenuPanel(props: {
  label: string
  entries: MenuEntry[]
  /** What the panel opens to the right of, level with its top; to the left or upwards where there is no room. */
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

  useLayoutEffect(() => {
    const element = panel.current!
    const { width, height } = element.getBoundingClientRect()
    const left = beside.right + width <= window.innerWidth ? beside.right : beside.left - width
    const top = beside.top + height <= window.innerHeight ? beside.top : beside.bottom - height
    element.style.left = `${Math.max(0, left)}px`
    element.style.top = `${Math.max(0, top)}px`
  }, [beside.left, beside.right, beside.top, beside.bottom])

  /** This panel's own items that can be chosen, without those of an open submenu. */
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
