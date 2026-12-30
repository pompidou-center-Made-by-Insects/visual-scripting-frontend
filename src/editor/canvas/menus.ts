import { catalogByCategory, categoryLabels, type NodeType, type Wire } from '../../script'
import type { MenuEntry } from '../ContextMenu'

/** What the canvas's context menus hold. What each entry does is handed in by the canvas (`createCanvas`). */

/** The menu on a Node. It is all greyed out when it would act on Start alone, which can be neither copied nor removed. */
export function nodeMenu(
  nodeIds: string[],
  disabled: boolean,
  on: Record<'cut' | 'copy' | 'remove', (nodeIds: string[]) => void>,
): MenuEntry[] {
  return [
    { kind: 'action', label: 'Cut', shortcut: 'Ctrl+X', disabled, run: () => on.cut(nodeIds) },
    { kind: 'action', label: 'Copy', shortcut: 'Ctrl+C', disabled, run: () => on.copy(nodeIds) },
    { kind: 'action', label: 'Delete', shortcut: 'Del', disabled, run: () => on.remove(nodeIds) },
  ]
}

export function wireMenu(wire: Wire, remove: (wire: Wire) => void): MenuEntry[] {
  return [{ kind: 'action', label: 'Delete', shortcut: 'Del', run: () => remove(wire) }]
}

/** The menu on empty canvas. Paste is greyed out while nothing has been copied. */
export function emptyCanvasMenu(canPaste: boolean, on: { paste(): void; add(type: NodeType): void }): MenuEntry[] {
  return [
    { kind: 'action', label: 'Paste', shortcut: 'Ctrl+V', disabled: !canPaste, run: on.paste },
    ...addNodeMenu(() => true, on.add),
  ]
}

/** The Nodes that can be added, of those offered: a submenu for each category that has any. */
export function addNodeMenu(offered: (type: NodeType) => boolean, add: (type: NodeType) => void): MenuEntry[] {
  const submenus = catalogByCategory().flatMap(({ category, definitions }): MenuEntry[] => {
    const entries = definitions
      .filter((definition) => definition.userManaged && offered(definition.type))
      .map((definition): MenuEntry => ({ kind: 'action', label: definition.label, run: () => add(definition.type) }))
    return entries.length > 0 ? [{ kind: 'submenu', label: categoryLabels[category], entries }] : []
  })
  return [{ kind: 'heading', label: 'Add Node' }, ...submenus]
}
