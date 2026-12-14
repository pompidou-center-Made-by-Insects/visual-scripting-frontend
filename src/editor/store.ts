import { useSyncExternalStore } from 'react'
import type { Script } from '../script'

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
  /** Goes back to the Script as it was before the last edit. Does nothing when there is none. */
  undo(): void
  /** Reapplies the edit last undone. Does nothing once a new edit has been made. */
  redo(): void
  canUndo(): boolean
  canRedo(): boolean
  subscribe(listener: () => void): () => void
}

/** How many edits can be undone. */
const historyLimit = 200
/** Edits with the same merge key this close together are one undo step. */
const mergeWindowMs = 1000

export function createScriptStore(initial: Script): ScriptStore {
  let script = initial
  /** Scripts to go back to, oldest first. */
  let past: Script[] = []
  /** Scripts undone, most recently undone last. */
  let future: Script[] = []
  let lastMerge: { key: string; at: number } | null = null
  const listeners = new Set<() => void>()

  const replace = (next: Script) => {
    script = next
    for (const listener of [...listeners]) listener()
  }

  return {
    get: () => script,
    update(edit, mergeKey) {
      const next = edit(script)
      if (next === script) return
      const now = Date.now()
      const merges = mergeKey !== undefined && lastMerge?.key === mergeKey && now - lastMerge.at < mergeWindowMs
      if (!merges) past = [...past, script].slice(-historyLimit)
      future = []
      lastMerge = mergeKey === undefined ? null : { key: mergeKey, at: now }
      replace(next)
    },
    undo() {
      const previous = past[past.length - 1]
      if (!previous) return
      past = past.slice(0, -1)
      future = [...future, script]
      lastMerge = null
      replace(previous)
    },
    redo() {
      const undone = future[future.length - 1]
      if (!undone) return
      future = future.slice(0, -1)
      past = [...past, script]
      lastMerge = null
      replace(undone)
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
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
