import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import type { Problem } from '../../analyser/problems'
import { ContextMenu, type Menu } from '../ContextMenu'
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
  /** The context menu that is open. Each opening is counted, so that every one is a menu of its own. */
  const [open, setOpen] = useState<{ menu: Menu; count: number } | null>(null)

  useEffect(() => {
    if (!container.current) return
    let count = 0
    const canvas = createCanvas(container.current, store, (menu) => setOpen(menu && { menu, count: ++count }))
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

  return (
    <>
      <div className="canvas" ref={container} />
      {open && <ContextMenu key={open.count} menu={open.menu} />}
    </>
  )
}
