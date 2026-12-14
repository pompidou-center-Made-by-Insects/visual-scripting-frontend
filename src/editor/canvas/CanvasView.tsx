import { useEffect, useRef, type MutableRefObject } from 'react'
import type { ScriptStore } from '../store'
import { createCanvas, type Canvas } from './createCanvas'

/** Mounts the canvas. `canvasRef` gives the rest of the editor a handle on it. */
export function CanvasView(props: { store: ScriptStore; canvasRef: MutableRefObject<Canvas | null> }) {
  const { store, canvasRef } = props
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

  return <div className="canvas" ref={container} />
}
