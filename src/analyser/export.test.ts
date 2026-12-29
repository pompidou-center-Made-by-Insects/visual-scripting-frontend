import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import { analyse } from './analyse'
import { node, script, wire } from './testing'

const animationOf = (s: Parameters<typeof analyse>[0]) => analyse(s, unoR3).animation

describe('exporting the Animation', () => {
  it('exports a Script holding only Start as version 1 with the Mobile layout numbered from 0', () => {
    const animation = animationOf(script({ nodes: [node('start', 'start', {})] }))

    expect(animation).toEqual({
      version: 1,
      mobile: { cocoons: 5, branches: [[0, 1, 2], [3, 4]] },
      start: 0,
      nodes: [{ type: 'start', next: [] }],
    })
  })

  it('exports a Wait duration in seconds, as the artist typed it', () => {
    const animation = animationOf(
      script({
        nodes: [node('start', 'start', {}), node('hold', 'wait', { duration: 2.5 })],
        wires: [wire('start', 'hold')],
      }),
    )

    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { type: 'wait', duration: 2.5, next: [] },
    ])
  })

  it('rounds a duration typed with more than three decimals to three', () => {
    const animation = animationOf(
      script({
        nodes: [node('start', 'start', {}), node('hold', 'wait', { duration: 0.33333 })],
        wires: [wire('start', 'hold')],
      }),
    )

    expect(animation?.nodes[1]).toEqual({ type: 'wait', duration: 0.333, next: [] })
  })

  it('exports a Set Brightness on one Cocoon with the Cocoon numbered from 0', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('light', 'setBrightness', { target: { kind: 'cocoon', cocoonId: 'c4' }, value: 200, duration: 0, easing: 'linear' }),
        ],
        wires: [wire('start', 'light')],
      }),
    )

    expect(animation?.nodes[1]).toEqual({ type: 'setBrightness', target: { cocoon: 3 }, value: 200, duration: 0, easing: 'linear', next: [] })
  })

  it('exports a Branch Target with the Branch numbered from 0', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('light', 'setBrightness', { target: { kind: 'branch', branchId: 'b2' }, value: 40, duration: 0, easing: 'linear' }),
        ],
        wires: [wire('start', 'light')],
      }),
    )

    expect(animation?.nodes[1]).toEqual({ type: 'setBrightness', target: { branch: 1 }, value: 40, duration: 0, easing: 'linear', next: [] })
  })

  it('exports a whole-Mobile Target as { mobile: true }', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('light', 'setBrightness', { target: { kind: 'mobile' }, value: 0, duration: 0, easing: 'linear' }),
        ],
        wires: [wire('start', 'light')],
      }),
    )

    expect(animation?.nodes[1]).toEqual({ type: 'setBrightness', target: { mobile: true }, value: 0, duration: 0, easing: 'linear', next: [] })
  })

  it('indexes Nodes in the order the wires lead from Start, whatever order the Script holds them in', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('second hold', 'wait', { duration: 0.25 }),
          node('light', 'setBrightness', { target: { kind: 'mobile' }, value: 255, duration: 0, easing: 'linear' }),
          node('start', 'start', {}),
          node('first hold', 'wait', { duration: 3 }),
        ],
        wires: [wire('first hold', 'second hold'), wire('light', 'first hold'), wire('start', 'light')],
      }),
    )

    expect(animation).toMatchObject({
      start: 0,
      nodes: [
        { type: 'start', next: [1] },
        { type: 'setBrightness', value: 255, duration: 0, easing: 'linear', next: [2] },
        { type: 'wait', duration: 3, next: [3] },
        { type: 'wait', duration: 0.25, next: [] },
      ],
    })
  })

  it('leaves out Nodes that are not reachable from Start', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('stray', 'wait', { duration: 9 }),
          node('stray light', 'setBrightness', { target: { kind: 'mobile' }, value: 1, duration: 0, easing: 'linear' }),
          node('start', 'start', {}),
          node('hold', 'wait', { duration: 1 }),
        ],
        wires: [wire('stray', 'stray light'), wire('start', 'hold')],
      }),
    )

    expect(animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { type: 'wait', duration: 1, next: [] },
    ])
  })

  it('numbers Cocoons and Branches by their position in the Mobile Setup', () => {
    const animation = animationOf(
      script({
        mobile: {
          cocoons: [
            { id: 'top', name: 'Top' },
            { id: 'left', name: 'Left' },
            { id: 'right', name: 'Right' },
          ],
          branches: [
            { id: 'sides', name: 'Sides', cocoonIds: ['left', 'right'] },
            { id: 'crown', name: 'Crown', cocoonIds: ['top'] },
          ],
        },
        nodes: [
          node('start', 'start', {}),
          node('a', 'setBrightness', { target: { kind: 'cocoon', cocoonId: 'right' }, value: 10, duration: 0, easing: 'linear' }),
          node('b', 'setBrightness', { target: { kind: 'branch', branchId: 'crown' }, value: 20, duration: 0, easing: 'linear' }),
        ],
        wires: [wire('start', 'a'), wire('a', 'b')],
      }),
    )

    expect(animation).toMatchObject({
      mobile: { cocoons: 3, branches: [[1, 2], [0]] },
      nodes: [{ type: 'start' }, { target: { cocoon: 2 } }, { target: { branch: 1 } }],
    })
  })

  it('exports a layout with more Cocoons, a Cocoon on no Branch and an empty Branch, without names', () => {
    const animation = animationOf(
      script({
        mobile: {
          cocoons: [
            { id: 'k1', name: 'Lantern' },
            { id: 'k2', name: '' },
            { id: 'k3', name: 'Moth' },
            { id: 'k4', name: 'Cocoon 4' },
            { id: 'k5', name: 'Cocoon 5' },
            { id: 'k6', name: 'Cocoon 6' },
            { id: 'k7', name: 'Loose' },
          ],
          branches: [
            { id: 'high', name: 'High', cocoonIds: ['k6', 'k1'] },
            { id: 'bare', name: 'Bare', cocoonIds: [] },
            { id: 'low', name: 'Low', cocoonIds: ['k2', 'k3', 'k4', 'k5'] },
          ],
        },
        nodes: [
          node('start', 'start', {}),
          node('a', 'setBrightness', { target: { kind: 'cocoon', cocoonId: 'k7' }, value: 10, duration: 0, easing: 'linear' }),
          node('b', 'setBrightness', { target: { kind: 'branch', branchId: 'low' }, value: 20, duration: 0, easing: 'linear' }),
        ],
        wires: [wire('start', 'a'), wire('a', 'b')],
      }),
    )

    expect(animation).toEqual({
      version: 1,
      mobile: { cocoons: 7, branches: [[5, 0], [], [1, 2, 3, 4]] },
      start: 0,
      nodes: [
        { type: 'start', next: [1] },
        { type: 'setBrightness', target: { cocoon: 6 }, value: 10, duration: 0, easing: 'linear', next: [2] },
        { type: 'setBrightness', target: { branch: 2 }, value: 20, duration: 0, easing: 'linear', next: [] },
      ],
    })
  })

  it('has no Animation while a reachable Node has an empty field', () => {
    const animation = animationOf(
      script({
        nodes: [node('start', 'start', {}), node('hold', 'wait', { duration: null })],
        wires: [wire('start', 'hold')],
      }),
    )

    expect(animation).toBeNull()
  })

  it('has no Animation while a reachable Node targets a Cocoon that is not in the Mobile Setup', () => {
    const animation = animationOf(
      script({
        nodes: [
          node('start', 'start', {}),
          node('light', 'setBrightness', { target: { kind: 'cocoon', cocoonId: 'gone' }, value: 5, duration: 0, easing: 'linear' }),
        ],
        wires: [wire('start', 'light')],
      }),
    )

    expect(animation).toBeNull()
  })

  it('has no Animation without exactly one Start', () => {
    expect(animationOf(script({ nodes: [] }))).toBeNull()
    expect(animationOf(script({ nodes: [node('a', 'start', {}), node('b', 'start', {})] }))).toBeNull()
  })

  it('still exports when only an unreachable Node has an empty field', () => {
    const animation = animationOf(
      script({ nodes: [node('start', 'start', {}), node('stray', 'wait', { duration: null })] }),
    )

    expect(animation?.nodes).toEqual([{ type: 'start', next: [] }])
  })
})
