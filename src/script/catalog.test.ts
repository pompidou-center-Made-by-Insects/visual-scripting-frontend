import { describe, expect, it } from 'vitest'
import { dataWire, node, script } from '../analyser/testing'
import { catalog, fieldsOf, outputsOf } from './catalog'
import { setField } from './operations'
import type { NodeFields, Script } from './types'

const setFields = (duration: number | null): NodeFields['setBrightness'] => ({
  target: { kind: 'mobile' },
  value: 100,
  duration,
  easing: 'easeInOut',
})

/** The names of the fields the given Node shows. */
function shown(s: Script, nodeId: string): string[] {
  const asked = s.nodes.find((n) => n.id === nodeId)
  if (!asked) throw new Error(`No Node ${nodeId}`)
  return fieldsOf(s, asked).map((field) => field.name)
}

describe('the fields a Repeat shows', () => {
  it('are the choice and the one it puts in use: the count unless seconds are chosen', () => {
    const s = script({
      nodes: [
        node('old', 'repeat', { count: 2 }),
        node('times', 'repeat', { runsFor: 'times', count: 2, seconds: 5 }),
        node('timed', 'repeat', { runsFor: 'seconds', count: 2, seconds: 5 }),
      ],
    })

    expect(shown(s, 'old')).toEqual(['runsFor', 'count'])
    expect(shown(s, 'times')).toEqual(['runsFor', 'count'])
    expect(shown(s, 'timed')).toEqual(['runsFor', 'seconds'])
  })
})

const withoutEasing = ['target', 'value', 'duration']
const withEasing = [...withoutEasing, 'easing']

describe.each(['setBrightness', 'setMotorSpeed'] as const)('the fields a %s shows', (type) => {
  const random = node('random', 'randomNumber', { min: 0.5, max: 2.5 })

  it('leaves out the Easing while the duration is 0', () => {
    expect(shown(script({ nodes: [node('set', type, setFields(0))] }), 'set')).toEqual(withoutEasing)
  })

  it.each([0.5, 3, null])('includes the Easing while the duration is %s', (duration) => {
    expect(shown(script({ nodes: [node('set', type, setFields(duration))] }), 'set')).toEqual(withEasing)
  })

  it('includes the Easing while a Random Number is wired into a duration typed as 0', () => {
    const s = script({ nodes: [random, node('set', type, setFields(0))], wires: [dataWire('random', 'set', 'duration')] })

    expect(shown(s, 'set')).toEqual(withEasing)
  })

  it('leaves out the Easing when the Random Number is wired into the level, or into another Node', () => {
    const s = script({
      nodes: [random, node('set', type, setFields(0)), node('hold', 'wait', { duration: 1 })],
      wires: [dataWire('random', 'set', 'value'), dataWire('random', 'hold', 'duration')],
    })

    expect(shown(s, 'set')).toEqual(withoutEasing)
  })

  it('keeps the value of a hidden Easing for when it is shown again', () => {
    const timed = script({ nodes: [node('set', type, setFields(2))] })
    const instant = setField(timed, 'set', 'duration', 0)

    expect(shown(instant, 'set')).toEqual(withoutEasing)
    expect(instant.nodes[0]?.fields).toHaveProperty('easing', 'easeInOut')
    expect(setField(instant, 'set', 'duration', 2)).toEqual(timed)
  })
})

describe.each(['changeBrightness', 'changeMotorSpeed'] as const)('the fields a %s shows', (type) => {
  it('are those of a Set, with a direction and an amount in the place of the level', () => {
    const lasting = (duration: number) => script({ nodes: [node('n', type, { ...catalog[type].defaults, duration })] })

    expect(shown(lasting(0), 'n')).toEqual(['target', 'direction', 'amount', 'duration'])
    expect(shown(lasting(2), 'n')).toEqual(['target', 'direction', 'amount', 'duration', 'easing'])
  })
})

describe('the fields of Nodes without conditions', () => {
  it('are all shown', () => {
    const s = script({
      nodes: [
        node('start', 'start', {}),
        node('hold', 'wait', { duration: 0 }),
        node('choice', 'randomChoice', { options: [] }),
        node('again', 'repeat', { count: 0 }),
        node('all', 'waitForAll', {}),
        node('random', 'randomNumber', { min: 0, max: 0 }),
      ],
    })

    expect(s.nodes.map((n) => shown(s, n.id))).toEqual([[], ['duration'], ['options'], ['runsFor', 'count'], [], ['min', 'max', 'varyPerUse']])
  })
})

describe('the outputs of a Node', () => {
  it('are one per option on a Random Choice, named by the option id and labelled by place', () => {
    const choice = node('choice', 'randomChoice', {
      options: [
        { id: 'o1', weight: 1 },
        { id: 'o4', weight: 1 },
      ],
    })

    expect(outputsOf(choice)).toEqual([
      { name: 'o1', label: 'Option 1' },
      { name: 'o4', label: 'Option 2' },
    ])
  })

  it('are Body and Done on a Repeat', () => {
    expect(outputsOf(node('again', 'repeat', { count: 2 })).map((port) => port.name)).toEqual(['body', 'done'])
  })
})

describe('the catalog', () => {
  it('gives every field of a Node type a default', () => {
    for (const definition of Object.values(catalog)) {
      expect(Object.keys(definition.defaults).sort(), definition.type).toEqual(
        definition.fields.map((field) => field.name).sort(),
      )
    }
  })
})
