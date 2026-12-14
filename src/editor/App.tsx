import { useEffect, useMemo, useRef } from 'react'
import { analyse } from '../analyser/analyse'
import { unoR3 } from '../boards/profiles'
import { addNode, newScript, type NodeType } from '../script'
import { BoardBudgetPanel } from './BoardBudgetPanel'
import { CanvasView } from './canvas/CanvasView'
import type { Canvas } from './canvas/createCanvas'
import { CatalogPanel } from './CatalogPanel'
import { downloadJson } from './download'
import { LoopLengthPanel } from './LoopLengthPanel'
import { loadAutosave, startAutosave } from './autosave'
import { ScriptFileControls } from './ScriptFileControls'
import { MobileSetupPanel } from './MobileSetupPanel'
import { ProblemsPanel } from './ProblemsPanel'
import { createScriptStore, useHistory, useScript } from './store'

export function App() {
  // The editor opens on the Script the artist left in this browser, if there is one.
  const store = useMemo(() => createScriptStore(loadAutosave() ?? newScript()), [])
  useEffect(() => startAutosave(store), [store])
  const script = useScript(store)
  const { canUndo, canRedo } = useHistory(store)
  const canvas = useRef<Canvas | null>(null)

  // Everything the editor shows about the Script comes from this one call.
  const analysis = useMemo(() => analyse(script, unoR3), [script])
  const { animation, problems, loopLength, boardBudget } = analysis
  const hasErrors = problems.some((problem) => problem.severity === 'error')

  const add = (type: NodeType) => {
    const position = canvas.current?.placeForNewNode() ?? { x: 0, y: 0 }
    store.update((s) => addNode(s, type, position))
  }

  return (
    <div className="app">
      <header className="toolbar">
        <h1>Mobile Script Editor</h1>
        <div className="history">
          <button type="button" disabled={!canUndo} title="Undo (Ctrl+Z)" onClick={store.undo}>
            Undo
          </button>
          <button type="button" disabled={!canRedo} title="Redo (Ctrl+Shift+Z or Ctrl+Y)" onClick={store.redo}>
            Redo
          </button>
        </div>
        <ScriptFileControls store={store} />
        <button
          type="button"
          className="primary"
          disabled={!animation}
          title={
            animation
              ? 'Download the Animation JSON'
              : hasErrors
                ? 'Fix the errors in the problems list before exporting'
                : 'Fill in every field before exporting'
          }
          onClick={() => animation && downloadJson('animation.json', animation)}
        >
          Export Animation
        </button>
      </header>
      <div className="workspace">
        <CatalogPanel onAdd={add} />
        <CanvasView store={store} canvasRef={canvas} problems={problems} />
        <div className="sidebar">
          <MobileSetupPanel store={store} />
          <LoopLengthPanel loopLength={loopLength} />
          <BoardBudgetPanel board={unoR3} boardBudget={boardBudget} />
          <ProblemsPanel problems={problems} />
        </div>
      </div>
    </div>
  )
}
