import { describe, expect, it } from 'vitest'
import { unoR3 } from '../../boards/profiles'
import { BODY, catalog, VALUE } from '../../script/catalog'
import type { NodeType, Script } from '../../script/types'
import { analyse } from '../analyse'
import { dataWire, node, script, wire } from '../testing'
import { asTestCode, randomScript } from './generator'
import { seededRandom } from './random'

const scripts = Array.from({ length: 500 }, (_, seed) => randomScript(seededRandom(seed)))
const share = (has: (script: Script) => boolean) => scripts.filter(has).length / scripts.length

const controlWires = (s: Script) => s.wires.filter((w) => w.from.output !== VALUE)
const idsOf = (s: Script, type: NodeType) => s.nodes.filter((n) => n.type === type).map((n) => n.id)
/** The Wait for Alls that several wires lead to. */
const waitForAlls = (s: Script) =>
  idsOf(s, 'waitForAll').filter((id) => controlWires(s).filter((w) => w.to.nodeId === id).length > 1)
/** Every Node that wires lead to from the given ones, themselves included. */
const onwardsFrom = (s: Script, ids: string[]) => {
  const reached = new Set(ids)
  for (const id of reached) for (const w of controlWires(s)) if (w.from.nodeId === id) reached.add(w.to.nodeId)
  return reached
}
const bodyOf = (s: Script, repeat: string) =>
  onwardsFrom(s, controlWires(s).filter((w) => w.from.nodeId === repeat && w.from.output === BODY).map((w) => w.to.nodeId))

describe('the random Scripts', () => {
  it('are the same again for the same seed', () => {
    expect(randomScript(seededRandom(7))).toEqual(randomScript(seededRandom(7)))
    expect(randomScript(seededRandom(7))).not.toEqual(randomScript(seededRandom(8)))
  })

  it('are small, with one Start', () => {
    for (const s of scripts) {
      expect(idsOf(s, 'start')).toHaveLength(1)
      expect(s.nodes.length).toBeLessThanOrEqual(35)
    }
  })

  it.each(Object.keys(catalog) as NodeType[])('hold %s often', (type) => {
    expect(share((s) => idsOf(s, type).length > 0)).toBeGreaterThan(0.2)
  })

  it('have the hard shapes often', () => {
    const forks = (s: Script) =>
      controlWires(s).some((a) => controlWires(s).some((b) => a !== b && a.from.nodeId === b.from.nodeId && a.from.output === b.from.output))
    expect(share(forks)).toBeGreaterThan(0.5)
    expect(share((s) => waitForAlls(s).length > 0)).toBeGreaterThan(0.4)
    // A Random Choice ahead of a Wait for All.
    expect(share((s) => waitForAlls(s).some((id) => onwardsFrom(s, idsOf(s, 'randomChoice')).has(id)))).toBeGreaterThan(0.15)

    // A Wait for All inside a Repeat Body, and one that a Body and Nodes outside it both lead to.
    const sharedWithBody = (across: boolean) => (s: Script) =>
      idsOf(s, 'repeat').some((repeat) => {
        const body = bodyOf(s, repeat)
        return waitForAlls(s).some(
          (id) =>
            body.has(id) &&
            controlWires(s).some((w) => w.to.nodeId === id && !body.has(w.from.nodeId) && w.from.nodeId !== repeat) === across,
        )
      })
    expect(share(sharedWithBody(false))).toBeGreaterThan(0.05)
    expect(share(sharedWithBody(true))).toBeGreaterThan(0.05)
  })

  it('have Sets both instant and with a duration', () => {
    const sets = scripts.flatMap((s) => s.nodes.flatMap((n) => (n.type === 'setBrightness' || n.type === 'setMotorSpeed' ? [n.fields] : [])))
    const instant = sets.filter((fields) => fields.duration === 0).length / sets.length
    expect(instant).toBeGreaterThan(0.2)
    expect(instant).toBeLessThan(0.8)
  })

  it('have Repeats both counted and for some seconds, many of the latter with a pass that takes time', () => {
    const repeats = scripts.flatMap((s) => s.nodes.flatMap((n) => (n.type === 'repeat' ? [n.fields] : [])))
    const forSeconds = repeats.filter((fields) => fields.runsFor === 'seconds').length / repeats.length
    expect(forSeconds).toBeGreaterThan(0.25)
    expect(forSeconds).toBeLessThan(0.75)
    // A Flicker is exported with such a Repeat of its own, which does not count.
    const played = scripts.filter((s) => {
      const exported = analyse(s, unoR3).animation?.nodes.filter((n) => n.type === 'repeat' && n.seconds !== undefined) ?? []
      return exported.length > idsOf(s, 'flicker').length
    })
    expect(played.length / scripts.length).toBeGreaterThan(0.1)
  })

  it('have Changes both up and down', () => {
    const directions = scripts.flatMap((s) => s.nodes.flatMap((n) => ('direction' in n.fields ? [n.fields.direction] : [])))
    expect(new Set(directions)).toEqual(new Set(['up', 'down']))
  })

  it('have Drains of Brightness, of Motor Speed and of both', () => {
    const drains = scripts.flatMap((s) => s.nodes.flatMap((n) => (n.type === 'drain' ? [n.fields] : [])))
    const on = (brightness: boolean, motorSpeed: boolean) =>
      drains.filter((fields) => fields.brightness === brightness && fields.motorSpeed === motorSpeed).length / drains.length
    for (const some of [on(true, false), on(false, true), on(true, true)]) expect(some).toBeGreaterThan(0.2)
    expect(on(false, false)).toBe(0)
  })

  it('have Random Numbers wired into every field that takes one, a duration on steps of 0.05 seconds, often between half seconds', () => {
    const fed = scripts.flatMap((s) =>
      s.wires.flatMap((w) => {
        const source = s.nodes.find((n) => n.id === w.from.nodeId)
        return source?.type === 'randomNumber' ? [{ field: w.to.input, ...source.fields }] : []
      }),
    )
    expect(new Set(fed.map((f) => f.field))).toEqual(new Set(['duration', 'value', 'amount', 'count', 'seconds', 'low', 'high', 'pulses', 'brightnessAmount', 'speedAmount', 'beat']))
    expect(new Set(fed.map((f) => f.varyPerUse))).toEqual(new Set([true, false]))
    const ends = fed.filter((f) => f.field === 'duration' || f.field === 'seconds' || f.field === 'beat').flatMap(({ min, max }) => [min!, max!])
    // Written with two decimals, one on a step ends in 0 or 5.
    for (const end of ends) expect(String(end)).toMatch(/^\d+(\.\d|\.\d5)?$/)
    expect(ends.filter((end) => !Number.isInteger(end * 2)).length / ends.length).toBeGreaterThan(0.5)
  })
})

describe('a Script written out for an Analyser test', () => {
  it('is code that builds the same Script with the helpers of testing.ts', () => {
    for (const s of scripts.slice(0, 50)) {
      const build = new Function('script', 'node', 'wire', 'dataWire', `return ${asTestCode(s)}`)
      expect(build(script, node, wire, dataWire)).toEqual(s)
    }
  })
})
