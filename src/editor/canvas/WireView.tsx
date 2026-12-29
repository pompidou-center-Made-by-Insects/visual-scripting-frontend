import type { ComponentProps } from 'react'
import { Presets } from 'rete-react-plugin'

const { Connection, useConnection } = Presets.classic

/**
 * A wire: Rete's own line, over a wider invisible one that makes it easy to
 * point at. The line that follows the pointer during a drag (`isPseudo`) goes
 * without, so as not to cover the sockets it is dragged over.
 */
export function WireView(props: ComponentProps<typeof Connection>) {
  const { path } = useConnection()
  const { isPseudo } = props.data as { isPseudo?: boolean }
  return (
    <>
      {path && !isPseudo && (
        <svg className="wire-hit-area">
          <path d={path} />
        </svg>
      )}
      <Connection {...props} />
    </>
  )
}
