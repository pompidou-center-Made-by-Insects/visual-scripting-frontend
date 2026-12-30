import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import type { ScriptNode } from '../script/types'
import { analyse } from './analyse'
import { dataWire, node, script, wire } from './testing'

/**
 * A Script file is opened without checking what each field holds, so a field
 * can hold anything. Whatever stops the export must be in the problems list.
 */
const wholeMobile = { kind: 'mobile' } as const
const anything = (value: unknown) => value as never

/** A Script of Start and the Node `n`, with the Value Nodes wired into fields of `n`. */
function around(n: ScriptNode, values: { node: ScriptNode; field: string }[] = []) {
  return script({
    nodes: [node('start', 'start', {}), n, ...values.map((value) => value.node)],
    wires: [wire('start', n.id), ...values.map((value) => dataWire(value.node.id, n.id, value.field))],
  })
}

const set = (fields: object) =>
  node('n', 'setBrightness', { target: wholeMobile, value: 10, duration: 1, easing: 'linear', ...fields })
const randomNumber = (min: unknown, max: unknown) =>
  node('r', 'randomNumber', { min: anything(min), max: anything(max) })

const malformed: [string, ReturnType<typeof script>][] = [
  ['a negative duration', around(node('n', 'wait', { duration: -1 }))],
  ['a duration that is not a number', around(node('n', 'wait', { duration: anything('2') }))],
  ['a duration without end', around(node('n', 'wait', { duration: Infinity }))],
  ['a negative Set duration', around(set({ duration: -1 }))],
  ['a Set duration that is not a number', around(set({ duration: 'long' }))],
  ['an unknown easing', around(set({ easing: 'bounce' }))],
  ['a level that is not a number', around(set({ value: 'bright' }))],
  ['a level that is not whole', around(set({ value: 1.5 }))],
  ['a Target that is not one', around(set({ target: 'everything' }))],
  ['a Target of an unknown kind', around(set({ target: { kind: 'room' } }))],
  ['a count that is not a number', around(node('n', 'repeat', { count: anything(true) }))],
  ['a weight that is not whole', around(node('n', 'randomChoice', { options: [{ id: 'o1', weight: 0.5 }] }))],
  ['a Random Number bound that is not a number', around(set({}), [{ node: randomNumber('1', 5), field: 'value' }])],
  ['a Random Number bound without end', around(set({}), [{ node: randomNumber(0, Infinity), field: 'duration' }])],
  ['a Random Number duration below zero', around(set({}), [{ node: randomNumber(-2, 5), field: 'duration' }])],
]

describe('a Script that cannot be exported', () => {
  it.each(malformed)('lists an error for %s', (_what, malformedScript) => {
    const analysis = analyse(malformedScript, unoR3)

    expect(analysis.animation).toBeNull()
    expect(analysis.problems.filter((problem) => problem.severity === 'error')).not.toEqual([])
  })

  it('still analyses a Script whose Targets are not Targets, on parallel Paths', () => {
    const broken = (id: string) =>
      node(id, 'setBrightness', { target: anything({ kind: 'room' }), value: 1, duration: 0, easing: 'linear' })
    const analysis = analyse(
      script({
        nodes: [node('start', 'start', {}), broken('a'), broken('b')],
        wires: [wire('start', 'a'), wire('start', 'b')],
      }),
      unoR3,
    )

    expect(analysis.animation).toBeNull()
    expect(analysis.problems.filter((problem) => problem.kind === 'missingTarget').map((problem) => problem.nodeId)).toEqual(['a', 'b'])
  })

  it('puts the error on the Node whose field it is', () => {
    const errorsOn = (s: ReturnType<typeof script>) =>
      analyse(s, unoR3).problems.filter((problem) => problem.severity === 'error')

    expect(errorsOn(around(set({ easing: 'bounce' })))).toEqual([
      {
        severity: 'error',
        kind: 'valueOutOfRange',
        nodeId: 'n',
        message: 'Set Brightness: "Easing" must be one of Linear, Ease in, Ease out, Ease in-out.',
      },
    ])
    expect(errorsOn(around(node('n', 'wait', { duration: anything('2') })))).toEqual([
      { severity: 'error', kind: 'valueOutOfRange', nodeId: 'n', message: 'Wait: "Seconds" must be 0 seconds or more.' },
    ])
  })
})
