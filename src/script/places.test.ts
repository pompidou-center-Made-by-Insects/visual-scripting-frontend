import { describe, expect, it } from 'vitest'
import { builtMobile, node, script } from '../analyser/testing'
import { setField } from './operations'
import { movePlace, newPlace, removePlace, withoutCovered } from './places'
import type { MobileSetup, Target } from './types'

const cocoon = (cocoonId: string): Target => ({ kind: 'cocoon', cocoonId })
const branch = (branchId: string): Target => ({ kind: 'branch', branchId })
const mobile: Target = { kind: 'mobile' }

describe('editing a list of places', () => {
  it('adds the first Cocoon not listed yet, then the first Branch, then the whole Mobile', () => {
    const cocoons = ['c1', 'c2', 'c3', 'c4', 'c5'].map(cocoon)

    expect(newPlace(builtMobile, [])).toEqual(cocoon('c1'))
    expect(newPlace(builtMobile, [cocoon('c1'), mobile, cocoon('c3')])).toEqual(cocoon('c2'))
    expect(newPlace(builtMobile, cocoons)).toEqual(branch('b1'))
    expect(newPlace(builtMobile, [...cocoons, branch('b1'), branch('b2')])).toEqual(mobile)
    expect(newPlace({ cocoons: [], branches: [] }, [])).toEqual(mobile)
  })

  it('moves a place up or down, and leaves the list as it is past either end', () => {
    const list = [cocoon('c1'), branch('b2'), mobile]

    expect(movePlace(list, 1, -1)).toEqual([branch('b2'), cocoon('c1'), mobile])
    expect(movePlace(list, 1, 1)).toEqual([cocoon('c1'), mobile, branch('b2')])
    expect(movePlace(list, 0, -1)).toEqual(list)
    expect(movePlace(list, 2, 1)).toEqual(list)
  })

  it('removes one place and keeps another like it', () => {
    expect(removePlace([cocoon('c1'), mobile, cocoon('c1')], 0)).toEqual([mobile, cocoon('c1')])
  })

  it('is one edit of the Node, which may leave the list empty', () => {
    const s = script({ nodes: [node('glow', 'pulse', { places: [mobile], property: 'brightness', low: 0, high: 9, seconds: 1, pulses: 1 })] })

    expect(setField(s, 'glow', 'places', []).nodes[0]?.fields).toHaveProperty('places', [])
  })
})

describe('leaving out places wholly covered by another', () => {
  it('drops a Cocoon listed with its Branch, and anything listed with the whole Mobile', () => {
    expect(withoutCovered(builtMobile, [cocoon('c2'), branch('b1'), cocoon('c4')])).toEqual([branch('b1'), cocoon('c4')])
    expect(withoutCovered(builtMobile, [branch('b1'), cocoon('c5'), mobile])).toEqual([mobile])
  })

  it('keeps the first of several that cover the same Cocoons', () => {
    const oneBranch: MobileSetup = {
      cocoons: builtMobile.cocoons.slice(0, 2),
      branches: [{ id: 'b1', name: 'Branch 1', cocoonIds: ['c1', 'c2'] }],
    }

    expect(withoutCovered(builtMobile, [cocoon('c1'), cocoon('c3'), cocoon('c1')])).toEqual([cocoon('c1'), cocoon('c3')])
    expect(withoutCovered(oneBranch, [branch('b1'), mobile])).toEqual([branch('b1')])
  })
})
