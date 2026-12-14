import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import type { ScriptNode } from '../script/types'
import { analyse } from './analyse'
import { node, script, wire } from './testing'

const animationOf = (s: Parameters<typeof analyse>[0]) => analyse(s, unoR3).animation

/** The Animation form of one Node wired straight after Start. */
const exported = (only: ScriptNode) =>
  animationOf(script({ nodes: [node('start', 'start', {}), only], wires: [wire('start', only.id)] }))?.nodes[1]

describe('exporting a Set', () => {
  it('exports a Set Motor Speed as setMotor', () => {
    expect(exported(node('n', 'setMotorSpeed', { target: { kind: 'branch', branchId: 'b1' }, value: 180 }))).toEqual({
      type: 'setMotor',
      target: { branch: 0 },
      value: 180,
      next: [],
    })
  })

  it('exports a Set Brightness as setBrightness', () => {
    expect(exported(node('n', 'setBrightness', { target: { kind: 'mobile' }, value: 64 }))).toEqual({
      type: 'setBrightness',
      target: { mobile: true },
      value: 64,
      next: [],
    })
  })
})

describe('exporting a Ramp', () => {
  it('exports a Ramp Motor Speed as rampMotor, with its seconds as milliseconds and its easing', () => {
    expect(
      exported(
        node('n', 'rampMotorSpeed', {
          target: { kind: 'branch', branchId: 'b1' },
          value: 200,
          duration: 2.5,
          easing: 'easeInOut',
        }),
      ),
    ).toEqual({
      type: 'rampMotor',
      target: { branch: 0 },
      value: 200,
      duration: 2500,
      easing: 'easeInOut',
      next: [],
    })
  })

  it('exports a Ramp White Level as rampWhite', () => {
    expect(
      exported(
        node('n', 'rampWhiteLevel', {
          target: { kind: 'cocoon', cocoonId: 'c2' },
          value: 0,
          duration: 0.75,
          easing: 'easeOut',
        }),
      ),
    ).toEqual({ type: 'rampWhite', target: { cocoon: 1 }, value: 0, duration: 750, easing: 'easeOut', next: [] })
  })

  it('exports a Ramp Brightness as rampBrightness', () => {
    expect(
      exported(
        node('n', 'rampBrightness', { target: { kind: 'mobile' }, value: 255, duration: 10, easing: 'easeIn' }),
      ),
    ).toEqual({
      type: 'rampBrightness',
      target: { mobile: true },
      value: 255,
      duration: 10000,
      easing: 'easeIn',
      next: [],
    })
  })

  it('exports each of the four easings under its own name', () => {
    const easingOf = (easing: 'linear' | 'easeIn' | 'easeOut' | 'easeInOut') =>
      exported(node('n', 'rampWhiteLevel', { target: { kind: 'mobile' }, value: 1, duration: 1, easing }))

    expect(easingOf('linear')).toMatchObject({ easing: 'linear' })
    expect(easingOf('easeIn')).toMatchObject({ easing: 'easeIn' })
    expect(easingOf('easeOut')).toMatchObject({ easing: 'easeOut' })
    expect(easingOf('easeInOut')).toMatchObject({ easing: 'easeInOut' })
  })

  it('has no Animation while a Ramp has no duration', () => {
    expect(
      animationOf(
        script({
          nodes: [
            node('start', 'start', {}),
            node('n', 'rampMotorSpeed', { target: { kind: 'mobile' }, value: 9, duration: null, easing: 'linear' }),
          ],
          wires: [wire('start', 'n')],
        }),
      ),
    ).toBeNull()
  })
})

describe('exporting a Color', () => {
  it('exports a Set Color as setColor, with the Color as [red, green, blue]', () => {
    expect(
      exported(node('n', 'setColor', { target: { kind: 'cocoon', cocoonId: 'c5' }, value: { r: 255, g: 128, b: 0 } })),
    ).toEqual({ type: 'setColor', target: { cocoon: 4 }, value: [255, 128, 0], next: [] })
  })

  it('exports a Ramp Color as rampColor, with its seconds as milliseconds and its easing', () => {
    expect(
      exported(
        node('n', 'rampColor', {
          target: { kind: 'branch', branchId: 'b2' },
          value: { r: 0, g: 10, b: 200 },
          duration: 4,
          easing: 'linear',
        }),
      ),
    ).toEqual({
      type: 'rampColor',
      target: { branch: 1 },
      value: [0, 10, 200],
      duration: 4000,
      easing: 'linear',
      next: [],
    })
  })
})

describe('values a Set or Ramp cannot export', () => {
  const withLevel = (value: number) =>
    exported(node('n', 'setMotorSpeed', { target: { kind: 'mobile' }, value }))

  it('exports the ends of the 0–255 range', () => {
    expect(withLevel(0)).toMatchObject({ value: 0 })
    expect(withLevel(255)).toMatchObject({ value: 255 })
  })

  it('has no Animation while a level is outside 0–255 or not a whole number', () => {
    expect(withLevel(256)).toBeUndefined()
    expect(withLevel(-1)).toBeUndefined()
    expect(withLevel(12.5)).toBeUndefined()
  })

  it('has no Animation while a Color channel is outside 0–255', () => {
    expect(
      exported(node('n', 'setColor', { target: { kind: 'mobile' }, value: { r: 300, g: 0, b: 0 } })),
    ).toBeUndefined()
  })

  it('has no Animation while a Ramp has a negative duration or an unknown easing', () => {
    expect(
      exported(node('n', 'rampBrightness', { target: { kind: 'mobile' }, value: 1, duration: -1, easing: 'linear' })),
    ).toBeUndefined()
    expect(
      exported(
        node('n', 'rampBrightness', { target: { kind: 'mobile' }, value: 1, duration: 1, easing: 'bounce' as never }),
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
          node('spin', 'rampMotorSpeed', { target: { kind: 'mobile' }, value: 120, duration: 3, easing: 'easeIn' }),
          node('glow', 'setColor', { target: { kind: 'branch', branchId: 'b1' }, value: { r: 1, g: 2, b: 3 } }),
          node('dim', 'setBrightness', { target: { kind: 'branch', branchId: 'b2' }, value: 30 }),
          node('hold', 'wait', { duration: 1 }),
        ],
        wires: [wire('start', 'spin'), wire('spin', 'glow'), wire('spin', 'dim'), wire('spin', 'hold')],
      }),
    )

    expect(animation?.nodes).toMatchObject([
      { type: 'start', next: [1] },
      { type: 'rampMotor', next: [2, 3, 4] },
      { type: 'setColor', next: [] },
      { type: 'setBrightness', next: [] },
      { type: 'wait', next: [] },
    ])
  })

  it('starts parallel Paths straight from Start', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('white', 'setWhiteLevel', { target: { kind: 'mobile' }, value: 255 }),
          node('spin', 'setMotorSpeed', { target: { kind: 'mobile' }, value: 90 }),
        ],
        wires: [wire('start', 'white'), wire('start', 'spin')],
      }),
    )

    expect(animation?.nodes[0]).toEqual({ type: 'start', next: [1, 2] })
  })

  it('gives Paths that meet again the same index for the Node where they meet', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('white', 'setWhiteLevel', { target: { kind: 'mobile' }, value: 255 }),
          node('spin', 'setMotorSpeed', { target: { kind: 'mobile' }, value: 90 }),
          node('hold', 'wait', { duration: 2 }),
        ],
        wires: [wire('start', 'white'), wire('start', 'spin'), wire('white', 'hold'), wire('spin', 'hold')],
      }),
    )

    expect(animation?.nodes).toMatchObject([{ next: [1, 2] }, { next: [3] }, { next: [3] }, { type: 'wait', next: [] }])
    expect(animation?.nodes).toHaveLength(4)
  })
})
