import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import { analyse } from './analyse'
import { node, script, wire } from './testing'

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
            node('light', 'setWhiteLevel', { target: { kind: 'mobile' }, value: null }),
            node('hold', 'wait', { duration: 1 }),
          ],
          wires: [wire('start', 'light'), wire('light', 'hold')],
        }),
        unoR3,
      )

      expect(analysis.problems).toEqual([
        { severity: 'error', kind: 'emptyField', nodeId: 'light', message: expect.stringContaining('Level') },
      ])
      expect(analysis.animation).toBeNull()
    })
  })

  describe('Nodes not connected to Start', () => {
    const withStrays = script({
      nodes: [
        node('stray', 'wait', { duration: 9 }),
        node('start', 'start', {}),
        node('stray light', 'setWhiteLevel', { target: { kind: 'mobile' }, value: 1 }),
        node('hold', 'wait', { duration: 1 }),
        node('light', 'setWhiteLevel', { target: { kind: 'cocoon', cocoonId: 'c1' }, value: 7 }),
      ],
      wires: [wire('stray', 'stray light'), wire('start', 'hold'), wire('hold', 'light'), wire('stray', 'light')],
    })

    it('raise a warning on each such Node', () => {
      expect(problemsOf(withStrays)).toEqual([
        { severity: 'warning', kind: 'unreachable', nodeId: 'stray', message: expect.stringContaining('Start') },
        { severity: 'warning', kind: 'unreachable', nodeId: 'stray light', message: expect.stringContaining('Start') },
      ])
    })

    it('raise no warning once they are wired on from Start', () => {
      const connected = { ...withStrays, wires: [...withStrays.wires, wire('start', 'stray')] }

      expect(problemsOf(connected)).toEqual([])
    })

    it('are left out of the Animation, which is still exported with the rest indexed without gaps', () => {
      expect(analyse(withStrays, unoR3).animation?.nodes).toEqual([
        { type: 'start', next: [1] },
        { type: 'wait', duration: 1000, next: [2] },
        { type: 'setWhite', target: { cocoon: 0 }, value: 7, next: [] },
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
