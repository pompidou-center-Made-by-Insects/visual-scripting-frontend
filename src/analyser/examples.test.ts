import { describe, expect, it } from 'vitest'
import showcaseAnimation from '../../docs/examples/showcase.animation.json'
import showcaseScript from '../../docs/examples/showcase.script.json?raw'
import singleCocoonAnimation from '../../docs/examples/single-cocoon.animation.json'
import singleCocoonScript from '../../docs/examples/single-cocoon.script.json?raw'
import { unoR3 } from '../boards/profiles'
import { catalog } from '../script/catalog'
import { parseScriptFile } from '../script/file'
import type { NodeType, Script } from '../script/types'
import { analyse } from './analyse'
import type { Animation, AnimationEasing, AnimationNode, AnimationNumber } from './animation'
import { seededRandom } from './fuzz/random'
import { play, type Move } from './fuzz/simulator'

/**
 * The complete examples in `docs/examples/`, which show the firmware what the
 * editor exports. Each Animation is the export of the Script beside it. When
 * an export changes on purpose, open the Script in the editor and export it
 * again over the Animation.
 */
const examples = [
  {
    name: 'showcase',
    script: opened(showcaseScript),
    file: showcaseAnimation,
    layout: { cocoons: 5, branches: [[0, 1, 2], [3, 4]] },
    leftOut: [] as NodeType[],
    seconds: 120,
    // The rest of the Branch goes on to full beside the Cocoon that is cut short.
    cutShort: { cocoon: 1, others: [0, 2] },
  },
  {
    name: 'single-cocoon',
    script: opened(singleCocoonScript),
    file: singleCocoonAnimation,
    layout: { cocoons: 1, branches: [[0]] },
    // These two are about several Cocoons.
    leftOut: ['drain', 'wave'] as NodeType[],
    seconds: 60,
    cutShort: { cocoon: 0, others: [] },
  },
]

describe.each(examples)('the $name example', ({ script, file, layout, leftOut, seconds, cutShort }) => {
  const animation = file as unknown as Animation
  const { animation: exported, problems, loopLength, boardBudget } = analyse(script, unoR3)

  it('is exactly what the editor exports from the Script beside it', () => {
    expect(exported).toEqual(animation)
  })

  it('has the layout it is meant to show', () => {
    expect(animation.mobile).toEqual(layout)
  })

  it('fits on the board and lasts about as long as it should', () => {
    expect(boardBudget!.flash.estimatedBytes).toBeLessThanOrEqual(boardBudget!.flash.limitBytes)
    expect(boardBudget!.paths.most).toBeLessThanOrEqual(boardBudget!.paths.limit)
    expect(Math.abs(loopLength!.typical - seconds)).toBeLessThan(seconds * 0.1)
  })

  it('has the warnings it is meant to have, and no other problem', () => {
    const about = problems.map(({ kind, nodeId }) => {
      const { fields } = script.nodes.find(({ id }) => id === nodeId)!
      return 'amount' in fields ? [kind, fields.direction, fields.amount] : [kind]
    })
    expect(about).toEqual([['collision'], ['changeMightReachLimit', 'up', 100], ['changeMightReachLimit', 'down', 100]])
  })

  it('uses every Node the artist can place', () => {
    const used = new Set(script.nodes.map(({ type }) => type))
    const missing = (Object.keys(catalog) as NodeType[]).filter((type) => !used.has(type))
    expect(missing.sort()).toEqual(leftOut)
  })

  it('uses every type, easing, kind of Target and form of number of the format', () => {
    const { nodes } = animation
    expect(new Set(nodes.map(({ type }) => type))).toEqual(new Set(Object.keys(everyType)))
    const timed = nodes.flatMap((node) => ('easing' in node && node.duration !== 0 ? [node.easing] : []))
    expect(new Set(timed)).toEqual(new Set(Object.keys(everyEasing)))
    expect(new Set(nodes.flatMap((node) => ('target' in node ? Object.keys(node.target) : [])))).toEqual(
      new Set(['cocoon', 'branch', 'mobile']),
    )
    const numbers = ['value', 'amount', 'duration', 'count', 'seconds']
    const forms = numbers.flatMap((field) => ['typed', 'range', 'shared'].map((form) => `${field} ${form}`))
    expect(new Set(nodes.flatMap(formsIn))).toEqual(new Set(forms))
    expect(new Set(nodes.flatMap((node) => (node.type === 'draw' ? [node.step] : [])))).toEqual(new Set([1, 0.05]))
  })

  it('begins none, one and several Nodes from one place', () => {
    const lengths = new Set(animation.nodes.flatMap(listsIn).map((list) => Math.min(list.length, 2)))
    expect(lengths).toEqual(new Set([0, 1, 2]))
  })

  const plays = Array.from({ length: 50 }, (_, seed) => play(animation, seededRandom(seed)))

  it('plays to its end, however the random numbers fall', () => {
    for (const { ended, staleReads, passesLeftWaiting, milliseconds } of plays) {
      expect(ended).toBe(true)
      expect(staleReads.size).toBe(0)
      expect(passesLeftWaiting).toEqual([])
      expect(milliseconds).toBeGreaterThanOrEqual(loopLength!.shortest * 1000 - 1)
      expect(milliseconds).toBeLessThanOrEqual(loopLength!.longest * 1000 + 1)
    }
  })

  it('shows that the latest command wins: a light on its way up is taken down, and stays dark', () => {
    // The only Set that takes 6 seconds.
    const rise = only(animation, (node) => node.type === 'setBrightness' && node.duration === 6)
    for (const { moves } of plays) {
      const [up, down, after] = brightnessFrom(moves, rise, cutShort.cocoon)
      expect(up).toMatchObject({ from: 0, to: 255 })
      expect(down!.from).toBeGreaterThan(0)
      expect(down!.from).toBeLessThan(255)
      expect(down!.to).toBe(0)
      // Had the rise gone on, the level would be up again by now.
      expect(after!.from).toBe(0)
      for (const other of cutShort.others) {
        const [, next] = brightnessFrom(moves, rise, other)
        expect(next!.from).toBe(255)
      }
    }
  })

  it('shows that a Change stops at 0 and 255, and that the next one counts from there', () => {
    const firstChange = only(animation, (node) => node.type === 'changeBrightness' && node.direction === 'up' && node.amount === 100)
    for (const { moves } of plays) {
      const [up, down, past, back, after] = brightnessFrom(moves, firstChange, 0)
      expect(up).toMatchObject({ from: 200, unheld: 300, to: 255 })
      expect(down).toMatchObject({ from: 255, unheld: 55, to: 55 })
      expect(past).toMatchObject({ from: 55, unheld: -45, to: 0 })
      expect(back).toMatchObject({ from: 0, unheld: 80, to: 80 })
      expect(after!.from).toBe(80)
    }
  })
})

// The compiler asks for a new type or easing here, and the test then asks for it in the examples.
const everyType: Record<AnimationNode['type'], true> = {
  start: true,
  wait: true,
  randomChoice: true,
  repeat: true,
  waitForAll: true,
  draw: true,
  setMotor: true,
  setBrightness: true,
  changeMotor: true,
  changeBrightness: true,
}
const everyEasing: Record<AnimationEasing, true> = { linear: true, easeIn: true, easeOut: true, easeInOut: true }

function opened(text: string): Script {
  const parsed = parseScriptFile(text)
  if (!parsed.ok) throw new Error(parsed.message)
  return parsed.script
}

/** Which forms the numbers of a Node take, as `duration range`. */
function formsIn(node: AnimationNode): string[] {
  const { value, amount, duration, count, seconds } = node as unknown as Partial<Record<string, AnimationNumber>>
  return Object.entries({ value, amount, duration, count, seconds }).flatMap(([field, number]) => {
    if (number === undefined) return []
    if (typeof number === 'number') return [`${field} typed`]
    return [`${field} ${'shared' in number ? 'shared' : 'range'}`]
  })
}

/** Every list of Nodes to begin that a Node holds. */
function listsIn(node: AnimationNode): number[][] {
  if (node.type === 'randomChoice') return node.options.map(({ next }) => next)
  return node.type === 'repeat' ? [node.body, node.done] : [node.next]
}

/** The index of the one Node like this. */
function only(animation: Animation, like: (node: AnimationNode) => boolean): number {
  const found = animation.nodes.flatMap((node, index) => (like(node) ? [index] : []))
  expect(found).toHaveLength(1)
  return found[0]!
}

/** What moved the Brightness of a Cocoon, in order, from when this Node did. */
function brightnessFrom(moves: Move[], node: number, cocoon: number): Move[] {
  const onIt = moves.filter((move) => move.property === 'brightness' && move.cocoon === cocoon)
  return onIt.slice(onIt.findIndex((move) => move.node === node))
}
