import { describe, expect, it } from 'vitest'
import { unoR3 } from '../../boards/profiles'
import { BODY } from '../../script/catalog'
import type { Script, Target } from '../../script/types'
import { analyse, type Analysis } from '../analyse'
import type { AnalysedNode, AnalysedScript } from '../effects'
import { exportAnimation } from '../exportAnimation'
import { flowOf } from '../flow'
import { dataWire, node, script, wire } from '../testing'
import { contradictionsIn, failureText, fuzz } from './comparison'
import { seededRandom } from './random'

/** What the comparison finds when the Analyser is made to say something else about the Script. */
const foundIn = (s: Script, says: (truth: Analysis) => Partial<Analysis> = () => ({})) => {
  const truth = analyse(s, unoR3)
  return contradictionsIn(s, { ...truth, ...says(truth) }, 50, seededRandom(1)).contradictions
}

/** Accepted whatever the Analyser says of it: the Animation as it would be, and a Loop Length that fits anything. */
const accepting = (s: Script) => () => ({
  problems: [],
  animation: exportAnimation(s as AnalysedScript, flowOf(s as AnalysedScript, s.nodes[0] as AnalysedNode)).animation,
  loopLength: { shortest: 0, longest: 1000, typical: 1 },
})

const start = node('start', 'start', {})
const wait = (id: string, duration: number) => node(id, 'wait', { duration })
const waitForAll = (id: string) => node(id, 'waitForAll', {})
const dim = (id: string, target: Target) => node(id, 'setBrightness', { target, value: 9, duration: 1, easing: 'linear' })

/** Two Paths, of 1.2 and 3 seconds, on a Branch and one of its Cocoons. */
const forked = script({
  nodes: [start, wait('a', 1.2), wait('b', 2), dim('branch', { kind: 'branch', branchId: 'b1' }), dim('cocoon', { kind: 'cocoon', cocoonId: 'c1' })],
  wires: [wire('start', 'a'), wire('start', 'b'), wire('start', 'branch'), wire('b', 'cocoon'), wire('start', 'cocoon')],
})

describe('comparing what the Analyser says with what the simulator sees', () => {
  it('finds nothing against an Analyser that is right', () => {
    expect(foundIn(forked)).toEqual([])
  })

  it('finds a count of Paths that is too low', () => {
    const found = foundIn(forked, ({ boardBudget }) => ({
      boardBudget: { ...boardBudget!, paths: { most: 3, limit: 16 } },
    }))
    expect(found).toEqual(['4 Paths ran at once, and the Analyser counts 3 at most'])
  })

  it('finds a Collision with no warning', () => {
    const found = foundIn(forked, ({ problems }) => ({ problems: problems.filter((p) => p.nodeId !== 'branch') }))
    expect(found).toEqual(['branch and cocoon ran at once on the same property of a shared Cocoon, with no collision warning'])
  })

  it('finds a Change colliding with a Set with no warning', () => {
    const changed = script({
      nodes: [
        start,
        dim('set', { kind: 'mobile' }),
        node('change', 'changeBrightness', { target: { kind: 'cocoon', cocoonId: 'c1' }, direction: 'down', amount: 0, duration: 1, easing: 'linear' }),
      ],
      wires: [wire('start', 'set'), wire('start', 'change')],
    })
    expect(foundIn(changed)).toEqual([])
    expect(foundIn(changed, () => ({ problems: [] }))).toEqual([
      'change and set ran at once on the same property of a shared Cocoon, with no collision warning',
    ])
  })

  it('finds a Node colliding with itself with no warning', () => {
    const twice = script({
      nodes: [start, wait('a', 1), wait('b', 1), dim('dim', { kind: 'mobile' })],
      wires: [wire('start', 'a'), wire('start', 'b'), wire('a', 'dim'), wire('b', 'dim')],
    })
    expect(foundIn(twice)).toEqual([])
    expect(foundIn(twice, () => ({ problems: [] }))).toEqual([
      'dim and dim ran at once on the same property of a shared Cocoon, with no collision warning',
    ])
  })

  it('finds a known level that goes past a limit with no warning, and none that is unknown on some way', () => {
    const c1: Target = { kind: 'cocoon', cocoonId: 'c1' }
    const change = node('change', 'changeBrightness', { target: c1, direction: 'down', amount: 10, duration: 0, easing: 'linear' })
    const known = script({ nodes: [start, dim('set', c1), change], wires: [wire('start', 'set'), wire('set', 'change')] })
    const silent = () => ({ problems: [] })
    expect(foundIn(known)).toEqual([])
    expect(foundIn(known, silent)).toEqual(['change took a known level to -1, with no warning that it could'])

    const mostlyKnown = script({
      nodes: [start, node('choice', 'randomChoice', { options: [{ id: 'x', weight: 255 }, { id: 'y', weight: 1 }] }), dim('set', c1), change],
      wires: [wire('start', 'choice'), wire('choice', 'set', 'x'), wire('choice', 'change', 'y'), wire('set', 'change')],
    })
    expect(foundIn(mostlyKnown, silent)).toEqual([])
  })

  it('finds a Collision of an Effect with no warning, by the id of the Effect', () => {
    const places: Target[] = [{ kind: 'cocoon', cocoonId: 'c1' }, { kind: 'cocoon', cocoonId: 'c4' }]
    const beside = script({
      nodes: [start, node('glow', 'pulse', { places, property: 'brightness', low: 0, high: 9, seconds: 1, pulses: 2 }), dim('dim', { kind: 'mobile' })],
      wires: [wire('start', 'glow'), wire('start', 'dim')],
    })
    expect(foundIn(beside)).toEqual([])
    expect(foundIn(beside, () => ({ problems: [] }))).toEqual([
      'dim and glow ran at once on the same property of a shared Cocoon, with no collision warning',
    ])
  })

  it('finds a loop shorter than the shortest or longer than the longest, by a millisecond', () => {
    expect(foundIn(forked, () => ({ loopLength: { shortest: 3.001, longest: 4, typical: 4 } }))).toEqual([
      'The loop took 3 seconds, and the Loop Length is 3.001 to 4',
    ])
    expect(foundIn(forked, () => ({ loopLength: { shortest: 0, longest: 2.999, typical: 1 } }))).toEqual([
      'The loop took 3 seconds, and the Loop Length is 0 to 2.999',
    ])
  })

  it('finds a Path left waiting at a Wait for All', () => {
    const bypassed = script({
      nodes: [
        start,
        wait('a', 1),
        node('choice', 'randomChoice', { options: [{ id: 'on', weight: 1 }, { id: 'away', weight: 1 }] }),
        waitForAll('all'),
      ],
      wires: [wire('start', 'a'), wire('start', 'choice'), wire('a', 'all'), wire('choice', 'all', 'on')],
    })
    expect(foundIn(bypassed, accepting(bypassed))).toEqual(['The loop ended with 1 of 2 Paths waiting at all'])
  })

  it('finds a Wait for All completed by two Paths from one wire', () => {
    const doubled = script({
      nodes: [start, wait('a', 1), wait('b', 1), wait('both', 1), wait('late', 9), wait('later', 9), waitForAll('all')],
      wires: [
        wire('start', 'a'),
        wire('start', 'b'),
        wire('start', 'late'),
        wire('a', 'both'),
        wire('b', 'both'),
        wire('both', 'all'),
        wire('late', 'all'),
        wire('late', 'later'),
        wire('later', 'all'),
      ],
    })
    expect(foundIn(doubled, accepting(doubled))).toContain('all completed without exactly one Path from each wire into it')
  })

  it('finds a pass of a Repeat that leaves a Path waiting, even when a later pass completes it', () => {
    const across = script({
      nodes: [
        start,
        node('again', 'repeat', { count: 2 }),
        node('choice', 'randomChoice', { options: [{ id: 'x', weight: 1 }, { id: 'y', weight: 1 }] }),
        waitForAll('all'),
      ],
      wires: [wire('start', 'again'), wire('again', 'choice', BODY), wire('choice', 'all', 'x'), wire('choice', 'all', 'y')],
    })
    // Each pass brings one Path of the two, so the second pass may complete what the first left waiting.
    expect(foundIn(across, accepting(across))).toContain('A pass of a Repeat ended with Paths waiting at all')
  })

  it('finds a wire of the Script that the Animation lost', () => {
    const found = foundIn(forked, ({ animation }) => ({
      animation: { ...animation!, nodes: animation!.nodes.map((n) => (n.type === 'start' ? { ...n, next: n.next.slice(0, 3) } : n)) },
    }))
    expect(found).toContain('The Animation does not hold the wires that leave start by next')
  })

  it('finds a Node reading a shared number that its pass did not draw', () => {
    const passes = script({
      nodes: [start, node('time', 'randomNumber', { min: 1, max: 2 }), node('again', 'repeat', { count: 2 }), wait('a', 1)],
      wires: [wire('start', 'again'), wire('again', 'a', BODY), dataWire('time', 'a', 'duration')],
    })
    expect(foundIn(passes)).toEqual([])
    const found = foundIn(passes, ({ animation }) => ({
      animation: { ...animation!, nodes: animation!.nodes.map((n) => (n.type === 'repeat' ? { ...n, body: [2] } : n)) },
    }))
    expect(found).toContain('a read a shared number not drawn since its pass began')
  })

  it('finds a figure that is not a number', () => {
    const found = foundIn(forked, ({ boardBudget }) => ({
      boardBudget: { ...boardBudget!, paths: { most: NaN, limit: 16 } },
      loopLength: { shortest: NaN, longest: NaN, typical: NaN },
    }))
    expect(found).toHaveLength(2)
  })

  it('finds a Script refused for a reason the generator should never give', () => {
    const empty = script({ nodes: [start, node('blank', 'wait', { duration: null })], wires: [wire('start', 'blank')] })
    expect(foundIn(empty)).toEqual(['The generator made a Script refused for emptyField'])
  })
})

describe('what a failure prints', () => {
  it('is the seed, the contradictions and the Script as code for an Analyser test', () => {
    const small = script({ nodes: [start, wait('a', 1)], wires: [wire('start', 'a')] })
    const text = failureText({ generated: 10, accepted: 4, completedWaitForAll: 2, failures: [{ seed: 42, script: small, contradictions: ['It hung'] }] })

    expect(text).toContain('seed 42')
    expect(text).toContain('It hung')
    expect(text).toContain('node("a", "wait", {"duration":1})')
    expect(text).toContain('wire("start", "a")')
  })
})

describe('a run of the fuzz', () => {
  it('reports the seed and the Script when the Analyser throws', () => {
    const throwing: typeof analyse = () => {
      throw new Error('no such Node')
    }
    const { failures } = fuzz({ seed: 5, scripts: 2, plays: 1 }, throwing)
    expect(failures.map((failure) => failure.seed)).toEqual([5, 6])
    expect(failures[0]!.contradictions).toEqual(['Error: no such Node'])
  })

  it('gives each Script its own seed, so that one can be run again on its own', () => {
    const lying: typeof analyse = (s, board) => ({ ...analyse(s, board), loopLength: null })
    const all = fuzz({ seed: 1, scripts: 20, plays: 2 }, lying)
    expect(all.generated).toBe(20)
    expect(all.failures.length).toBeGreaterThan(1)

    const one = all.failures.at(-1)!
    expect(fuzz({ seed: one.seed, scripts: 1, plays: 2 }, lying).failures).toEqual([one])
  })
})
