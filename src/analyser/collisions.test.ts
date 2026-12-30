import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import { BODY, DONE } from '../script/catalog'
import { analyse } from './analyse'
import { node, builtMobile, script, wire } from './testing'
import type { Direction, ScriptNode, Target } from '../script/types'

const analysisOf = (s: Parameters<typeof analyse>[0]) => analyse(s, unoR3)
/** The collision warnings of a Script, as the pairs of Nodes they name. */
const collisionsOf = (s: Parameters<typeof analyse>[0]) =>
  analysisOf(s)
    .problems.filter((problem) => problem.kind === 'collision')
    .map((problem) => [problem.nodeId, ...(problem.relatedNodeIds ?? [])])

const cocoon = (cocoonId: string): Target => ({ kind: 'cocoon', cocoonId })
const branch = (branchId: string): Target => ({ kind: 'branch', branchId })
const mobile: Target = { kind: 'mobile' }

const start = node('start', 'start', {})
const wait = (id: string, seconds = 1) => node(id, 'wait', { duration: seconds })
const setBrightness = (id: string, target: Target) => node(id, 'setBrightness', { target, value: 200, duration: 0, easing: 'linear' })
/** A Set Brightness over 5 seconds: still in progress while a parallel Path acts on the same Cocoon. */
const gradualBrightness = (id: string, target: Target) =>
  node(id, 'setBrightness', { target, value: 200, duration: 5, easing: 'linear' })

const changeBrightness = (id: string, target: Target, direction: Direction = 'up') =>
  node(id, 'changeBrightness', { target, direction, amount: 50, duration: 5, easing: 'linear' })

const repeat = (id: string, count: number) => node(id, 'repeat', { count })
const waitForAll = (id: string) => node(id, 'waitForAll', {})
/** A Random Choice whose options are named by the keys, with the given weights. */
const choice = (id: string, weights: Record<string, number>) =>
  node(id, 'randomChoice', { options: Object.entries(weights).map(([option, weight]) => ({ id: option, weight })) })

describe('the collision warning', () => {
  it('warns, naming both Nodes, when parallel Paths act on the same property of the same Cocoon, and still exports', () => {
    const { problems, animation } = analysisOf(
      script({
        nodes: [start, gradualBrightness('dim', cocoon('c1')), setBrightness('flash', cocoon('c1'))],
        wires: [wire('start', 'dim'), wire('start', 'flash')],
      }),
    )

    expect(problems).toEqual([
      {
        severity: 'warning',
        kind: 'collision',
        message:
          'Two Set Brightness Nodes may run at the same time, on parallel Paths, and both act on the Brightness of Cocoon 1. Whichever runs later wins.',
        nodeId: 'dim',
        relatedNodeIds: ['flash'],
      },
    ])
    expect(animation).not.toBeNull()
  })

  it('goes on warning about Nodes further along parallel Paths', () => {
    expect(
      collisionsOf(
        script({
          nodes: [start, wait('a'), wait('b'), gradualBrightness('dim', cocoon('c1')), setBrightness('flash', cocoon('c1'))],
          wires: [wire('start', 'a'), wire('start', 'b'), wire('a', 'dim'), wire('b', 'flash')],
        }),
      ),
    ).toEqual([['dim', 'flash']])
  })

  it('warns about a Node that parallel Paths both lead to, since it may run twice at once', () => {
    const { problems } = analysisOf(
      script({
        nodes: [start, wait('a'), wait('b', 2), gradualBrightness('dim', cocoon('c1'))],
        wires: [wire('start', 'a'), wire('start', 'b'), wire('a', 'dim'), wire('b', 'dim')],
      }),
    )

    expect(problems).toEqual([
      { severity: 'warning', kind: 'collision', message: expect.stringContaining('twice'), nodeId: 'dim' },
    ])
  })

  describe('with a Change', () => {
    /** The problems of a Script of two Nodes begun together. */
    const together = (one: ScriptNode, other: ScriptNode) =>
      analysisOf(script({ nodes: [start, one, other], wires: [wire('start', one.id), wire('start', other.id)] })).problems
    const notAdded = 'Whichever runs later wins: the earlier one stops part-way, and the amounts do not add up.'

    it('says of two Changes that the earlier stops part-way and the amounts do not add up', () => {
      expect(together(changeBrightness('up', mobile), changeBrightness('down', cocoon('c1'), 'down'))).toEqual([
        {
          severity: 'warning',
          kind: 'collision',
          message: `Two Change Brightness Nodes may run at the same time, on parallel Paths, and both act on the Brightness of Cocoon 1. ${notAdded}`,
          nodeId: 'up',
          relatedNodeIds: ['down'],
        },
      ])
    })

    it('says so of a Change and a Set, whichever comes first', () => {
      const messageOf = (one: ScriptNode, other: ScriptNode) => together(one, other).map((problem) => problem.message)

      expect(messageOf(changeBrightness('up', mobile), setBrightness('flash', cocoon('c1')))).toEqual([
        `Change Brightness and Set Brightness may run at the same time, on parallel Paths, and both act on the Brightness of Cocoon 1. ${notAdded}`,
      ])
      expect(messageOf(setBrightness('flash', cocoon('c1')), changeBrightness('up', mobile))).toEqual([
        `Set Brightness and Change Brightness may run at the same time, on parallel Paths, and both act on the Brightness of Cocoon 1. ${notAdded}`,
      ])
    })

    it('says so of a Change that parallel Paths both lead to', () => {
      const { problems } = analysisOf(
        script({
          nodes: [start, wait('a'), wait('b', 2), changeBrightness('up', cocoon('c1'))],
          wires: [wire('start', 'a'), wire('start', 'b'), wire('a', 'up'), wire('b', 'up')],
        }),
      )

      expect(problems).toEqual([
        {
          severity: 'warning',
          kind: 'collision',
          message: `Change Brightness may run twice at the same time, on parallel Paths that both lead to it, and acts on the Brightness of Cocoon 1 each time. ${notAdded}`,
          nodeId: 'up',
        },
      ])
    })

    it('does not warn for the other property, other Cocoons, or one after the other', () => {
      const motor = node('spin', 'changeMotorSpeed', { target: mobile, direction: 'up', amount: 5, duration: 1, easing: 'linear' })

      expect(together(changeBrightness('up', mobile), motor)).toEqual([])
      expect(together(changeBrightness('up', branch('b1')), changeBrightness('down', branch('b2'), 'down'))).toEqual([])
      expect(
        collisionsOf(
          script({
            nodes: [start, changeBrightness('up', mobile), changeBrightness('down', mobile, 'down')],
            wires: [wire('start', 'up'), wire('up', 'down')],
          }),
        ),
      ).toEqual([])
    })
  })

  describe('Targets that share a Cocoon', () => {
    /** Two Sets of the Brightness begun together, one on each Target. */
    const together = (one: Target, other: Target, mobileSetup?: Parameters<typeof script>[0]['mobile']) =>
      script({
        nodes: [start, setBrightness('one', one), setBrightness('other', other)],
        wires: [wire('start', 'one'), wire('start', 'other')],
        mobile: mobileSetup,
      })

    it('warns for a Branch and one of its Cocoons, naming the Cocoon', () => {
      const { problems } = analysisOf(together(branch('b1'), cocoon('c2')))

      expect(problems).toEqual([
        {
          severity: 'warning',
          kind: 'collision',
          message: expect.stringContaining('the Brightness of Cocoon 2.'),
          nodeId: 'one',
          relatedNodeIds: ['other'],
        },
      ])
    })

    it('does not warn for a Branch and a Cocoon of another Branch', () => {
      expect(collisionsOf(together(branch('b1'), cocoon('c4')))).toEqual([])
    })

    it('warns for the whole Mobile and a Cocoon', () => {
      expect(collisionsOf(together(mobile, cocoon('c5')))).toEqual([['one', 'other']])
    })

    it('warns for the whole Mobile and a Branch, naming the Branch', () => {
      const { problems } = analysisOf(together(branch('b2'), mobile))

      expect(problems).toMatchObject([{ kind: 'collision', message: expect.stringContaining('the Brightness of Branch 2.') }])
    })

    it('warns for the whole Mobile twice, naming the whole Mobile', () => {
      const { problems } = analysisOf(together(mobile, mobile))

      expect(problems).toMatchObject([
        { kind: 'collision', message: expect.stringContaining('the Brightness of the whole Mobile.') },
      ])
    })

    it('warns for the same Branch twice, but not for two different Branches or two different Cocoons', () => {
      expect(collisionsOf(together(branch('b1'), branch('b1')))).toEqual([['one', 'other']])
      expect(collisionsOf(together(branch('b1'), branch('b2')))).toEqual([])
      expect(collisionsOf(together(cocoon('c1'), cocoon('c2')))).toEqual([])
    })

    it('follows the Mobile Setup: the same two Targets collide only while the Branch holds the Cocoon', () => {
      const moved = {
        cocoons: builtMobile.cocoons,
        branches: [
          { id: 'b1', name: 'Branch 1', cocoonIds: ['c1', 'c2'] },
          { id: 'b2', name: 'Branch 2', cocoonIds: ['c3', 'c4', 'c5'] },
        ],
      }

      expect(collisionsOf(together(branch('b1'), cocoon('c3')))).toEqual([['one', 'other']])
      expect(collisionsOf(together(branch('b1'), cocoon('c3'), moved))).toEqual([])
    })

    it('does not warn about a Node with no Target yet', () => {
      const unset = script({
        nodes: [start, setBrightness('one', mobile), node('other', 'setBrightness', { target: null, value: 1, duration: 0, easing: 'linear' })],
        wires: [wire('start', 'one'), wire('start', 'other')],
      })

      expect(collisionsOf(unset)).toEqual([])
    })
  })

  describe('the two properties of a Cocoon', () => {
    const c1 = cocoon('c1')
    const acts = {
      setMotor: node('setMotor', 'setMotorSpeed', { target: c1, value: 9, duration: 0, easing: 'linear' }),
      gradualMotor: node('gradualMotor', 'setMotorSpeed', { target: c1, value: 9, duration: 1, easing: 'linear' }),
      setBrightness: node('setBrightness', 'setBrightness', { target: c1, value: 9, duration: 0, easing: 'linear' }),
      gradualBrightness: node('gradualBrightness', 'setBrightness', { target: c1, value: 9, duration: 1, easing: 'linear' }),
    }
    const allTogether = script({
      nodes: [start, ...Object.values(acts)],
      wires: Object.keys(acts).map((id) => wire('start', id)),
    })

    it('do not collide with each other: on one Cocoon, only two Sets of the same property warn', () => {
      expect(collisionsOf(allTogether)).toEqual([
        ['setMotor', 'gradualMotor'],
        ['setBrightness', 'gradualBrightness'],
      ])
    })

    it('names the property in the warning', () => {
      const messages = analysisOf(allTogether).problems.map((problem) => problem.message)

      expect(messages).toEqual([
        expect.stringContaining('the Motor Speed of Cocoon 1'),
        expect.stringContaining('the Brightness of Cocoon 1'),
      ])
    })
  })

  describe('Nodes in sequence', () => {
    it('do not warn: one after the other on one Path', () => {
      expect(
        collisionsOf(
          script({
            nodes: [start, gradualBrightness('dim', cocoon('c1')), wait('hold'), setBrightness('flash', cocoon('c1'))],
            wires: [wire('start', 'dim'), wire('dim', 'hold'), wire('hold', 'flash')],
          }),
        ),
      ).toEqual([])
    })

    it('do not warn when the earlier one is before the place where the Paths split', () => {
      expect(
        collisionsOf(
          script({
            nodes: [start, setBrightness('first', mobile), gradualBrightness('dim', cocoon('c1')), setBrightness('flash', cocoon('c2'))],
            wires: [wire('start', 'first'), wire('first', 'dim'), wire('first', 'flash')],
          }),
        ),
      ).toEqual([])
    })

    it('warn against a parallel Path wherever they are on their own', () => {
      expect(
        collisionsOf(
          script({
            nodes: [start, gradualBrightness('dim', cocoon('c1')), setBrightness('flash', cocoon('c1')), setBrightness('aside', branch('b1'))],
            wires: [wire('start', 'dim'), wire('dim', 'flash'), wire('start', 'aside')],
          }),
        ),
      ).toEqual([
        ['dim', 'aside'],
        ['aside', 'flash'],
      ])
    })
  })

  describe('the options of a Random Choice', () => {
    it('do not warn against each other, since only one of them runs', () => {
      expect(
        collisionsOf(
          script({
            nodes: [start, choice('pick', { a: 1, b: 3 }), gradualBrightness('dim', cocoon('c1')), setBrightness('flash', cocoon('c1'))],
            wires: [wire('start', 'pick'), wire('pick', 'dim', 'a'), wire('pick', 'flash', 'b')],
          }),
        ),
      ).toEqual([])
    })

    it('warn when two Paths begin from the same option', () => {
      expect(
        collisionsOf(
          script({
            nodes: [start, choice('pick', { a: 1, b: 3 }), gradualBrightness('dim', cocoon('c1')), setBrightness('flash', cocoon('c1'))],
            wires: [wire('start', 'pick'), wire('pick', 'dim', 'a'), wire('pick', 'flash', 'a')],
          }),
        ),
      ).toEqual([['dim', 'flash']])
    })

    it('warn against a Path that runs alongside the Random Choice', () => {
      expect(
        collisionsOf(
          script({
            nodes: [
              start,
              choice('pick', { a: 1, b: 3 }),
              setBrightness('aside', mobile),
              gradualBrightness('dim', cocoon('c1')),
              setBrightness('flash', cocoon('c1')),
            ],
            wires: [wire('start', 'pick'), wire('start', 'aside'), wire('pick', 'dim', 'a'), wire('pick', 'flash', 'b')],
          }),
        ),
      ).toEqual([
        ['aside', 'dim'],
        ['aside', 'flash'],
      ])
    })
  })

  describe('a Wait for All', () => {
    it('keeps what follows it from warning against the Paths it joined, which have ended by then', () => {
      expect(
        collisionsOf(
          script({
            nodes: [
              start,
              gradualBrightness('dim', cocoon('c1')),
              setBrightness('flash', cocoon('c1')),
              waitForAll('both'),
              setBrightness('after', mobile),
            ],
            wires: [
              wire('start', 'dim'),
              wire('start', 'flash'),
              wire('dim', 'both'),
              wire('flash', 'both'),
              wire('both', 'after'),
            ],
          }),
        ),
        // The two it joins still run alongside each other.
      ).toEqual([['dim', 'flash']])
    })

    it('does not keep what follows it from warning against a Path it does not join', () => {
      expect(
        collisionsOf(
          script({
            nodes: [
              start,
              gradualBrightness('dim', cocoon('c1')),
              wait('hold'),
              setBrightness('aside', cocoon('c2')),
              waitForAll('both'),
              setBrightness('after', mobile),
            ],
            wires: [
              wire('start', 'dim'),
              wire('start', 'hold'),
              wire('start', 'aside'),
              wire('dim', 'both'),
              wire('hold', 'both'),
              wire('both', 'after'),
            ],
          }),
        ),
      ).toEqual([['aside', 'after']])
    })

    it('does not keep apart a Path that splits off before it from what follows it', () => {
      expect(
        collisionsOf(
          script({
            nodes: [
              start,
              wait('one'),
              wait('other'),
              // Begun alongside the wire into the Wait for All, and not joined by it.
              gradualBrightness('stray', cocoon('c1')),
              waitForAll('both'),
              setBrightness('after', cocoon('c1')),
            ],
            wires: [
              wire('start', 'one'),
              wire('start', 'other'),
              wire('one', 'both'),
              wire('one', 'stray'),
              wire('other', 'both'),
              wire('both', 'after'),
            ],
          }),
        ),
      ).toEqual([['stray', 'after']])
    })
  })

  describe('a Repeat', () => {
    it('does not warn between its Body and its Done, nor between one pass of the Body and the next', () => {
      expect(
        collisionsOf(
          script({
            nodes: [start, repeat('again', 3), gradualBrightness('dim', cocoon('c1')), setBrightness('flash', cocoon('c1'))],
            wires: [wire('start', 'again'), wire('again', 'dim', BODY), wire('again', 'flash', DONE)],
          }),
        ),
      ).toEqual([])
    })

    it('warns between parallel Paths begun from its Body', () => {
      expect(
        collisionsOf(
          script({
            nodes: [start, repeat('again', 3), gradualBrightness('dim', cocoon('c1')), setBrightness('flash', cocoon('c1'))],
            wires: [wire('start', 'again'), wire('again', 'dim', BODY), wire('again', 'flash', BODY)],
          }),
        ),
      ).toEqual([['dim', 'flash']])
    })

    it('warns between a Path that runs alongside it and both its Body and its Done', () => {
      expect(
        collisionsOf(
          script({
            nodes: [
              start,
              repeat('again', 3),
              wait('hold'),
              setBrightness('aside', mobile),
              gradualBrightness('dim', cocoon('c1')),
              setBrightness('flash', cocoon('c2')),
            ],
            wires: [
              wire('start', 'again'),
              wire('start', 'hold'),
              wire('hold', 'aside'),
              wire('again', 'dim', BODY),
              wire('again', 'flash', DONE),
            ],
          }),
        ),
      ).toEqual([
        ['dim', 'aside'],
        ['flash', 'aside'],
      ])
    })

    it('does not warn between its Body and what follows a Wait for All that its Done leads into', () => {
      expect(
        collisionsOf(
          script({
            nodes: [
              start,
              repeat('again', 3),
              wait('hold'),
              gradualBrightness('dim', cocoon('c1')),
              waitForAll('both'),
              setBrightness('after', cocoon('c1')),
            ],
            wires: [
              wire('start', 'again'),
              wire('start', 'hold'),
              wire('again', 'dim', BODY),
              wire('again', 'both', DONE),
              wire('hold', 'both'),
              wire('both', 'after'),
            ],
          }),
        ),
      ).toEqual([])
    })
  })

  it('comes after every error and does not stop the other warnings', () => {
    const { problems, animation } = analysisOf(
      script({
        nodes: [
          start,
          gradualBrightness('dim', cocoon('c1')),
          setBrightness('flash', cocoon('c1')),
          node('empty', 'wait', { duration: null }),
          wait('stray'),
        ],
        wires: [wire('start', 'dim'), wire('start', 'flash'), wire('flash', 'empty')],
      }),
    )

    expect(problems.map((problem) => [problem.severity, problem.kind])).toEqual([
      ['error', 'emptyField'],
      ['warning', 'collision'],
      ['warning', 'unreachable'],
    ])
    // The empty field blocks export; the collision alone did not, above.
    expect(animation).toBeNull()
  })

  it('leaves out Nodes that are not connected to Start, which never run', () => {
    expect(
      collisionsOf(
        script({
          nodes: [start, wait('loose'), gradualBrightness('dim', cocoon('c1')), setBrightness('flash', cocoon('c1'))],
          wires: [wire('loose', 'dim'), wire('loose', 'flash')],
        }),
      ),
    ).toEqual([])
  })
})
