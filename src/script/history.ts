import type { Script } from './types'

/**
 * The undo and redo history: the Script being edited and the Scripts it has
 * been, as plain data. Each function returns a new history, or the one it was
 * given when there is nothing to do, so callers can compare by identity. Time
 * comes in as a number, so nothing here reads a clock.
 */
export interface ScriptHistory {
  /** The Script as it is now. */
  readonly script: Script
  /** Scripts to go back to, oldest first. */
  readonly past: readonly Script[]
  /** Scripts undone, most recently undone last. */
  readonly future: readonly Script[]
  /** The merge key and time of the last edit, if it had a key and nothing was undone or redone since. */
  readonly lastMerge: { readonly key: string; readonly at: number } | null
}

/** How many edits can be undone. */
const historyLimit = 200
/** Edits with the same merge key this close together are one undo step. */
const mergeWindowMs = 1000

export function startHistory(script: Script): ScriptHistory {
  return { script, past: [], future: [], lastMerge: null }
}

/**
 * Records an edit that made the Script `next`, at the time `now` in
 * milliseconds. It is one undo step, unless it follows an edit with the same
 * `mergeKey` closely, when the two undo together. It discards the redo steps.
 */
export function recordEdit(history: ScriptHistory, next: Script, now: number, mergeKey?: string): ScriptHistory {
  const { script, past, lastMerge } = history
  if (next === script) return history
  const merges = mergeKey !== undefined && lastMerge?.key === mergeKey && now - lastMerge.at < mergeWindowMs
  return {
    script: next,
    past: merges ? past : [...past, script].slice(-historyLimit),
    future: [],
    lastMerge: mergeKey === undefined ? null : { key: mergeKey, at: now },
  }
}

/** Makes the last edit have ended in `next` instead, for what follows from it and is not an edit of the artist's own. */
export function amendEdit(history: ScriptHistory, next: Script): ScriptHistory {
  return next === history.script ? history : { ...history, script: next }
}

export function canUndo(history: ScriptHistory): boolean {
  return history.past.length > 0
}

export function canRedo(history: ScriptHistory): boolean {
  return history.future.length > 0
}

/** Goes back to the Script as it was before the last edit. */
export function undoEdit(history: ScriptHistory): ScriptHistory {
  const { script, past, future } = history
  const previous = past.at(-1)
  if (!previous) return history
  return { script: previous, past: past.slice(0, -1), future: [...future, script], lastMerge: null }
}

/** Reapplies the edit last undone. */
export function redoEdit(history: ScriptHistory): ScriptHistory {
  const { script, past, future } = history
  const undone = future.at(-1)
  if (!undone) return history
  return { script: undone, past: [...past, script], future: future.slice(0, -1), lastMerge: null }
}
