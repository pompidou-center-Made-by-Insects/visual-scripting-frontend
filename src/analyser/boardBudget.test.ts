import { describe, expect, it } from 'vitest'
import { unoR3, type BoardProfile } from '../boards/profiles'
import { analyse } from './analyse'
import { dataWire, node, script, wire } from './testing'

/** A board small enough to fill in a test: three Nodes of flash, three Paths at once. */
const smallBoard: BoardProfile = { ...unoR3, animationFlashBytes: 30, flashBytesPerNode: 10, maxPaths: 3 }

const start = node('start', 'start', {})
const wait = (id: string, seconds = 1) => node(id, 'wait', { duration: seconds })

/** Start, then the given number of Waits one after another: a single Path. */
const chainOf = (waits: number) => {
  const ids = Array.from({ length: waits }, (_, i) => `w${i}`)
  return script({
    nodes: [start, ...ids.map((id) => wait(id))],
    wires: ids.map((id, i) => wire(i === 0 ? 'start' : ids[i - 1]!, id)),
  })
}

/** Start with the given number of Waits wired to it, all begun together. */
const forkOf = (paths: number) => {
  const ids = Array.from({ length: paths }, (_, i) => `p${i}`)
  return script({ nodes: [start, ...ids.map((id) => wait(id))], wires: ids.map((id) => wire('start', id)) })
}

const budgetErrors = (analysis: ReturnType<typeof analyse>) =>
  analysis.problems.filter((problem) => problem.kind === 'overFlashBudget' || problem.kind === 'overPathBudget')

describe('estimated flash use', () => {
  it('is the number of exported Nodes times the per-Node size of the board, given with the limit', () => {
    const { boardBudget } = analyse(chainOf(1), smallBoard)

    expect(boardBudget?.flash).toEqual({ estimatedBytes: 20, limitBytes: 30 })
  })

  it('does not count Nodes that are not connected to Start, nor the Value Nodes inlined into others', () => {
    const { boardBudget } = analyse(
      script({
        nodes: [start, wait('held'), wait('stray'), wait('stray too'), node('range', 'randomNumber', { min: 1, max: 2 })],
        wires: [wire('start', 'held'), wire('stray', 'stray too'), dataWire('range', 'held', 'duration')],
      }),
      smallBoard,
    )

    expect(boardBudget?.flash.estimatedBytes).toBe(20)
  })

  it('fits, and exports, under the limit', () => {
    const analysis = analyse(chainOf(1), smallBoard)

    expect(budgetErrors(analysis)).toEqual([])
    expect(analysis.animation).not.toBeNull()
  })

  it('fits, and exports, exactly at the limit', () => {
    const analysis = analyse(chainOf(2), smallBoard)

    expect(analysis.boardBudget?.flash).toEqual({ estimatedBytes: 30, limitBytes: 30 })
    expect(budgetErrors(analysis)).toEqual([])
    expect(analysis.animation).not.toBeNull()
  })

  it('is an error that blocks export over the limit', () => {
    const analysis = analyse(chainOf(3), smallBoard)

    expect(analysis.boardBudget?.flash).toEqual({ estimatedBytes: 40, limitBytes: 30 })
    expect(budgetErrors(analysis)).toEqual([
      {
        severity: 'error',
        kind: 'overFlashBudget',
        message:
          'The Script is too large for the Arduino Uno R3: its 4 Nodes take an estimated 40 bytes of flash, and the board has room for 30. Remove Nodes to fit.',
      },
    ])
    expect(analysis.animation).toBeNull()
  })

  it('lists the error with the other errors, before any warning', () => {
    const { problems } = analyse(
      script({
        nodes: [start, wait('a'), wait('b'), wait('c'), wait('stray')],
        wires: [wire('start', 'a'), wire('a', 'b'), wire('b', 'c')],
      }),
      smallBoard,
    )

    expect(problems.map((problem) => problem.kind)).toEqual(['overFlashBudget', 'unreachable'])
  })
})

describe('a Script with no Start, or several', () => {
  it('has no board budget, since there is nowhere to count from', () => {
    expect(analyse(script({ nodes: [wait('a')] }), smallBoard).boardBudget).toBeNull()
    expect(analyse(script({ nodes: [start, node('other', 'start', {})] }), smallBoard).boardBudget).toBeNull()
  })
})
