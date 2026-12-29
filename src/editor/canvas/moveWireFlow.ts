import type { BaseSchemes } from 'rete'
import { Flow, type SocketData } from 'rete-connection-plugin'
import type { Wire } from '../../script'

type PickParams = Parameters<Flow<BaseSchemes, never[]>['pick']>[0]
type Context<Schemes extends BaseSchemes, K extends unknown[]> = Parameters<Flow<Schemes, K>['pick']>[1]

/**
 * Dragging a wire off the input it goes into.
 *
 * Rete's own flow removes the wire when the drag starts and adds another when
 * it ends, which would be two edits. This one changes nothing until the drop,
 * and leaves what the drop means to the canvas.
 */
export class MoveWireFlow<Schemes extends BaseSchemes, K extends unknown[]> extends Flow<Schemes, K> {
  /** The output the wire leaves by, while the wire is being dragged. */
  private origin: SocketData | undefined

  constructor(
    private readonly wire: Wire,
    private readonly on: {
      lift(): void
      /** `to` is the input the wire was dropped on, or null if it was dropped anywhere else. */
      drop(to: Wire['to'] | null): void
    },
  ) {
    super()
  }

  async pick({ socket, event }: PickParams, context: Context<Schemes, K>): Promise<void> {
    if (event === 'up') {
      this.finish(socket.side === 'input' ? { nodeId: socket.nodeId, input: socket.key } : null)
      return
    }
    if (this.origin) return
    const { from } = this.wire
    this.origin = [...context.socketsCache.values()].find(
      (other) => other.side === 'output' && other.nodeId === from.nodeId && other.key === from.output,
    )
    if (this.origin) this.on.lift()
  }

  /** Where Rete draws the dragged wire from. */
  getPickedSocket(): SocketData | undefined {
    return this.origin
  }

  /** The pointer was let go away from any socket. */
  drop(): void {
    this.finish(null)
  }

  private finish(to: Wire['to'] | null) {
    if (!this.origin) return
    this.origin = undefined
    this.on.drop(to)
  }
}
