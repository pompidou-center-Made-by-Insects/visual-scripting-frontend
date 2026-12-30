import { describe, expect, it } from 'vitest'
import { builtMobile, node, script } from '../analyser/testing'
import {
  addBranch,
  addCocoon,
  defaultMobileSetup,
  nodesTargeting,
  placeCocoon,
  removeBranch,
  removeLastCocoon,
  renameBranch,
  renameCocoon,
  targetExists,
  targetOptions,
} from './mobile'
import type { MobileSetup, ScriptNode, Target } from './types'

const setOn = (id: string, target: Target | null): ScriptNode =>
  node(id, 'setBrightness', { target, value: 100, duration: 0, easing: 'linear' })

const onCocoon = (cocoonId: string): Target => ({ kind: 'cocoon', cocoonId })
const onBranch = (branchId: string): Target => ({ kind: 'branch', branchId })

/** What each Branch holds, by Branch id. */
const holds = (mobile: MobileSetup) => Object.fromEntries(mobile.branches.map((branch) => [branch.id, branch.cocoonIds]))

/** The Mobile as built: Branch b1 holds c1 to c3, Branch b2 holds c4 and c5. */
const built = script({ nodes: [] })
/** A new Script's Mobile Setup, whose ids are the ones new Cocoons and Branches follow. */
const fresh = script({ nodes: [], mobile: defaultMobileSetup() })

describe('adding and removing Cocoons', () => {
  it('adds a Cocoon after the last one, named by its place and on no Branch', () => {
    const { mobile } = addCocoon(fresh)

    expect(mobile.cocoons.slice(5)).toEqual([{ id: 'cocoon-6', name: 'Cocoon 6' }])
    expect(mobile.branches).toEqual(fresh.mobile.branches)
  })

  it('removes the last Cocoon and takes it off its Branch', () => {
    const { mobile } = removeLastCocoon(built)

    expect(mobile.cocoons.map((cocoon) => cocoon.id)).toEqual(['c1', 'c2', 'c3', 'c4'])
    expect(holds(mobile)).toEqual({ b1: ['c1', 'c2', 'c3'], b2: ['c4'] })
  })

  it('changes nothing when there is no Cocoon to remove', () => {
    const s = script({ nodes: [], mobile: { cocoons: [], branches: [] } })

    expect(removeLastCocoon(s)).toBe(s)
  })

  it('leaves the Nodes that target the removed Cocoon as they are', () => {
    const s = script({ nodes: [setOn('light', onCocoon('c5'))] })
    const removed = removeLastCocoon(s)

    expect(removed.nodes).toEqual(s.nodes)
    expect(targetExists(removed.mobile, onCocoon('c5'))).toBe(false)
  })
})

describe('adding and removing Branches', () => {
  it('adds a Branch after the last one, named by its place and holding nothing', () => {
    expect(addBranch(fresh).mobile.branches.slice(2)).toEqual([{ id: 'branch-3', name: 'Branch 3', cocoonIds: [] }])
  })

  it('removes a Branch and leaves its Cocoons in the Mobile', () => {
    const { mobile } = removeBranch(built, 'b1')

    expect(holds(mobile)).toEqual({ b2: ['c4', 'c5'] })
    expect(mobile.cocoons).toEqual(builtMobile.cocoons)
  })

  it('changes nothing when the Branch is not there', () => {
    expect(removeBranch(built, 'b9')).toBe(built)
  })
})

describe('ids of new Cocoons and Branches', () => {
  it('gives a new Cocoon no id a Node still targets', () => {
    const s = { ...fresh, nodes: [setOn('light', onCocoon('cocoon-5')), setOn('gone', onCocoon('cocoon-6'))] }

    expect(addCocoon(removeLastCocoon(s)).mobile.cocoons.at(-1)).toEqual({ id: 'cocoon-7', name: 'Cocoon 5' })
  })

  it('gives a new Branch no id a Node still targets', () => {
    const s = { ...fresh, nodes: [setOn('light', onBranch('branch-2'))] }

    expect(addBranch(removeBranch(s, 'branch-2')).mobile.branches.at(-1)).toEqual({
      id: 'branch-3',
      name: 'Branch 2',
      cocoonIds: [],
    })
  })

  it('gives a new Branch no id another Branch has, after one from the middle was removed', () => {
    const { mobile } = addBranch(removeBranch(fresh, 'branch-1'))

    expect(mobile.branches.map((branch) => branch.id)).toEqual(['branch-2', 'branch-3'])
  })
})

describe('renaming', () => {
  it('renames one Cocoon', () => {
    const { mobile } = renameCocoon(built, 'c2', 'Lantern')

    expect(mobile.cocoons.map((cocoon) => cocoon.name)).toEqual(['Cocoon 1', 'Lantern', 'Cocoon 3', 'Cocoon 4', 'Cocoon 5'])
    expect(mobile.branches).toEqual(builtMobile.branches)
  })

  it('renames one Branch', () => {
    const { mobile } = renameBranch(built, 'b2', 'Window side')

    expect(mobile.branches).toEqual([
      { id: 'b1', name: 'Branch 1', cocoonIds: ['c1', 'c2', 'c3'] },
      { id: 'b2', name: 'Window side', cocoonIds: ['c4', 'c5'] },
    ])
  })

  it('changes nothing for the name it has, or for one that is not there', () => {
    expect(renameCocoon(built, 'c2', 'Cocoon 2')).toBe(built)
    expect(renameCocoon(built, 'c9', 'Lantern')).toBe(built)
    expect(renameBranch(built, 'b2', 'Branch 2')).toBe(built)
    expect(renameBranch(built, 'b9', 'Window side')).toBe(built)
  })
})

describe('placing a Cocoon on a Branch', () => {
  it("moves it from its old Branch, into the Mobile's order", () => {
    expect(holds(placeCocoon(built, 'c2', 'b2').mobile)).toEqual({ b1: ['c1', 'c3'], b2: ['c2', 'c4', 'c5'] })
  })

  it('takes it off its Branch when placed on none', () => {
    expect(holds(placeCocoon(built, 'c2', null).mobile)).toEqual({ b1: ['c1', 'c3'], b2: ['c4', 'c5'] })
  })

  it('changes nothing when it is already there, or when the Cocoon or Branch does not exist', () => {
    expect(placeCocoon(built, 'c2', 'b1')).toBe(built)
    expect(placeCocoon(built, 'c9', 'b1')).toBe(built)
    expect(placeCocoon(built, 'c2', 'b9')).toBe(built)
  })
})

describe('the Nodes targeting something about to be removed', () => {
  const s = script({
    nodes: [
      node('start', 'start', {}),
      setOn('one', onCocoon('c5')),
      node('two', 'setMotorSpeed', { target: onCocoon('c5'), value: 9, duration: 0, easing: 'linear' }),
      setOn('another', onCocoon('c4')),
      setOn('branch', onBranch('b2')),
      setOn('whole', { kind: 'mobile' }),
      setOn('empty', null),
      node('effect', 'pulse', {
        places: [onCocoon('c2'), onCocoon('c5'), onBranch('b2')],
        property: 'brightness',
        low: 0,
        high: 255,
        seconds: 1,
        pulses: 1,
      }),
    ],
  })

  it('are those whose Target, or one of whose places, is exactly that Cocoon or Branch', () => {
    expect(nodesTargeting(s, onCocoon('c5')).map((n) => n.id)).toEqual(['one', 'two', 'effect'])
    expect(nodesTargeting(s, onCocoon('c2')).map((n) => n.id)).toEqual(['effect'])
    expect(nodesTargeting(s, onBranch('b2')).map((n) => n.id)).toEqual(['branch', 'effect'])
    expect(nodesTargeting(s, onBranch('b1'))).toEqual([])
  })
})

describe('the Targets a Node can pick', () => {
  it('are the whole Mobile, each Branch and each Cocoon, a blank name read as its place', () => {
    const mobile: MobileSetup = {
      cocoons: [
        { id: 'c1', name: 'Lantern' },
        { id: 'c2', name: '  ' },
      ],
      branches: [{ id: 'b1', name: '', cocoonIds: ['c1'] }],
    }

    expect(targetOptions(mobile)).toEqual([
      { target: { kind: 'mobile' }, label: 'Whole Mobile' },
      { target: onBranch('b1'), label: 'Branch 1' },
      { target: onCocoon('c1'), label: 'Lantern' },
      { target: onCocoon('c2'), label: 'Cocoon 2' },
    ])
  })
})
