import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import { BODY, catalog, DONE } from '../script/catalog'
import { expandEffect } from '../script/expand'
import type { EffectType, NodeFields, Script, ScriptNode, Target, Wire } from '../script/types'
import { analyse } from './analyse'
import { dataWire, node, script, wire } from './testing'

/**
 * An Effect plays the same collapsed and expanded (ADR 6). A new Effect joins
 * with an entry in `cases`; the compiler insists on it.
 */

interface Case<T extends EffectType> {
  /** The fields that differ from those of a freshly added Effect. */
  fields?: Partial<NodeFields[T]>
  /** The fields with a Random Number of their own wired in. */
  random?: { [Field in keyof NodeFields[T]]?: NodeFields['randomNumber'] }
}

const cocoon = (cocoonId: string): Target => ({ kind: 'cocoon', cocoonId })
const branch = (branchId: string): Target => ({ kind: 'branch', branchId })

/** For each Effect, sets of fields and wires that together use all it can stand for. Each must be free of errors. */
const cases: { [T in EffectType]: Record<string, Case<T>> } = {
  drain: {
    'from a Branch to Cocoons': { fields: { from: [branch('b1')], to: [cocoon('c4'), cocoon('c5')] } },
    'both properties, with covered places': {
      fields: { from: [cocoon('c5'), branch('b2')], to: [cocoon('c1'), cocoon('c3'), cocoon('c1')], motorSpeed: true, speedAmount: 20 },
    },
    'Motor Speed only, with shared Random Numbers': {
      fields: { from: [cocoon('c2')], to: [branch('b2')], brightness: false, motorSpeed: true, seconds: 0.5 },
      random: { seconds: { min: 0.5, max: 2 }, speedAmount: { min: 10, max: 60 } },
    },
    'Random Numbers that vary per use': {
      fields: { from: [branch('b2')], to: [branch('b1')], motorSpeed: true },
      random: {
        seconds: { min: 0, max: 2, varyPerUse: true },
        brightnessAmount: { min: 10, max: 60, varyPerUse: true },
        speedAmount: { min: 0, max: 255 },
      },
    },
  },
  flicker: {
    'as added': {},
    'several places, over a short time': {
      fields: { places: [cocoon('c5'), branch('b1'), cocoon('c2')], lowest: 40, highest: 41, seconds: 0.3, beat: 0.1 },
    },
    'a shared beat': {
      fields: { places: [branch('b2')] },
      random: { beat: { min: 0.05, max: 0.3 } },
    },
    'a beat that varies per use': {
      fields: { places: [cocoon('c1')] },
      random: { beat: { min: 0.05, max: 0.3, varyPerUse: true } },
    },
  },
  pulse: {
    'as added': {},
    'several places on Motor Speed, upside down': {
      fields: { places: [cocoon('c5'), branch('b1'), cocoon('c2')], property: 'motorSpeed', low: 200, high: 20, seconds: 0.5 },
    },
    'shared Random Numbers': {
      fields: { places: [cocoon('c1'), cocoon('c4')] },
      random: { high: { min: 100, max: 200 }, low: { min: 0, max: 50 }, pulses: { min: 1, max: 4 } },
    },
    'Random Numbers that vary per use': {
      fields: { places: [branch('b2'), cocoon('c1')] },
      random: { high: { min: 100, max: 200, varyPerUse: true }, pulses: { min: 1, max: 4, varyPerUse: true } },
    },
  },
  wave: {
    'as added': { fields: { places: ['c1', 'c2', 'c3', 'c4', 'c5'].map(cocoon) } },
    'a single place on Motor Speed, upside down': { fields: { places: [branch('b1')], property: 'motorSpeed', low: 200, high: 20 } },
    'there and back, over Branches too, with shared Random Numbers': {
      fields: { places: [cocoon('c1'), branch('b2'), cocoon('c1')] },
      random: { seconds: { min: 0.5, max: 2 }, high: { min: 100, max: 200 }, low: { min: 0, max: 50 } },
    },
    'Random Numbers that vary per use': {
      fields: { places: [cocoon('c2'), branch('b2')] },
      random: { seconds: { min: 0, max: 2, varyPerUse: true }, high: { min: 100, max: 200, varyPerUse: true } },
    },
  },
}

const start = node('n1', 'start', {})
const wait = (id: string, duration = 1) => node(id, 'wait', { duration })

/** The places in a Script that every case is tried in: the Nodes and wires around the Effects with these ids, and one Wait, `n2`. */
const surroundings: Record<string, { effects: string[]; nodes: ScriptNode[]; wires: Wire[] }> = {
  'on a Path of its own': {
    effects: ['n5'],
    nodes: [start],
    wires: [wire('n1', 'n5'), wire('n5', 'n2')],
  },
  'between other Paths, wired in no particular order': {
    effects: ['n5'],
    nodes: [wait('n9'), start, wait('n4', 2), wait('n6', 3)],
    wires: [wire('n5', 'n6'), wire('n1', 'n4'), wire('n1', 'n5'), wire('n5', 'n2'), wire('n1', 'n9')],
  },
  'with two options of a Random Choice leading to it': {
    effects: ['n5'],
    nodes: [start, node('n3', 'randomChoice', { options: [{ id: 'o1', weight: 1 }, { id: 'o2', weight: 2 }] }), wait('n4')],
    wires: [wire('n1', 'n3'), wire('n3', 'n4', 'o1'), wire('n4', 'n5'), wire('n3', 'n5', 'o2'), wire('n5', 'n2')],
  },
  'followed by a copy, in the Body of a Repeat': {
    effects: ['n5', 'n4'],
    nodes: [start, node('n3', 'repeat', { count: 2 })],
    wires: [wire('n5', 'n4'), wire('n3', 'n5', BODY), wire('n1', 'n3'), wire('n3', 'n2', DONE)],
  },
}

/** A case in its surroundings. The Wait takes its seconds from the first Random Number too, so that it shares it with the Effects. */
function scriptOf(type: EffectType, { fields, random = {} }: Case<EffectType>, around: (typeof surroundings)[string]): Script {
  const numbers = Object.entries(random).map(([field, range], i) => ({ field, id: `n${20 + i}`, range }))
  const effects = around.effects.map((id) => node(id, type, { ...catalog[type].defaults, ...fields }))
  return script({
    nodes: [...effects, ...around.nodes, wait('n2'), ...numbers.map(({ id, range }) => node(id, 'randomNumber', range))],
    wires: [
      ...numbers.flatMap(({ field, id }) => around.effects.map((effect) => dataWire(id, effect, field))),
      ...around.wires,
      ...numbers.slice(0, 1).map(({ id }) => dataWire(id, 'n2', 'duration')),
    ],
  })
}

/** What must stay the same: what the Mobile plays, and what the panels say of it. */
function playedBy(s: Script) {
  const { animation, loopLength, boardBudget } = analyse(s, unoR3)
  return { animation, loopLength, boardBudget }
}

describe.each(Object.keys(cases) as EffectType[])('a %s plays the same collapsed and expanded', (type) => {
  describe.each(Object.entries<Case<EffectType>>(cases[type]))('%s', (_, tried) => {
    it.each(Object.entries(surroundings))('%s', (_, around) => {
      const collapsed = scriptOf(type, tried, around)
      const played = playedBy(collapsed)
      expect(played.animation, 'the Script has no errors').not.toBeNull()

      for (const id of around.effects) {
        const expanded = expandEffect(collapsed, id)
        expect(expanded.nodes.some((n) => n.id === id)).toBe(false)
        expect(playedBy(expanded)).toEqual(played)
      }
      const all = around.effects.reduce(expandEffect, collapsed)
      expect(all.nodes.some((n) => n.type === type)).toBe(false)
      expect(playedBy(all)).toEqual(played)
    })
  })
})
