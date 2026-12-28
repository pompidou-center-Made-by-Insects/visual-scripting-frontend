import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import type { Easing, ScriptNode } from '../script/types'
import { analyse } from './analyse'
import { dataWire, node, script, wire } from './testing'

const animationOf = (s: Parameters<typeof analyse>[0]) => analyse(s, unoR3).animation

/** Start wired to one Node. */
const after = (only: ScriptNode) => script({ nodes: [node('start', 'start', {}), only], wires: [wire('start', only.id)] })
/** The Animation form of one Node wired straight after Start. */
const exported = (only: ScriptNode) => animationOf(after(only))?.nodes[1]

describe('exporting a Set', () => {
  it('exports a Set Motor Speed with duration 0 as setMotor with duration 0 and linear easing', () => {
    expect(
      exported(
        node('n', 'setMotorSpeed', {
          target: { kind: 'branch', branchId: 'b1' },
          value: 180,
          duration: 0,
          easing: 'linear',
        }),
      ),
    ).toEqual({
      type: 'setMotor',
      target: { branch: 0 },
      value: 180,
      duration: 0,
      easing: 'linear',
      next: [],
    })
  })

  it('exports a Set Brightness with a duration as setBrightness with the duration in seconds and its easing', () => {
    expect(
      exported(node('n', 'setBrightness', { target: { kind: 'mobile' }, value: 64, duration: 2.5, easing: 'easeIn' })),
    ).toEqual({
      type: 'setBrightness',
      target: { mobile: true },
      value: 64,
      duration: 2.5,
      easing: 'easeIn',
      next: [],
    })
  })

  it('exports each of the four easings under its own name', () => {
    const easingOf = (easing: Easing) =>
      exported(node('n', 'setBrightness', { target: { kind: 'mobile' }, value: 1, duration: 1, easing }))

    expect(easingOf('linear')).toMatchObject({ easing: 'linear' })
    expect(easingOf('easeIn')).toMatchObject({ easing: 'easeIn' })
    expect(easingOf('easeOut')).toMatchObject({ easing: 'easeOut' })
    expect(easingOf('easeInOut')).toMatchObject({ easing: 'easeInOut' })
  })

  it('rounds a typed duration to three decimals', () => {
    expect(
      exported(node('n', 'setBrightness', { target: { kind: 'mobile' }, value: 1, duration: 0.33333, easing: 'linear' })),
    ).toMatchObject({ duration: 0.333 })
  })

  it('exports a Random Number wired into the duration as a range in seconds, each end rounded', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('time', 'randomNumber', { min: 0.12345, max: 2.5 }),
          node('n', 'setMotorSpeed', { target: { kind: 'mobile' }, value: 200, duration: 0, easing: 'easeOut' }),
        ],
        wires: [wire('start', 'n'), dataWire('time', 'n', 'duration')],
      }),
    )

    expect(animation?.nodes[1]).toEqual({
      type: 'setMotor',
      target: { mobile: true },
      value: 200,
      duration: { min: 0.123, max: 2.5 },
      easing: 'easeOut',
      next: [],
    })
  })
})

describe('a Set the export refuses', () => {
  const withLevel = (value: number) =>
    exported(node('n', 'setMotorSpeed', { target: { kind: 'mobile' }, value, duration: 0, easing: 'linear' }))

  it('exports the ends of the 0–255 range', () => {
    expect(withLevel(0)).toMatchObject({ value: 0 })
    expect(withLevel(255)).toMatchObject({ value: 255 })
  })

  it('has no Animation while a level is outside 0–255 or not a whole number', () => {
    expect(withLevel(256)).toBeUndefined()
    expect(withLevel(-1)).toBeUndefined()
    expect(withLevel(12.5)).toBeUndefined()
  })

  it('reports an empty duration as an empty field, like any other, and has no Animation', () => {
    const analysis = analyse(
      after(node('n', 'setBrightness', { target: { kind: 'mobile' }, value: 9, duration: null, easing: 'linear' })),
      unoR3,
    )

    expect(analysis.animation).toBeNull()
    expect(analysis.problems).toEqual([
      { severity: 'error', kind: 'emptyField', nodeId: 'n', message: 'Set Brightness: "Over seconds" is empty.' },
    ])
  })

  it('reports a negative duration as an error and has no Animation', () => {
    const analysis = analyse(
      after(node('n', 'setBrightness', { target: { kind: 'mobile' }, value: 1, duration: -1, easing: 'linear' })),
      unoR3,
    )

    expect(analysis.animation).toBeNull()
    expect(analysis.problems).toEqual([
      {
        severity: 'error',
        kind: 'valueOutOfRange',
        nodeId: 'n',
        message: 'Set Brightness: "Over seconds" must be 0 seconds or more.',
      },
    ])
  })

  it('has no Animation while the easing is not one of the four', () => {
    expect(
      exported(
        node('n', 'setBrightness', { target: { kind: 'mobile' }, value: 1, duration: 1, easing: 'bounce' as never }),
      ),
    ).toBeUndefined()
  })
})

describe('exporting parallel Paths', () => {
  it('lists every Node wired to one output in next, in the order they were wired', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('spin', 'setMotorSpeed', { target: { kind: 'mobile' }, value: 120, duration: 3, easing: 'easeIn' }),
          node('glow', 'setBrightness', { target: { kind: 'branch', branchId: 'b1' }, value: 3, duration: 0, easing: 'linear' }),
          node('dim', 'setBrightness', { target: { kind: 'branch', branchId: 'b2' }, value: 30, duration: 0, easing: 'linear' }),
          node('hold', 'wait', { duration: 1 }),
        ],
        wires: [wire('start', 'spin'), wire('spin', 'glow'), wire('spin', 'dim'), wire('spin', 'hold')],
      }),
    )

    expect(animation?.nodes).toMatchObject([
      { type: 'start', next: [1] },
      { type: 'setMotor', next: [2, 3, 4] },
      { type: 'setBrightness', next: [] },
      { type: 'setBrightness', next: [] },
      { type: 'wait', next: [] },
    ])
  })

  it('starts parallel Paths straight from Start', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('light', 'setBrightness', { target: { kind: 'mobile' }, value: 255, duration: 0, easing: 'linear' }),
          node('spin', 'setMotorSpeed', { target: { kind: 'mobile' }, value: 90, duration: 0, easing: 'linear' }),
        ],
        wires: [wire('start', 'light'), wire('start', 'spin')],
      }),
    )

    expect(animation?.nodes[0]).toEqual({ type: 'start', next: [1, 2] })
  })

  it('gives Paths that meet again the same index for the Node where they meet', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('light', 'setBrightness', { target: { kind: 'mobile' }, value: 255, duration: 0, easing: 'linear' }),
          node('spin', 'setMotorSpeed', { target: { kind: 'mobile' }, value: 90, duration: 0, easing: 'linear' }),
          node('hold', 'wait', { duration: 2 }),
        ],
        wires: [wire('start', 'light'), wire('start', 'spin'), wire('light', 'hold'), wire('spin', 'hold')],
      }),
    )

    expect(animation?.nodes).toMatchObject([{ next: [1, 2] }, { next: [3] }, { next: [3] }, { type: 'wait', next: [] }])
    expect(animation?.nodes).toHaveLength(4)
  })
})
