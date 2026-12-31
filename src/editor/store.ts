import { useSyncExternalStore } from 'react'
import { amendEdit, canRedo, canUndo, recordEdit, redoEdit, startHistory, undoEdit, type Script, type ScriptHistory } from '../script'

/**
 * Holds the Script being edited. The Script is the single source of truth:
 * the canvas and every panel render from it, and every edit goes through
 * `update` with an operation from the Script model.
 *
 * The store also remembers the Scripts it has held, so any edit can be undone
 * and redone. Undo and redo replace the Script like any other change, so
 * everything that renders from the store follows without knowing about them.
 */
export interface ScriptStore {
  get(): Script
  /**
   * Applies an edit. Listeners are told only if the edit returned a different Script.
   *
   * Each edit is one undo step, unless `mergeKey` is given: edits that follow
   * one another closely with the same key (typing in one field) undo together.
   */
  update(edit: (script: Script) => Script, mergeKey?: string): void
  /** Changes the Script as part of the last edit: undoing that one undoes both. For what follows from an edit by itself. */
  amend(change: (script: Script) => Script): void
  /** Goes back to the Script as it was before the last edit. Does nothing when there is none. */
  undo(): void
  /** Reapplies the edit last undone. Does nothing once a new edit has been made. */
  redo(): void
  canUndo(): boolean
  canRedo(): boolean
  subscribe(listener: () => void): () => void
}

/** The history itself is plain data from the Script model (`src/script/history.ts`); the store holds it and tells its listeners. */
export function createScriptStore(initial: Script): ScriptStore {
  let history = startHistory(initial)
  const listeners = new Set<() => void>()

  const replace = (next: ScriptHistory) => {
    if (next === history) return
    history = next
    for (const listener of [...listeners]) listener()
  }

  return {
    get: () => history.script,
    update: (edit, mergeKey) => replace(recordEdit(history, edit(history.script), Date.now(), mergeKey)),
    amend: (change) => replace(amendEdit(history, change(history.script))),
    undo: () => replace(undoEdit(history)),
    redo: () => replace(redoEdit(history)),
    canUndo: () => canUndo(history),
    canRedo: () => canRedo(history),
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export function useScript(store: ScriptStore): Script {
  return useSyncExternalStore(store.subscribe, store.get)
}

/** Whether there is anything to undo and to redo, for the toolbar. */
export function useHistory(store: ScriptStore): { canUndo: boolean; canRedo: boolean } {
  const canUndo = useSyncExternalStore(store.subscribe, store.canUndo)
  const canRedo = useSyncExternalStore(store.subscribe, store.canRedo)
  return { canUndo, canRedo }
}
