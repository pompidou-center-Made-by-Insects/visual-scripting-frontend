import { describe, expect, it } from 'vitest'
import { unoR3 } from '../boards/profiles'
import { analyse } from '../analyser/analyse'
import { builtMobile, dataWire, node, script, wire } from '../analyser/testing'
import { parseScriptFile, serializeScriptFile } from './file'
import { foldSection } from './sectionLayout'
import type { Script } from './types'

/** The text of a file holding `held` as its Script, in the current format unless `wrapper` says otherwise. */
const fileOf = (held: unknown, wrapper: Record<string, unknown> = {}) =>
  JSON.stringify({ format: 'mobile-script', version: 3, script: held, ...wrapper })

/** A Script using every Node type, with canvas positions, data wires and "Vary per use". */
const everything: Script = {
  mobile: {
    cocoons: [
      { id: 'c1', name: 'Lantern' },
      { id: 'c2', name: '' },
    ],
    branches: [
      { id: 'b1', name: 'Window side', cocoonIds: ['c2', 'c1'] },
      { id: 'b2', name: 'Empty', cocoonIds: [] },
    ],
  },
  nodes: [
    { id: 'n1', type: 'start', position: { x: 80, y: 160 }, fields: {} },
    {
      id: 'n2',
      type: 'setBrightness',
      position: { x: -120.5, y: 33.25 },
      fields: { target: { kind: 'cocoon', cocoonId: 'c1' }, value: 40, duration: 2.5, easing: 'easeInOut' },
    },
    {
      id: 'n3',
      type: 'setMotorSpeed',
      position: { x: 1, y: 2 },
      fields: { target: null, value: null, duration: null, easing: 'easeIn' },
    },
    { id: 'n4', type: 'wait', position: { x: 3, y: 4 }, fields: { duration: 0.333 } },
    {
      id: 'n5',
      type: 'randomChoice',
      position: { x: 5, y: 6 },
      fields: {
        options: [
          { id: 'o1', weight: 3 },
          { id: 'o4', weight: null },
        ],
      },
    },
    { id: 'n6', type: 'repeat', position: { x: 7, y: 8 }, fields: { runsFor: 'seconds', count: 4, seconds: 2.5 } },
    { id: 'n7', type: 'waitForAll', position: { x: 9, y: 10 }, fields: {} },
    { id: 'n8', type: 'randomNumber', position: { x: 11, y: 12 }, fields: { min: 0.5, max: 2.5, varyPerUse: true } },
    {
      id: 'n9',
      type: 'changeMotorSpeed',
      position: { x: 13, y: 14 },
      fields: { target: { kind: 'branch', branchId: 'b1' }, direction: 'down', amount: 30, duration: 4, easing: 'easeOut' },
    },
    {
      id: 'n10',
      type: 'changeBrightness',
      position: { x: 15, y: 16 },
      fields: { target: null, direction: 'up', amount: null, duration: null, easing: 'linear' },
    },
    {
      id: 'n11',
      type: 'pulse',
      position: { x: 17, y: 18 },
      fields: {
        places: [{ kind: 'branch', branchId: 'b1' }, { kind: 'cocoon', cocoonId: 'gone' }, { kind: 'mobile' }],
        property: 'motorSpeed',
        low: 200,
        high: null,
        seconds: 1.5,
        pulses: 2,
      },
    },
  ],
  wires: [
    wire('n1', 'n2'),
    wire('n2', 'n5'),
    wire('n5', 'n3', 'o1'),
    wire('n5', 'n4', 'o4'),
    wire('n3', 'n7'),
    wire('n4', 'n7'),
    wire('n7', 'n6'),
    dataWire('n8', 'n2', 'value'),
    dataWire('n8', 'n2', 'duration'),
  ],
}

describe('a saved Script', () => {
  it('opens back identical', () => {
    expect(parseScriptFile(serializeScriptFile(everything))).toEqual({ ok: true, script: everything })
  })
})

describe('fields a Script file lacks', () => {
  it.each(['setBrightness', 'setMotorSpeed'])('gives a %s without a duration and easing 0 and linear', (type) => {
    const fields = { target: { kind: 'mobile' }, value: 12 }
    const opened = parseScriptFile(fileOf({ mobile: builtMobile, nodes: [{ id: 'n1', type, position: { x: 1, y: 2 }, fields }], wires: [] }))

    expect(opened).toEqual({
      ok: true,
      script: {
        mobile: builtMobile,
        nodes: [{ id: 'n1', type, position: { x: 1, y: 2 }, fields: { ...fields, duration: 0, easing: 'linear' } }],
        wires: [],
      },
    })
  })

  it.each([
    ['setBrightness', { target: { kind: 'mobile' }, value: 255, duration: 0, easing: 'linear' }],
    ['wait', { duration: 1 }],
    ['repeat', { runsFor: 'times', count: 2 }],
    ['randomNumber', { min: 0, max: 255, varyPerUse: false }],
    [
      'randomChoice',
      {
        options: [
          { id: 'o1', weight: 1 },
          { id: 'o2', weight: 1 },
        ],
      },
    ],
  ])('take their defaults on a %s', (type, defaults) => {
    const opened = parseScriptFile(
      fileOf({ mobile: builtMobile, nodes: [{ id: 'n1', type, position: { x: 0, y: 0 }, fields: {} }], wires: [] }),
    )

    expect(opened).toMatchObject({ ok: true, script: { nodes: [{ fields: defaults }] } })
  })

  it('give a Repeat saved before it could run for some seconds a number of times, and the same Animation', () => {
    const old = script({
      nodes: [
        node('n1', 'start', {}),
        node('n2', 'repeat', { count: 4 }),
        node('n3', 'wait', { duration: 1 }),
        node('n4', 'repeat', { count: null }),
        node('n5', 'randomNumber', { min: 2, max: 3, varyPerUse: true }),
      ],
      wires: [wire('n1', 'n2'), wire('n2', 'n3', 'body'), wire('n2', 'n4', 'done'), dataWire('n5', 'n4', 'count')],
    })
    const opened = parseScriptFile(fileOf(old))
    if (!opened.ok) throw new Error(opened.message)

    expect(opened.script.nodes[1]!.fields).toMatchObject({ runsFor: 'times', count: 4 })
    expect(opened.script.wires).toEqual(old.wires)
    expect(analyse(opened.script, unoR3).animation?.nodes).toEqual([
      { type: 'start', next: [1] },
      { type: 'repeat', count: 4, body: [2], done: [3] },
      { type: 'wait', duration: 1, next: [] },
      { type: 'repeat', count: { min: 2, max: 3 }, body: [], done: [] },
    ])
  })

  it('are not confused with fields the artist left empty', () => {
    const s = script({ nodes: [node('hold', 'wait', { duration: null })] })

    expect(parseScriptFile(fileOf(s))).toEqual({ ok: true, script: s })
  })
})

describe('a file that cannot be opened', () => {
  /**
   * Asserts the file is refused with a message saying why, and with nothing
   * else: no part of a Script comes back.
   */
  function expectRefused(text: string, message: string) {
    expect(parseScriptFile(text)).toEqual({ ok: false, message })
  }

  const start = node('n1', 'start', {})
  const hold = node('n2', 'wait', { duration: 1 })
  const plain = script({ nodes: [start, hold], wires: [wire('n1', 'n2')] })

  it('opens before it is damaged', () => {
    expect(parseScriptFile(fileOf(plain))).toEqual({ ok: true, script: plain })
  })

  it('is not JSON', () => {
    expectRefused('Start, then wait', 'This is not a Script file: it is not JSON.')
    expectRefused('', 'This is not a Script file: it is not JSON.')
  })

  it.each(['null', '[]', '"mobile-script"', '{}', '{"format":"something-else","version":2}'])('is some other JSON: %s', (text) => {
    expectRefused(text, 'This is not a Script file.')
  })

  it('is an exported Animation', () => {
    const { animation } = analyse(plain, unoR3)
    expect(animation).not.toBeNull()

    expectRefused(
      JSON.stringify(animation),
      'This is an exported Animation, not a Script. An Animation is for the Mobile and cannot be opened for editing; open the Script file it was exported from.',
    )
  })

  it('was saved by a newer version of the editor', () => {
    expectRefused(
      fileOf(plain, { version: 4 }),
      'This Script file was saved by a newer version of the editor (file format 4; this editor reads up to 3). Reload the editor and try again.',
    )
  })

  it.each([1, 2])('is in format version %i, which is not migrated', (version) => {
    expectRefused(fileOf(plain, { version }), `This Script file is in an old format (${version}) this editor can no longer read.`)
  })

  it.each([undefined, null, '2', 1.5, 0, -1])('has no valid format version: %s', (version) => {
    expectRefused(fileOf(plain, { version }), 'This Script file has no valid format version.')
  })

  /** Each damage to the Script inside a file that is otherwise sound, and what the artist is told. */
  const damaged: [string, unknown, string][] = [
    ['no Script', undefined, 'it holds no Script'],
    ['no Mobile Setup', { ...plain, mobile: undefined }, 'its Mobile Setup is missing'],
    ['no Nodes', { ...plain, nodes: undefined }, 'its Nodes are missing'],
    ['no wires', { ...plain, wires: undefined }, 'its wires are missing'],
    [
      'an unknown Node type',
      { ...plain, nodes: [start, { ...hold, type: 'teleport' }] },
      'Node 2 is of a type this editor does not know (teleport)',
    ],
    [
      'a Node type retired in version 2',
      { ...plain, nodes: [start, { ...hold, type: 'rampBrightness' }] },
      'Node 2 is of a type this editor does not know (rampBrightness)',
    ],
    [
      'a Node type that only names something every object has',
      { ...plain, nodes: [start, { ...hold, type: 'toString' }] },
      'Node 2 is of a type this editor does not know (toString)',
    ],
    ['a Node without a position', { ...plain, nodes: [start, { ...hold, position: undefined }] }, 'Node 2 has no position on the canvas'],
    ['a Node with half a position', { ...plain, nodes: [start, { ...hold, position: { x: 1 } }] }, 'Node 2 has no position on the canvas'],
    ['a Node without fields', { ...plain, nodes: [start, { ...hold, fields: undefined }] }, 'Node 2 has no fields'],
    ['a Node without an id', { ...plain, nodes: [start, { ...hold, id: undefined }] }, 'Node 2 is not valid'],
    ['two Nodes with one id', { ...plain, nodes: [start, hold, hold] }, 'two Nodes share an id'],
    ['a wire to a missing Node', { ...plain, wires: [wire('n1', 'n9')] }, 'wire 1 joins a Node that is not in the file'],
    ['a wire from a missing Node', { ...plain, wires: [wire('n1', 'n2'), wire('n9', 'n2')] }, 'wire 2 joins a Node that is not in the file'],
    ['a wire with no ends', { ...plain, wires: [{}] }, 'wire 1 is not valid'],
    [
      'a wire leaving by an output the Node does not have',
      { ...plain, wires: [wire('n1', 'n2', 'done')] },
      'wire 1 leaves its Node by an output the Node does not have',
    ],
    [
      'a wire leaving by an option the Random Choice does not have',
      {
        ...plain,
        nodes: [hold, node('n3', 'randomChoice', { options: [{ id: 'o1', weight: 1 }] })],
        wires: [wire('n3', 'n2', 'o2')],
      },
      'wire 1 leaves its Node by an output the Node does not have',
    ],
    [
      'a control-flow wire leaving a Value Node',
      { ...plain, nodes: [hold, node('n3', 'randomNumber', { min: 0.5, max: 2.5 })], wires: [wire('n3', 'n2')] },
      'wire 1 leaves its Node by an output the Node does not have',
    ],
    [
      'two Cocoons with one id',
      { ...plain, mobile: { cocoons: [{ id: 'c1', name: 'A' }, { id: 'c1', name: 'B' }], branches: [] } },
      'two Cocoons of its Mobile Setup share an id',
    ],
    [
      'two Branches with one id',
      { ...plain, mobile: { cocoons: [], branches: [{ id: 'b1', name: 'A', cocoonIds: [] }, { id: 'b1', name: 'B', cocoonIds: [] }] } },
      'two Branches of its Mobile Setup share an id',
    ],
    [
      'a Branch naming a missing Cocoon',
      { ...plain, mobile: { cocoons: [{ id: 'c1', name: 'A' }], branches: [{ id: 'b1', name: 'B', cocoonIds: ['c1', 'c2'] }] } },
      'Branch 1 of its Mobile Setup is not valid',
    ],
    [
      'a Cocoon without a name',
      { ...plain, mobile: { cocoons: [{ id: 'c1' }], branches: [] } },
      'Cocoon 1 of its Mobile Setup is not valid',
    ],
  ]

  it.each(damaged)('holds %s', (_damage, held, reason) => {
    expectRefused(fileOf(held), `This Script file is damaged: ${reason}.`)
  })

  it.each([
    ['not a list', 'o1'],
    ['emptied', null],
    ['without an id', [{ weight: 1 }]],
    ['without a weight', [{ id: 'o1' }]],
    ['with a weight that is not a number', [{ id: 'o1', weight: '1' }]],
    ['that share an id', [{ id: 'o1', weight: 1 }, { id: 'o1', weight: 2 }]],
  ])('holds Random Choice options %s', (_damage, options) => {
    const choice = { ...node('n1', 'randomChoice', { options: [] }), fields: { options } }

    expectRefused(
      fileOf({ ...plain, nodes: [choice], wires: [] }),
      'This Script file is damaged: Node 1 has options that are not valid.',
    )
  })

  it.each([
    ['not a list', { kind: 'mobile' }],
    ['emptied', null],
    ['with an entry that is empty', [null]],
    ['with an entry of no known kind', [{ kind: 'mobile' }, { kind: 'planet' }]],
    ['with a Cocoon that names none', [{ kind: 'cocoon' }]],
    ['with a Branch whose id is not text', [{ kind: 'branch', branchId: 1 }]],
  ])('holds places %s', (_damage, places) => {
    const pulse = { id: 'n1', type: 'pulse', position: { x: 0, y: 0 }, fields: { places } }

    expectRefused(
      fileOf({ ...plain, nodes: [pulse], wires: [] }),
      'This Script file is damaged: Node 1 has places that are not valid.',
    )
  })
})

describe('Sections in a Script file', () => {
  const sizeOf = () => ({ width: 100, height: 100 })
  const wait = (id: string, x: number) => ({ ...node(id, 'wait', { duration: 1 }), position: { x, y: 50 } })
  const organised: Script = {
    ...script({ nodes: [wait('n1', 50), wait('n2', 900)] }),
    sections: [{ id: 's1', name: 'Opening', color: 'pink', position: { x: 0, y: 0 }, size: { width: 600, height: 400 } }],
  }
  const reopened = (s: unknown) => parseScriptFile(serializeScriptFile(s as Script))

  it('are read back as they were, open or folded', () => {
    const folded = foldSection(organised, 's1', sizeOf)

    expect(reopened(organised)).toEqual({ ok: true, script: organised })
    expect(reopened(folded)).toEqual({ ok: true, script: folded })
  })

  it('are left out of a file that has none', () => {
    const { sections: _, ...without } = organised

    expect(reopened(without)).toEqual({ ok: true, script: without })
  })

  const [opening] = organised.sections!
  it.each([
    ['not a list', 7],
    ['without a name', [{ ...opening, name: undefined }]],
    ['of an unknown colour', [{ ...opening, color: 'plaid' }]],
    ['without a size', [{ ...opening, size: { width: 'wide', height: 1 } }]],
    ['sharing an id', [opening, opening]],
    ['with the id of a Node', [{ ...opening, id: 'n1' }]],
    ['hiding something that is not there', [{ ...opening, folded: { hides: ['n9'], slid: {} } }]],
    ['hiding itself', [{ ...opening, folded: { hides: ['s1'], slid: {} } }]],
    [
      'hiding each other',
      [
        { ...opening, folded: { hides: ['s2'], slid: {} } },
        { ...opening, id: 's2', folded: { hides: ['s1'], slid: {} } },
      ],
    ],
  ])('are refused when damaged: %s', (_, sections) => {
    expect(reopened({ ...organised, sections })).toMatchObject({ ok: false, message: expect.stringContaining('damaged') })
  })
})
