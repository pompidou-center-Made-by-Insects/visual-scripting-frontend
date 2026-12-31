import {
  catalogByCategory,
  categoryLabels,
  expansionOf,
  isEffect,
  sectionColors,
  type NodeType,
  type Script,
  type Section,
  type SectionColor,
  type Wire,
} from '../../script'
import type { MenuEntry } from '../ContextMenu'

/** What the canvas's context menus hold. What each entry does is handed in by the canvas (`createCanvas`). */

/** What can be done with the Nodes and Sections selected. */
type OnSelection = Record<'cut' | 'copy' | 'remove' | 'putInSection', (ids: string[]) => void>

/**
 * The menu on a Node, for all that is selected. Cut, Copy and Delete are greyed out when they would act on
 * Start alone, which can be neither copied nor removed. `expand` is what `expandItem` gives for the Node.
 */
export function nodeMenu(
  nodeIds: string[],
  disabled: boolean,
  on: OnSelection,
  expand: MenuEntry[],
): MenuEntry[] {
  return [
    { kind: 'action', label: 'Cut', shortcut: 'Ctrl+X', disabled, run: () => on.cut(nodeIds) },
    { kind: 'action', label: 'Copy', shortcut: 'Ctrl+C', disabled, run: () => on.copy(nodeIds) },
    { kind: 'action', label: 'Delete', shortcut: 'Del', disabled, run: () => on.remove(nodeIds) },
    { kind: 'action', label: 'Put in a Section', run: () => on.putInSection(nodeIds) },
    ...expand,
  ]
}

const colorLabels: Record<SectionColor, string> = {
  blue: 'Blue',
  green: 'Green',
  yellow: 'Yellow',
  orange: 'Orange',
  pink: 'Pink',
  purple: 'Purple',
}

/**
 * The menu on a Section. Cut, Copy and Delete are for all that is selected, the rest for this Section. Delete
 * takes what is inside along from a folded Section and leaves it in an open one; the item after it does the other.
 */
export function sectionMenu(
  section: Section,
  selected: string[],
  on: OnSelection & {
    rename(): void
    toggle(): void
    recolor(color: SectionColor): void
    removeWithContents(): void
    removeAlone(): void
  },
): MenuEntry[] {
  return [
    { kind: 'action', label: 'Rename', shortcut: 'F2', run: on.rename },
    { kind: 'action', label: section.folded ? 'Unfold' : 'Fold', run: on.toggle },
    {
      kind: 'submenu',
      label: 'Colour',
      entries: sectionColors.map((color) => ({ kind: 'action', label: colorLabels[color], run: () => on.recolor(color) })),
    },
    { kind: 'action', label: 'Cut', shortcut: 'Ctrl+X', run: () => on.cut(selected) },
    { kind: 'action', label: 'Copy', shortcut: 'Ctrl+C', run: () => on.copy(selected) },
    { kind: 'action', label: 'Put in a Section', run: () => on.putInSection(selected) },
    { kind: 'action', label: 'Delete', shortcut: 'Del', run: () => on.remove(selected) },
    section.folded
      ? { kind: 'action', label: 'Delete Section only', run: on.removeAlone }
      : { kind: 'action', label: 'Delete with everything inside', run: on.removeWithContents },
  ]
}

/** Expand, for the menu on an Effect, and nothing for any other Node. While it is impossible or ambiguous it is greyed out and says why. */
export function expandItem(script: Script, nodeId: string, selected: string[], expand: (nodeId: string) => void): MenuEntry[] {
  const effect = script.nodes.find((node) => node.id === nodeId)
  if (!effect || !isEffect(effect)) return []
  const expansion = expansionOf(script, effect)
  let reasons = expansion.ok ? [] : expansion.reasons
  if (selected.length > 1) reasons = ['Several Nodes are selected. Select only the Effect to expand.']
  return [{ kind: 'action', label: 'Expand', disabledBecause: reasons, run: () => expand(nodeId) }]
}

export function wireMenu(wire: Wire, remove: (wire: Wire) => void): MenuEntry[] {
  return [{ kind: 'action', label: 'Delete', shortcut: 'Del', run: () => remove(wire) }]
}

/** The menu on empty canvas. Paste is greyed out while nothing has been copied. */
export function emptyCanvasMenu(canPaste: boolean, on: { paste(): void; addSection(): void; add(type: NodeType): void }): MenuEntry[] {
  return [
    { kind: 'action', label: 'Paste', shortcut: 'Ctrl+V', disabled: !canPaste, run: on.paste },
    ...addNodeMenu(() => true, on.add),
    { kind: 'action', label: 'Add Section', run: on.addSection },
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
