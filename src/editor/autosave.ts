import { parseScriptFile, serializeScriptFile, type Script } from '../script'
import type { ScriptStore } from './store'

/**
 * Browser autosave: the Script is kept in this browser's local storage as it
 * is edited, in the Script file format, and read back when the editor opens.
 */

const AUTOSAVE_KEY = 'mobile-script-editor.autosave'

/** How long after the last edit the Script is written, so a drag is one write and not hundreds. */
const AUTOSAVE_DELAY_MS = 300

/** The autosaved Script, or `null` if there is none or it cannot be read. */
export function loadAutosave(): Script | null {
  try {
    const text = window.localStorage.getItem(AUTOSAVE_KEY)
    if (text === null) return null
    const parsed = parseScriptFile(text)
    if (!parsed.ok) {
      console.warn(`The autosaved Script could not be restored. ${parsed.message}`)
      return null
    }
    return parsed.script
  } catch (error) {
    // Storage can be unavailable (blocked by the browser's privacy settings).
    console.warn('The autosaved Script could not be read.', error)
    return null
  }
}

/** Autosaves every change to the Script in the store. Returns a function that stops it. */
export function startAutosave(store: ScriptStore): () => void {
  let timer: number | undefined

  const write = () => {
    window.clearTimeout(timer)
    timer = undefined
    try {
      window.localStorage.setItem(AUTOSAVE_KEY, serializeScriptFile(store.get()))
    } catch (error) {
      console.warn('The Script could not be autosaved.', error)
    }
  }
  const schedule = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(write, AUTOSAVE_DELAY_MS)
  }
  /** Closing the tab must not lose the last edit to the delay. */
  const flush = () => {
    if (timer !== undefined) write()
  }

  const unsubscribe = store.subscribe(schedule)
  window.addEventListener('pagehide', flush)
  window.addEventListener('beforeunload', flush)
  return () => {
    unsubscribe()
    window.removeEventListener('pagehide', flush)
    window.removeEventListener('beforeunload', flush)
    flush()
  }
}
