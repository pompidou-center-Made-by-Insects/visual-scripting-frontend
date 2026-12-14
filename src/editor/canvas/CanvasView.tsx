import { useEffect, useRef, type MutableRefObject } from 'react'
import type { Problem } from '../../analyser/problems'
import type { ScriptStore } from '../store'
import { createCanvas, type Canvas } from './createCanvas'

/**
 * Mounts the canvas. `canvasRef` gives the rest of the editor a handle on it;
 * the Nodes that `problems` belong to are marked.
 */
export function CanvasView(props: {
  store: ScriptStore
  canvasRef: MutableRefObject<Canvas | null>
  problems: Problem[]
}) {
  const { store, canvasRef, problems } = props
  const container = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!container.current) return
    const canvas = createCanvas(container.current, store)
    canvasRef.current = canvas
    return () => {
      canvasRef.current = null
      canvas.destroy()
    }
  }, [store, canvasRef])

  // After the effect above, so the canvas exists.
  useEffect(() => {
    canvasRef.current?.markProblems(problems)
  }, [store, canvasRef, problems])

  return <div className="canvas" ref={container} />
}
