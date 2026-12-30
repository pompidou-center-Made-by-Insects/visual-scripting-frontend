import { describe, expect, it } from 'vitest'
import { unoR3, type BoardProfile } from '../boards/profiles'
import { BODY, DONE } from '../script/catalog'
import { analyse } from './analyse'
import { dataWire, node, script, wire } from './testing'

/** A board small enough to fill in a test: three Nodes of flash, three Paths at once. */
const smallBoard: BoardProfile = { ...unoR3, animationFlashBytes: 30, flashBytesPerNode: 10, maxPaths: 3 }

const start = node('start', 'start', {})
const wait = (id: string, seconds = 1) => node(id, 'wait', { duration: seconds })

const waitForAll = (id: string) => node(id, 'waitForAll', {})
const repeat = (id: string, count = 2) => node(id, 'repeat', { count })

/** A Random Choice whose options are named by the keys, with the given weights. */
const choice = (id: string, weights: Record<string, number>) =>
  node(id, 'randomChoice', { options: Object.entries(weights).map(([option, weight]) => ({ id: option, weight })) })

/** Waits with the given ids. */
const waits = (...ids: string[]) => ids.map((id) => wait(id))
/** Wires from one Node to each of several, begun together, by the given output. */
const fork = (from: string, to: string[], output?: string) => to.map((id) => wire(from, id, output))
/** Wires from each of several Nodes into one. */
const into = (to: string, from: string[]) => from.map((id) => wire(id, to))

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

  it('does not count Nodes that are not connected to Start, nor Value Nodes and the steps that draw their shared numbers', () => {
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

const mostPaths = (s: Parameters<typeof analyse>[0]) => analyse(s, smallBoard).boardBudget?.paths.most

describe('the most Paths running at once', () => {
  it('is one for Nodes wired one after another, given with the limit of the board', () => {
    expect(analyse(chainOf(2), smallBoard).boardBudget?.paths).toEqual({ most: 1, limit: 3 })
  })

  it('adds a Path for every wire begun together', () => {
    expect(mostPaths(forkOf(2))).toBe(2)
  })

  it('adds up forks further along, each Path that splits being replaced by those it begins', () => {
    // Start begins a and b; a then begins c, d and e, while b may still be running.
    const s = script({
      nodes: [start, wait('a'), wait('b', 60), wait('c'), wait('d'), wait('e')],
      wires: [wire('start', 'a'), wire('start', 'b'), wire('a', 'c'), wire('a', 'd'), wire('a', 'e')],
    })

    expect(mostPaths(s)).toBe(4)
  })

  it('counts a Node twice when two Paths running at once both lead to it', () => {
    // a and b both go on to the fork, so its two Paths can be running twice over.
    const s = script({
      nodes: [start, wait('a'), wait('b'), node('fork', 'setBrightness', { target: { kind: 'mobile' }, value: 0, duration: 0, easing: 'linear' }), wait('c'), wait('d')],
      wires: [wire('start', 'a'), wire('start', 'b'), wire('a', 'fork'), wire('b', 'fork'), wire('fork', 'c'), wire('fork', 'd')],
    })

    expect(mostPaths(s)).toBe(4)
  })

  it('does not count Paths begun by Nodes that are not connected to Start', () => {
    const s = script({
      nodes: [start, wait('a'), wait('stray'), wait('x'), wait('y'), wait('z')],
      wires: [wire('start', 'a'), wire('stray', 'x'), wire('stray', 'y'), wire('stray', 'z')],
    })

    expect(mostPaths(s)).toBe(1)
  })

  it('fits, and exports, under the limit', () => {
    const analysis = analyse(forkOf(2), { ...smallBoard, animationFlashBytes: 1000 })

    expect(budgetErrors(analysis)).toEqual([])
    expect(analysis.animation).not.toBeNull()
  })

  it('fits, and exports, exactly at the limit', () => {
    const analysis = analyse(forkOf(3), { ...smallBoard, animationFlashBytes: 1000 })

    expect(analysis.boardBudget?.paths).toEqual({ most: 3, limit: 3 })
    expect(budgetErrors(analysis)).toEqual([])
    expect(analysis.animation).not.toBeNull()
  })

  it('is an error that blocks export over the limit', () => {
    const analysis = analyse(forkOf(4), { ...smallBoard, animationFlashBytes: 1000 })

    expect(analysis.boardBudget?.paths).toEqual({ most: 4, limit: 3 })
    expect(budgetErrors(analysis)).toEqual([
      {
        severity: 'error',
        kind: 'overPathBudget',
        message:
          'The Script can have 4 Paths running at once, and the Arduino Uno R3 can run 3. Run fewer Paths side by side.',
      },
    ])
    expect(analysis.animation).toBeNull()
  })
})

describe('the most Paths at once through a Random Choice', () => {
  it('counts only the busiest option, since exactly one of them runs', () => {
    const s = script({
      nodes: [start, choice('pick', { few: 1, many: 1 }), ...waits('f1', 'f2', 'm1', 'm2', 'm3')],
      wires: [wire('start', 'pick'), ...fork('pick', ['f1', 'f2'], 'few'), ...fork('pick', ['m1', 'm2', 'm3'], 'many')],
    })

    expect(mostPaths(s)).toBe(3)
  })

  it('adds the busiest option to a Path running beside the Random Choice', () => {
    const s = script({
      nodes: [start, wait('beside', 60), choice('pick', { few: 1, many: 1 }), ...waits('f1', 'm1', 'm2', 'm3')],
      wires: [
        wire('start', 'beside'),
        wire('start', 'pick'),
        wire('pick', 'f1', 'few'),
        ...fork('pick', ['m1', 'm2', 'm3'], 'many'),
      ],
    })

    expect(mostPaths(s)).toBe(4)
  })

  it('is one Path for a Random Choice whose options lead nowhere', () => {
    const s = script({ nodes: [start, choice('pick', { a: 1, b: 1 })], wires: [wire('start', 'pick')] })

    expect(mostPaths(s)).toBe(1)
  })
})

describe('the most Paths at once through a Repeat', () => {
  it('never counts Body alongside Done: the busier of the two', () => {
    const s = script({
      nodes: [start, repeat('again'), ...waits('b1', 'b2', 'd1', 'd2', 'd3')],
      wires: [wire('start', 'again'), ...fork('again', ['b1', 'b2'], BODY), ...fork('again', ['d1', 'd2', 'd3'], DONE)],
    })

    expect(mostPaths(s)).toBe(3)
  })

  it('counts a busy Body once, however many passes it runs', () => {
    const s = script({
      nodes: [start, repeat('again', 50), ...waits('b1', 'b2', 'b3', 'd1')],
      wires: [wire('start', 'again'), ...fork('again', ['b1', 'b2', 'b3'], BODY), wire('again', 'd1', DONE)],
    })

    expect(mostPaths(s)).toBe(3)
  })

  it('adds the Repeat to a Path running beside it', () => {
    const s = script({
      nodes: [start, wait('beside', 60), repeat('again'), ...waits('b1', 'b2', 'd1')],
      wires: [
        wire('start', 'beside'),
        wire('start', 'again'),
        ...fork('again', ['b1', 'b2'], BODY),
        wire('again', 'd1', DONE),
      ],
    })

    expect(mostPaths(s)).toBe(3)
  })
})

describe('the most Paths at once through a Wait for All', () => {
  it('brings the Paths it waits for back to one', () => {
    const s = script({
      nodes: [start, ...waits('a', 'b', 'c'), waitForAll('all'), wait('after')],
      wires: [...fork('start', ['a', 'b', 'c']), ...into('all', ['a', 'b', 'c']), wire('all', 'after')],
    })

    expect(mostPaths(s)).toBe(3)
  })

  it('does not count the Paths it waited for alongside those it goes on to begin', () => {
    // Two Paths before the Wait for All, three after it: never five, nor four.
    const s = script({
      nodes: [start, ...waits('a', 'b'), waitForAll('all'), ...waits('c', 'd', 'e')],
      wires: [...fork('start', ['a', 'b']), ...into('all', ['a', 'b']), ...fork('all', ['c', 'd', 'e'])],
    })

    expect(mostPaths(s)).toBe(3)
  })

  it('still counts a Path that runs beside it and is not waited for', () => {
    // "beside" may still be running when the Wait for All goes on to begin four Paths.
    const s = script({
      nodes: [start, ...waits('a', 'b'), wait('beside', 60), waitForAll('all'), ...waits('c', 'd', 'e', 'f')],
      wires: [
        ...fork('start', ['a', 'b', 'beside']),
        ...into('all', ['a', 'b']),
        ...fork('all', ['c', 'd', 'e', 'f']),
      ],
    })

    expect(mostPaths(s)).toBe(5)
  })

  it('still counts a Path that split off one of those it waits for', () => {
    // "a" begins both a Path to the Wait for All and "tail", which nothing waits for.
    const s = script({
      nodes: [start, ...waits('a', 'b'), wait('tail', 60), waitForAll('all'), ...waits('c', 'd', 'e')],
      wires: [
        ...fork('start', ['a', 'b']),
        wire('a', 'all'),
        wire('a', 'tail'),
        wire('b', 'all'),
        ...fork('all', ['c', 'd', 'e']),
      ],
    })

    expect(mostPaths(s)).toBe(4)
  })

  it('brings Paths back to one at each of two Wait for Alls in a row', () => {
    const s = script({
      nodes: [start, ...waits('a', 'b'), waitForAll('first'), ...waits('c', 'd', 'e'), waitForAll('second'), ...waits('f', 'g')],
      wires: [
        ...fork('start', ['a', 'b']),
        ...into('first', ['a', 'b']),
        ...fork('first', ['c', 'd', 'e']),
        ...into('second', ['c', 'd', 'e']),
        ...fork('second', ['f', 'g']),
      ],
    })

    expect(mostPaths(s)).toBe(3)
  })

  it('counts a Wait for All inside a Repeat Body like any other', () => {
    const s = script({
      nodes: [start, repeat('again'), ...waits('a', 'b'), waitForAll('all'), ...waits('c', 'd', 'e'), wait('done')],
      wires: [
        wire('start', 'again'),
        ...fork('again', ['a', 'b'], BODY),
        ...into('all', ['a', 'b']),
        ...fork('all', ['c', 'd', 'e']),
        wire('again', 'done', DONE),
      ],
    })

    expect(mostPaths(s)).toBe(3)
  })

  it('counts a Wait for All reached through every option of a Random Choice', () => {
    // Whichever option runs, one Path reaches "met", which goes on to the Wait for All.
    const s = script({
      nodes: [start, wait('a'), choice('pick', { x: 1, y: 1 }), ...waits('x1', 'y1', 'met'), waitForAll('all'), ...waits('c', 'd', 'e')],
      wires: [
        ...fork('start', ['a', 'pick']),
        wire('pick', 'x1', 'x'),
        wire('pick', 'y1', 'y'),
        ...into('met', ['x1', 'y1']),
        ...into('all', ['a', 'met']),
        ...fork('all', ['c', 'd', 'e']),
      ],
    })

    expect(mostPaths(s)).toBe(3)
  })

  it('still counts what follows a Wait for All that might never complete', () => {
    const s = script({
      nodes: [start, ...waits('a', 'b'), choice('pick', { on: 1, off: 1 }), waitForAll('all'), ...waits('c', 'd', 'e')],
      wires: [
        ...fork('start', ['a', 'b']),
        wire('b', 'pick'),
        wire('a', 'all'),
        wire('pick', 'all', 'on'),
        ...fork('all', ['c', 'd', 'e']),
      ],
    })

    expect(analyse(s, smallBoard).problems.map((problem) => problem.kind)).toContain('waitForAllMightNotComplete')
    expect(mostPaths(s)).toBe(3)
  })
})

describe('a Script file whose wires lead back round to a Node', () => {
  it('is over the Path limit of any board, since there is no end to what may run', () => {
    const analysis = analyse(
      script({ nodes: [start, ...waits('a', 'b')], wires: [wire('start', 'a'), wire('a', 'b'), wire('b', 'a')] }),
      unoR3,
    )

    expect(analysis.boardBudget?.paths.most).toBe(Infinity)
    expect(budgetErrors(analysis).map((problem) => problem.kind)).toEqual(['overPathBudget'])
    expect(analysis.animation).toBeNull()
  })
})

describe('the Arduino Uno R3', () => {
  it('has room for a Script for the Mobile as built: a Path for each of its five Cocoons', () => {
    const analysis = analyse(forkOf(5), unoR3)

    expect(analysis.boardBudget).toEqual({
      nodes: 6,
      flash: { estimatedBytes: 192, limitBytes: 8192 },
      paths: { most: 5, limit: 16 },
    })
    expect(analysis.problems).toEqual([])
  })
})
