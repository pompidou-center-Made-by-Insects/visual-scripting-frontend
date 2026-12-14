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

describe('problems with Value Nodes', () => {
  /** Start, then a Set Motor Speed drawing its Speed from `source`. */
  const spinFrom = (source: ReturnType<typeof node>) =>
    script({
      nodes: [node('start', 'start', {}), source, node('spin', 'setMotorSpeed', { target: { kind: 'mobile' }, value: 0 })],
      wires: [wire('start', 'spin'), dataWire(source.id, 'spin', 'value')],
    })

  describe('a Random Number whose minimum is greater than its maximum', () => {
    it('is an error on the Random Number, which blocks export', () => {
      const analysis = analyse(spinFrom(node('speed', 'randomNumber', { min: 200, max: 80 })), unoR3)

      expect(analysis.problems).toEqual([
        { severity: 'error', kind: 'minAboveMax', nodeId: 'speed', message: expect.stringContaining('Random Number') },
      ])
      expect(analysis.animation).toBeNull()
    })

    it('is no problem when the minimum equals the maximum', () => {
      const analysis = analyse(spinFrom(node('speed', 'randomNumber', { min: 80, max: 80 })), unoR3)

      expect(analysis.problems).toEqual([])
      expect(analysis.animation?.nodes[1]).toMatchObject({ value: { min: 80, max: 80 } })
    })
  })

  describe('a Random Number with a bound left empty', () => {
    it('is an error on the Random Number, naming the bound', () => {
      const analysis = analyse(spinFrom(node('speed', 'randomNumber', { min: 10, max: null })), unoR3)

      expect(analysis.problems).toEqual([
        { severity: 'error', kind: 'emptyField', nodeId: 'speed', message: expect.stringContaining('Maximum') },
      ])
      expect(analysis.animation).toBeNull()
    })
  })

  describe('a Random Color with an empty palette', () => {
    const tintFrom = (palette: { r: number; g: number; b: number }[]) =>
      script({
        nodes: [
          node('start', 'start', {}),
          node('hues', 'randomColor', { palette }),
          node('tint', 'setColor', { target: { kind: 'mobile' }, value: null }),
        ],
        wires: [wire('start', 'tint'), dataWire('hues', 'tint', 'value')],
      })

    it('is an error on the Random Color, which blocks export', () => {
      const analysis = analyse(tintFrom([]), unoR3)

      expect(analysis.problems).toEqual([
        { severity: 'error', kind: 'emptyPalette', nodeId: 'hues', message: expect.stringContaining('Random Color') },
      ])
      expect(analysis.animation).toBeNull()
    })

    it('is no problem once the palette has a swatch', () => {
      const analysis = analyse(tintFrom([{ r: 4, g: 5, b: 6 }]), unoR3)

      expect(analysis.problems).toEqual([])
      expect(analysis.animation?.nodes[1]).toMatchObject({ value: [[4, 5, 6]] })
    })
  })

  describe('a Random Number whose range goes beyond what a field it is wired into accepts', () => {
    it('is an error naming the Random Number and the field, on the Node with the field and on the Random Number', () => {
      const analysis = analyse(spinFrom(node('speed', 'randomNumber', { min: 0, max: 1000 })), unoR3)

      expect(analysis.problems).toEqual([
        {
          severity: 'error',
          kind: 'rangeDoesNotFit',
          nodeId: 'spin',
          relatedNodeIds: ['speed'],
          message: 'Random Number (0 to 1000) does not fit "Speed" of Set Motor Speed, which takes a whole number from 0 to 255.',
        },
      ])
      expect(analysis.animation).toBeNull()
    })

    it('is no problem when the range is exactly the limits of the field', () => {
      expect(problemsOf(spinFrom(node('speed', 'randomNumber', { min: 0, max: 255 })))).toEqual([])
    })

    it('is an error when the range starts below the least the field accepts', () => {
      expect(problemsOf(spinFrom(node('speed', 'randomNumber', { min: -1, max: 100 })))).toMatchObject([
        { kind: 'rangeDoesNotFit', nodeId: 'spin' },
      ])
    })

    it('is an error when the range is not whole numbers and the field takes only whole numbers', () => {
      expect(problemsOf(spinFrom(node('speed', 'randomNumber', { min: 0.5, max: 100 })))).toMatchObject([
        { kind: 'rangeDoesNotFit', nodeId: 'spin' },
      ])
    })

    /** Start, then a Wait drawing its duration from a Random Number of the given range. */
    const waitFor = (min: number, max: number) =>
      script({
        nodes: [
          node('start', 'start', {}),
          node('pause', 'randomNumber', { min, max }),
          node('hold', 'wait', { duration: 1 }),
        ],
        wires: [wire('start', 'hold'), dataWire('pause', 'hold', 'duration')],
      })

    it('is an error when the range can go below zero and the field is a duration', () => {
      const analysis = analyse(waitFor(-1, 5), unoR3)

      expect(analysis.problems).toEqual([
        {
          severity: 'error',
          kind: 'rangeDoesNotFit',
          nodeId: 'hold',
          relatedNodeIds: ['pause'],
          message: 'Random Number (-1 to 5) does not fit "Seconds" of Wait, which takes 0 seconds or more.',
        },
      ])
      expect(analysis.animation).toBeNull()
    })

    it('is no problem for a duration that is not whole seconds or is far above 255', () => {
      expect(problemsOf(waitFor(0, 0.25))).toEqual([])
      expect(problemsOf(waitFor(300.5, 1000))).toEqual([])
    })

    it('is raised only for the field the range does not fit when it is wired into one it fits and one it does not', () => {
      const analysis = analyse(
        script({
          nodes: [
            node('start', 'start', {}),
            node('amount', 'randomNumber', { min: 0, max: 1000 }),
            node('hold', 'wait', { duration: null }),
            node('spin', 'setMotorSpeed', { target: { kind: 'mobile' }, value: null }),
          ],
          wires: [
            wire('start', 'hold'),
            wire('hold', 'spin'),
            dataWire('amount', 'hold', 'duration'),
            dataWire('amount', 'spin', 'value'),
          ],
        }),
        unoR3,
      )

      expect(analysis.problems).toEqual([
        {
          severity: 'error',
          kind: 'rangeDoesNotFit',
          nodeId: 'spin',
          relatedNodeIds: ['amount'],
          message: expect.stringContaining('"Speed" of Set Motor Speed'),
        },
      ])
      expect(analysis.animation).toBeNull()
    })
  })

  describe('a typed value beyond what its field accepts', () => {
    const spinAt = (value: number) =>
      script({
        nodes: [node('start', 'start', {}), node('spin', 'setMotorSpeed', { target: { kind: 'mobile' }, value })],
        wires: [wire('start', 'spin')],
      })

    it('is an error on its Node, naming the field, rather than a silently blocked export', () => {
      const analysis = analyse(spinAt(1000), unoR3)

      expect(analysis.problems).toEqual([
        {
          severity: 'error',
          kind: 'valueOutOfRange',
          nodeId: 'spin',
          message: 'Set Motor Speed: "Speed" must be a whole number from 0 to 255.',
        },
      ])
      expect(analysis.animation).toBeNull()
    })

    it('is no problem at the limit of the field', () => {
      expect(problemsOf(spinAt(255))).toEqual([])
    })

    it('is not raised for a typed value a Value Node has taken the place of', () => {
      const wired = spinAt(1000)
      const analysis = analyse(
        {
          ...wired,
          nodes: [...wired.nodes, node('speed', 'randomNumber', { min: 1, max: 2 })],
          wires: [...wired.wires, dataWire('speed', 'spin', 'value')],
        },
        unoR3,
      )

      expect(analysis.problems).toEqual([])
      expect(analysis.animation?.nodes[1]).toMatchObject({ value: { min: 1, max: 2 } })
    })
  })

  it('raises no problem for a Value Node that only Nodes not connected to Start draw from', () => {
    const analysis = analyse(
      script({
        nodes: [
          node('start', 'start', {}),
          node('speed', 'randomNumber', { min: 900, max: 1 }),
          node('stray', 'setMotorSpeed', { target: { kind: 'mobile' }, value: null }),
        ],
        wires: [dataWire('speed', 'stray', 'value')],
      }),
      unoR3,
    )

    expect(analysis.problems).toEqual([
      { severity: 'warning', kind: 'unreachable', nodeId: 'stray', message: expect.any(String) },
    ])
    expect(analysis.animation).not.toBeNull()
  })
})
