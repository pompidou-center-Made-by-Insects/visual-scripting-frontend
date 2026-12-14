import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import { analyse } from './analyse'
import { dataWire, node, script, wire } from './testing'

const animationOf = (s: Parameters<typeof analyse>[0]) => analyse(s, unoR3).animation
const problemsOf = (s: Parameters<typeof analyse>[0]) => analyse(s, unoR3).problems

describe('exporting Value Nodes', () => {
  it('inlines a Random Number into the Node it is wired into, as a {min, max} range', () => {
    const analysis = analyse(
      script({
        nodes: [
          node('start', 'start', {}),
          node('speed', 'randomNumber', { min: 80, max: 200 }),
          node('spin', 'setMotorSpeed', { target: { kind: 'branch', branchId: 'b1' }, value: 255, perCocoon: false }),
        ],
        wires: [wire('start', 'spin'), dataWire('speed', 'spin', 'value')],
      }),
      unoR3,
    )

    expect(analysis.problems).toEqual([])
    expect(analysis.animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { type: 'setMotor', target: { branch: 0 }, value: { min: 80, max: 200 }, perCocoon: false, next: [] },
    ])
  })

  it('inlines one Random Number into every Node it is wired into, each with its own copy of the range', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('amount', 'randomNumber', { min: 10, max: 90 }),
          node('spin', 'setMotorSpeed', { target: { kind: 'mobile' }, value: null }),
          node('glow', 'rampWhiteLevel', {
            target: { kind: 'cocoon', cocoonId: 'c4' },
            value: null,
            duration: 2,
            easing: 'linear',
          }),
          node('dim', 'setBrightness', { target: { kind: 'mobile' }, value: 30 }),
        ],
        wires: [
          wire('start', 'spin'),
          wire('spin', 'glow'),
          wire('glow', 'dim'),
          dataWire('amount', 'spin', 'value'),
          dataWire('amount', 'glow', 'value'),
        ],
      }),
    )

    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { type: 'setMotor', target: { mobile: true }, value: { min: 10, max: 90 }, perCocoon: false, next: [2] },
      {
        type: 'rampWhite',
        target: { cocoon: 3 },
        value: { min: 10, max: 90 },
        perCocoon: false,
        duration: 2000,
        easing: 'linear',
        next: [3],
      },
      { type: 'setBrightness', target: { mobile: true }, value: 30, next: [] },
    ])
  })

  it('exports a random duration of a Wait as a range in milliseconds', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('pause', 'randomNumber', { min: 2, max: 6.5 }),
          node('hold', 'wait', { duration: 1 }),
        ],
        wires: [wire('start', 'hold'), dataWire('pause', 'hold', 'duration')],
      }),
    )

    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { type: 'wait', duration: { min: 2000, max: 6500 }, next: [] },
    ])
  })

  it('exports a random duration of a Ramp as a range in milliseconds, beside its typed value', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('time', 'randomNumber', { min: 0.5, max: 3 }),
          node('spin', 'rampMotorSpeed', {
            target: { kind: 'branch', branchId: 'b2' },
            value: 200,
            duration: null,
            easing: 'easeOut',
          }),
        ],
        wires: [wire('start', 'spin'), dataWire('time', 'spin', 'duration')],
      }),
    )

    expect(animation?.nodes[1]).toEqual({
      type: 'rampMotor',
      target: { branch: 1 },
      value: 200,
      duration: { min: 500, max: 3000 },
      easing: 'easeOut',
      next: [],
    })
  })

  it('inlines a Random Color as the list of RGB values of its palette', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('hues', 'randomColor', {
            palette: [
              { r: 255, g: 0, b: 0 },
              { r: 0, g: 10, b: 200 },
              { r: 255, g: 128, b: 0 },
            ],
          }),
          node('tint', 'setColor', { target: { kind: 'mobile' }, value: { r: 1, g: 2, b: 3 } }),
          node('drift', 'rampColor', {
            target: { kind: 'branch', branchId: 'b1' },
            value: null,
            duration: 4,
            easing: 'linear',
          }),
        ],
        wires: [
          wire('start', 'tint'),
          wire('tint', 'drift'),
          dataWire('hues', 'tint', 'value'),
          dataWire('hues', 'drift', 'value'),
        ],
      }),
    )

    const palette = [
      [255, 0, 0],
      [0, 10, 200],
      [255, 128, 0],
    ]
    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { type: 'setColor', target: { mobile: true }, value: palette, perCocoon: false, next: [2] },
      {
        type: 'rampColor',
        target: { branch: 0 },
        value: palette,
        perCocoon: false,
        duration: 4000,
        easing: 'linear',
        next: [],
      },
    ])
  })

  it('exports "vary per Cocoon" as perCocoon on a Node with a random value', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('level', 'randomNumber', { min: 0, max: 255 }),
          node('scatter', 'setWhiteLevel', {
            target: { kind: 'branch', branchId: 'b1' },
            value: null,
            perCocoon: true,
          }),
          node('together', 'rampBrightness', {
            target: { kind: 'mobile' },
            value: null,
            perCocoon: false,
            duration: 1,
            easing: 'linear',
          }),
        ],
        wires: [
          wire('start', 'scatter'),
          wire('scatter', 'together'),
          dataWire('level', 'scatter', 'value'),
          dataWire('level', 'together', 'value'),
        ],
      }),
    )

    expect(animation?.nodes.slice(1)).toEqual([
      { type: 'setWhite', target: { branch: 0 }, value: { min: 0, max: 255 }, perCocoon: true, next: [2] },
      {
        type: 'rampBrightness',
        target: { mobile: true },
        value: { min: 0, max: 255 },
        perCocoon: false,
        duration: 1000,
        easing: 'linear',
        next: [],
      },
    ])
  })

  it('leaves perCocoon out of a Node whose value is typed, where there is nothing to draw', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('light', 'setWhiteLevel', { target: { kind: 'branch', branchId: 'b1' }, value: 90, perCocoon: true }),
        ],
        wires: [wire('start', 'light')],
      }),
    )

    expect(animation?.nodes[1]).toEqual({ type: 'setWhite', target: { branch: 0 }, value: 90, next: [] })
  })

  it('does not export a Value Node no Node draws from, and raises no problem for it', () => {
    const analysis = analyse(
      script({
        nodes: [
          node('start', 'start', {}),
          node('spare', 'randomNumber', { min: 9, max: 1 }),
          node('unused hues', 'randomColor', { palette: [] }),
          node('hold', 'wait', { duration: 1 }),
        ],
        wires: [wire('start', 'hold')],
      }),
      unoR3,
    )

    expect(analysis.problems).toEqual([])
    expect(analysis.animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { type: 'wait', duration: 1000, next: [] },
    ])
  })
})
