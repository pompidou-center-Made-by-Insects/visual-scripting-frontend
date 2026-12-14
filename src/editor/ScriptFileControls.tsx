import { useRef, useState, type ChangeEvent } from 'react'
import { newScript, parseScriptFile, SCRIPT_FILE_NAME, toScriptFile, type Script } from '../script'
import { downloadJson } from './download'
import type { ScriptStore } from './store'

/**
 * New, Open and Save: the Script as a file the artist keeps. (The Animation
 * is exported separately; it is for the Mobile and cannot be opened again.)
 */
export function ScriptFileControls(props: { store: ScriptStore }) {
  const { store } = props
  const fileInput = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string | null>(null)

  /**
   * The Script as it was last saved to, or opened from, a file, or started
   * new. A restored autosave was never saved to a file as far as this session
   * can tell, so it counts as unsaved unless it is still an untouched new Script.
   */
  const savedScript = useRef<Script | null>(isUntouched(store.get()) ? store.get() : null)

  const hasUnsavedWork = () => store.get() !== savedScript.current && !isUntouched(store.get())

  const replaceScript = (script: Script) => {
    savedScript.current = script
    store.update(() => script)
  }

  const startNew = () => {
    setProblem(null)
    if (
      hasUnsavedWork() &&
      !window.confirm('Start a new Script? The current Script has changes not saved to a file, and they will be lost.')
    ) {
      return
    }
    replaceScript(newScript())
  }

  const save = () => {
    setProblem(null)
    const script = store.get()
    downloadJson(SCRIPT_FILE_NAME, toScriptFile(script))
    savedScript.current = script
  }

  const open = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    // Cleared so that choosing the same file again is still a change.
    event.target.value = ''
    if (!file) return
    setProblem(null)

    let text: string
    try {
      text = await file.text()
    } catch {
      setProblem(`“${file.name}” could not be read. The current Script is unchanged.`)
      return
    }
    const parsed = parseScriptFile(text)
    if (!parsed.ok) {
      setProblem(`“${file.name}” could not be opened. ${parsed.message} The current Script is unchanged.`)
      return
    }
    if (
      hasUnsavedWork() &&
      !window.confirm(
        `Open “${file.name}”? The current Script has changes not saved to a file, and they will be lost.`,
      )
    ) {
      return
    }
    replaceScript(parsed.script)
  }

  return (
    <div className="script-file">
      <button type="button" title="Start a new Script" onClick={startNew}>
        New
      </button>
      <button type="button" title="Open a Script file" onClick={() => fileInput.current?.click()}>
        Open…
      </button>
      <button type="button" title={`Download the Script as a file (${SCRIPT_FILE_NAME}) to open again later`} onClick={save}>
        Save Script
      </button>
      <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={open} />
      {problem && (
        <div className="script-file-problem" role="alert">
          <span>{problem}</span>
          <button type="button" onClick={() => setProblem(null)}>
            Dismiss
          </button>
        </div>
      )}
    </div>
  )
}

/** Whether a Script is exactly what New gives: nothing would be lost by replacing it. */
function isUntouched(script: Script): boolean {
  return JSON.stringify(script) === JSON.stringify(newScript())
}
