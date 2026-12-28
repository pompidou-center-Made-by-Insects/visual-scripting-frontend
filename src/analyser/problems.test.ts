import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import { analyse } from './analyse'
import { node, builtMobile, script, wire } from './testing'

const problemsOf = (s: Parameters<typeof analyse>[0]) => analyse(s, unoR3).problems

describe('the problems list', () => {
  it('is empty for a Script with one Start and every field filled in', () => {
    const analysis = analyse(
      script({
        nodes: [node('start', 'start', {}), node('hold', 'wait', { duration: 2 })],
        wires: [wire('start', 'hold')],
      }),
      unoR3,
    )

    expect(analysis.problems).toEqual([])
    expect(analysis.animation).not.toBeNull()
  })

  describe('exactly one Start', () => {
    it('is an error, on no Node, when the Script has no Start', () => {
      const analysis = analyse(script({ nodes: [node('hold', 'wait', { duration: 2 })] }), unoR3)

      expect(analysis.problems).toEqual([
        { severity: 'error', kind: 'noStart', message: expect.stringContaining('Start') },
      ])
      expect(analysis.animation).toBeNull()
    })

    it('is an error on every Start when the Script has more than one', () => {
      const analysis = analyse(
        script({
          nodes: [node('a', 'start', {}), node('hold', 'wait', { duration: 2 }), node('b', 'start', {})],
          wires: [wire('a', 'hold')],
        }),
        unoR3,
      )

      expect(analysis.problems).toEqual([
        { severity: 'error', kind: 'severalStarts', nodeId: 'a', message: expect.any(String) },
        { severity: 'error', kind: 'severalStarts', nodeId: 'b', message: expect.any(String) },
      ])
      expect(analysis.animation).toBeNull()
    })
  })

  describe('a required field left empty', () => {
    it('is an error on its Node, naming the field', () => {
      const analysis = analyse(
        script({
          nodes: [
            node('start', 'start', {}),
            node('light', 'setBrightness', { target: { kind: 'mobile' }, value: null, duration: 0, easing: 'linear' }),
            node('hold', 'wait', { duration: 1 }),
          ],
          wires: [wire('start', 'light'), wire('light', 'hold')],
        }),
        unoR3,
      )

      expect(analysis.problems).toEqual([
        { severity: 'error', kind: 'emptyField', nodeId: 'light', message: expect.stringContaining('Brightness') },
      ])
      expect(analysis.animation).toBeNull()
    })
  })

  describe('Nodes not connected to Start', () => {
    const withStrays = script({
      nodes: [
        node('stray', 'wait', { duration: 9 }),
        node('start', 'start', {}),
        node('stray light', 'setBrightness', { target: { kind: 'mobile' }, value: 1, duration: 0, easing: 'linear' }),
        node('hold', 'wait', { duration: 1 }),
        node('light', 'setBrightness', { target: { kind: 'cocoon', cocoonId: 'c1' }, value: 7, duration: 0, easing: 'linear' }),
      ],
      wires: [wire('stray', 'stray light'), wire('start', 'hold'), wire('hold', 'light'), wire('stray', 'light')],
    })

    it('raise a warning on each such Node', () => {
      expect(problemsOf(withStrays)).toEqual([
        { severity: 'warning', kind: 'unreachable', nodeId: 'stray', message: expect.stringContaining('Start') },
        { severity: 'warning', kind: 'unreachable', nodeId: 'stray light', message: expect.stringContaining('Start') },
      ])
    })

    it('raise no such warning once they are wired on from Start', () => {
      const connected = { ...withStrays, wires: [...withStrays.wires, wire('start', 'stray')] }

      // Wired on, the two lights now run on parallel Paths, which has a warning of its own.
      expect(problemsOf(connected).filter((problem) => problem.kind === 'unreachable')).toEqual([])
    })

    it('are left out of the Animation, which is still exported with the rest indexed without gaps', () => {
      expect(analyse(withStrays, unoR3).animation?.nodes).toEqual([
        { type: 'start', next: [1] },
        { type: 'wait', duration: 1, next: [2] },
        { type: 'setBrightness', target: { cocoon: 0 }, value: 7, duration: 0, easing: 'linear', next: [] },
      ])
    })

    it('raise only the warning when they also have an empty field, since they are not exported', () => {
      const analysis = analyse(
        script({ nodes: [node('start', 'start', {}), node('stray', 'wait', { duration: null })] }),
        unoR3,
      )

      expect(analysis.problems).toEqual([
        { severity: 'warning', kind: 'unreachable', nodeId: 'stray', message: expect.any(String) },
      ])
      expect(analysis.animation).not.toBeNull()
    })
  })

  it('lists errors before warnings', () => {
    const problems = problemsOf(
      script({
        nodes: [
          node('stray', 'wait', { duration: 9 }),
          node('start', 'start', {}),
          node('hold', 'wait', { duration: null }),
        ],
        wires: [wire('start', 'hold')],
      }),
    )

    expect(problems.map((problem) => [problem.severity, problem.nodeId])).toEqual([
      ['error', 'hold'],
      ['warning', 'stray'],
    ])
  })
})

describe('a Target that is no longer in the Mobile Setup', () => {
  const lighting = (target: Parameters<typeof node<'setBrightness'>>[2]['target']) =>
    script({
      nodes: [node('start', 'start', {}), node('light', 'setBrightness', { target, value: 5, duration: 0, easing: 'linear' })],
      wires: [wire('start', 'light')],
    })

  it('is an error on the Node when its Cocoon has been removed, and blocks export', () => {
    const analysis = analyse(lighting({ kind: 'cocoon', cocoonId: 'gone' }), unoR3)

    expect(analysis.problems).toEqual([
      {
        severity: 'error',
        kind: 'missingTarget',
        nodeId: 'light',
        message: expect.stringContaining('Target no longer exists'),
      },
    ])
    expect(analysis.animation).toBeNull()
  })

  it('is an error on the Node when its Branch has been removed', () => {
    const analysis = analyse(lighting({ kind: 'branch', branchId: 'gone' }), unoR3)

    expect(analysis.problems).toEqual([
      { severity: 'error', kind: 'missingTarget', nodeId: 'light', message: expect.any(String) },
    ])
    expect(analysis.animation).toBeNull()
  })

  it('is no problem while the Cocoon, the Branch or the whole Mobile targeted is in the Mobile Setup', () => {
    expect(problemsOf(lighting({ kind: 'cocoon', cocoonId: 'c5' }))).toEqual([])
    expect(problemsOf(lighting({ kind: 'branch', branchId: 'b1' }))).toEqual([])
    expect(problemsOf(lighting({ kind: 'mobile' }))).toEqual([])
  })

  it('goes away once the Node is retargeted', () => {
    const broken = lighting({ kind: 'cocoon', cocoonId: 'gone' })
    const retargeted = lighting({ kind: 'cocoon', cocoonId: 'c2' })

    expect(problemsOf(broken)).toHaveLength(1)
    expect(analyse(retargeted, unoR3)).toMatchObject({
      problems: [],
      animation: { nodes: [{ type: 'start' }, { target: { cocoon: 1 } }] },
    })
  })

  it('follows the Mobile Setup: a Cocoon of a smaller Mobile is missing, one of a larger Mobile is not', () => {
    const smaller = {
      ...lighting({ kind: 'cocoon', cocoonId: 'c5' }),
      mobile: { cocoons: builtMobile.cocoons.slice(0, 4), branches: [] },
    }
    const larger = {
      ...lighting({ kind: 'cocoon', cocoonId: 'c6' }),
      mobile: { ...builtMobile, cocoons: [...builtMobile.cocoons, { id: 'c6', name: 'Cocoon 6' }] },
    }

    expect(problemsOf(smaller).map((problem) => problem.kind)).toEqual(['missingTarget'])
    expect(problemsOf(larger)).toEqual([])
  })

  it('raises only the not-connected warning on a Node that is not wired on from Start, since it is not exported', () => {
    const analysis = analyse(
      script({
        nodes: [
          node('start', 'start', {}),
          node('stray', 'setBrightness', { target: { kind: 'branch', branchId: 'gone' }, value: 5, duration: 0, easing: 'linear' }),
        ],
      }),
      unoR3,
    )

    expect(analysis.problems).toEqual([
      { severity: 'warning', kind: 'unreachable', nodeId: 'stray', message: expect.any(String) },
    ])
    expect(analysis.animation).not.toBeNull()
  })
})
