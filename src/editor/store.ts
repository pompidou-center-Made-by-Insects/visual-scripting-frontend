import { useSyncExternalStore } from 'react'
import type { Script } from '../script'

/**
 * Holds the Script being edited. The Script is the single source of truth:
 * the canvas and every panel render from it, and every edit goes through
 * `update` with an operation from the Script model.
 */
export interface ScriptStore {
  get(): Script
  /** Applies an edit. Listeners are told only if the edit returned a different Script. */
  update(edit: (script: Script) => Script): void
  subscribe(listener: () => void): () => void
}

export function createScriptStore(initial: Script): ScriptStore {
  let script = initial
  const listeners = new Set<() => void>()
  return {
    get: () => script,
    update(edit) {
      const next = edit(script)
      if (next === script) return
      script = next
      for (const listener of [...listeners]) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export function useScript(store: ScriptStore): Script {
  return useSyncExternalStore(store.subscribe, store.get)
}
