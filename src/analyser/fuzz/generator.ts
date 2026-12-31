import { BODY, DONE, fieldsInUse, IN, isValueNode, NEXT, outputsOf, VALUE, wiredValueKind } from '../../script/catalog'
import { cocoonsOf, targetOptions } from '../../script/mobile'
import { connect, disconnect, isDataWire } from '../../script/operations'
import type { MobileSetup, NodeFields, NodeType, NumberRange, Script, Target } from '../../script/types'
import { builtMobile, node } from '../testing'
import type { Random } from './random'

/**
 * A random Script, small and as an artist could have wired it: every wire goes
 * through `connect`, so the Script never holds one the editor would refuse,
 * and every field holds a value it accepts. What may be wrong with it is how
 * its Paths split and meet, which is what the fuzz is about.
 *
 * Most Scripts are grown out of sections that make sense (a fork that a Wait
 * for All joins, a Repeat with a Body), so that many of them are accepted, and
 * a wire or two is then added, moved or dropped, so that many are nearly right.
 * The rest are wired at random, for the shapes nobody thought of.
 */
export function randomScript(random: Random): Script {
  const draft = new Draft(random)
  if (random.chance(0.7)) {
    draft.growSections()
    if (random.chance(0.5)) draft.tangle()
  } else {
    draft.wireAtRandom()
  }
  draft.feedRandomNumbers()
  return draft.script
}

/** A Mobile Setup with what the built one lacks: a Cocoon on no Branch, and a Branch with no Cocoons. */
const looseMobile: MobileSetup = {
  cocoons: [
    { id: 'c1', name: 'Cocoon 1' },
    { id: 'c2', name: 'Cocoon 2' },
    { id: 'c3', name: 'Cocoon 3' },
  ],
  branches: [
    { id: 'b1', name: 'Branch 1', cocoonIds: ['c1', 'c2'] },
    { id: 'b2', name: 'Branch 2', cocoonIds: [] },
  ],
}

/** Seconds as an artist might type them: often none, often the same, and some that do not add up exactly or need rounding. */
const typedSeconds = [0, 0, 0, 0, 0.5, 1, 1, 2, 3, 0.1, 0.2, 0.7, 1.2345, 0.0004]

/** Seconds that a pass of a Repeat for some seconds takes at least: sometimes in step with the time it runs for, sometimes not. */
const passSeconds = [0.1, 0.5, 0.7, 1, 1.5]

/** Where a Path can carry on from: an output of a Node. */
interface Exit {
  nodeId: string
  output: string
}

/** The fields a Random Number may feed, by what its range has to fit. */
const randomFields = [
  'duration',
  'value',
  'amount',
  'brightnessAmount',
  'speedAmount',
  'count',
  'seconds',
  'low',
  'high',
  'pulses',
  'beat',
] as const
type RandomField = (typeof randomFields)[number]

/** A part of a Script: the Nodes to begin it with, and where Paths come out of it. */
interface Section {
  entries: string[]
  exits: Exit[]
}

class Draft {
  script: Script
  /** How many more control-flow Nodes to add, give or take the few that finish a section. */
  private room: number
  private readonly start: string

  constructor(private readonly random: Random) {
    this.script = { mobile: random.chance(0.75) ? builtMobile : looseMobile, nodes: [], wires: [] }
    this.room = random.whole(2, 10)
    this.start = this.add('start', {})
  }

  // --- Sections that make sense ---

  growSections() {
    this.lead([{ nodeId: this.start, output: NEXT }], this.fork(this.random.whole(1, 2)))
    // Whatever room is left goes to more Paths from Start.
    while (this.room > 0) this.lead([{ nodeId: this.start, output: NEXT }], this.sequence())
  }

  /** One to three sections, one after another. */
  private sequence(): Section {
    const first = this.section()
    let exits = first.exits
    for (let more = this.random.whole(0, 2); more > 0 && this.room > 0; more--) {
      const following = this.section()
      this.lead(exits, following)
      exits = following.exits
    }
    return { entries: first.entries, exits }
  }

  private section(): Section {
    const kind = this.room < 3 ? 'step' : this.random.pick(['step', 'step', 'joined', 'joined', 'fork', 'choice', 'repeat'])
    switch (kind) {
      case 'joined':
        return this.joined()
      case 'fork':
        return this.fork(2)
      case 'choice':
        return this.choice()
      case 'repeat':
        return this.repeat()
      default:
        return this.step()
    }
  }

  /** A Node that holds its Path, or changes something. */
  private step(): Section {
    return this.lone(this.addStep())
  }

  private lone(nodeId: string): Section {
    return { entries: [nodeId], exits: [{ nodeId, output: NEXT }] }
  }

  /** Parallel Paths that go their own ways. */
  private fork(paths: number): Section {
    const sections = Array.from({ length: paths }, () => this.sequence())
    return { entries: sections.flatMap((s) => s.entries), exits: sections.flatMap((s) => s.exits) }
  }

  /** Parallel Paths, each brought by a wire of its own to a Wait for All. */
  private joined(): Section {
    const waitForAll = this.add('waitForAll', {})
    const paths = Array.from({ length: this.random.whole(1, 3) }, () => this.sequence())
    for (const path of paths) this.lead(this.asOne(path.exits), this.lone(waitForAll))
    return { entries: paths.flatMap((path) => path.entries), exits: [{ nodeId: waitForAll, output: NEXT }] }
  }

  /** Brings several exits to one Node, as is needed when only one of them is ever taken. */
  private asOne(exits: Exit[]): Exit[] {
    if (exits.length < 2 || this.random.chance(0.2)) return exits
    const step = this.step()
    this.lead(exits, step)
    return step.exits
  }

  private choice(): Section {
    const options = Array.from({ length: this.random.whole(2, 3) }, (_, i) => ({ id: `o${i + 1}`, weight: this.random.whole(1, 3) }))
    const choice = this.add('randomChoice', { options })
    const exits = options.flatMap((option): Exit[] => {
      const exit = { nodeId: choice, output: option.id }
      // An option may lead straight on, to nothing, or to a section of its own.
      if (this.room < 1 || this.random.chance(0.2)) return this.random.chance(0.7) ? [exit] : []
      const section = this.sequence()
      this.lead([exit], section)
      return section.exits
    })
    return { entries: [choice], exits: this.asOne(exits) }
  }

  private repeat(): Section {
    const { id: repeat, forSeconds } = this.addRepeat()
    const body = this.fork(this.random.whole(1, 2))
    // Most Repeats for some seconds have something in Body that takes time, or they would be refused.
    if (forSeconds && this.random.chance(0.8)) body.entries.push(this.add('wait', { duration: this.random.pick(passSeconds) }))
    this.lead([{ nodeId: repeat, output: BODY }], body)
    const done = { nodeId: repeat, output: DONE }
    // Now and then a second Repeat runs the same Body, beside the first.
    if (this.random.chance(0.15)) {
      const beside = this.addRepeat().id
      this.lead([{ nodeId: beside, output: BODY }], body)
      return { entries: [repeat, beside], exits: [done, { nodeId: beside, output: DONE }] }
    }
    // Once in a while a Path leads on out of the Body, which runs what follows once a pass.
    return { entries: [repeat], exits: this.random.chance(0.1) ? [done, ...body.exits] : [done] }
  }

  private lead(exits: Exit[], section: Section) {
    for (const exit of exits) for (const entry of section.entries) this.wire(exit, entry)
  }

  // --- Wires at random ---

  /** Adds, drops or moves a wire or two. */
  tangle() {
    for (let changes = this.random.whole(1, 2); changes > 0; changes--) {
      if (this.script.wires.length > 0 && this.random.chance(0.5)) {
        this.script = disconnect(this.script, this.random.pick(this.script.wires))
        if (this.random.chance(0.3)) continue
      }
      this.wireAnywhere()
    }
  }

  /** Nodes of any type, each wired from one or more of those before it. */
  wireAtRandom() {
    while (this.room > 0) {
      const earlier = this.exits()
      const nodeId = this.addAny()
      for (let wires = this.random.pick([1, 1, 2, 3]); wires > 0; wires--) this.wire(this.random.pick(earlier), nodeId)
    }
  }

  private wireAnywhere() {
    const waitForAlls = this.script.nodes.filter((n) => n.type === 'waitForAll')
    const to = waitForAlls.length > 0 && this.random.chance(0.5) ? this.random.pick(waitForAlls) : this.random.pick(this.script.nodes)
    this.wire(this.random.pick(this.exits()), to.id)
  }

  private exits(): Exit[] {
    return this.script.nodes.flatMap((n) => outputsOf(n).map((port) => ({ nodeId: n.id, output: port.name })))
  }

  // --- Random Numbers ---

  /** Wires Random Numbers into some of the fields, now and then the same one into several. */
  feedRandomNumbers() {
    const made: { id: string; feeds: RandomField }[] = []
    for (const node of this.script.nodes) {
      const { id } = node
      const names = fieldsInUse(node)
        .filter((field) => wiredValueKind(field) !== null)
        .map((field) => field.name)
      for (const name of randomFields.filter((field) => names.includes(field))) {
        if (!this.random.chance(0.15)) continue
        const shared = made.filter((number) => number.feeds === name)
        const from =
          shared.length > 0 && this.random.chance(0.3) ? this.random.pick(shared).id : this.add('randomNumber', { ...this.range(name), varyPerUse: this.random.chance(0.4) })
        made.push({ id: from, feeds: name })
        this.script = connect(this.script, { from: { nodeId: from, output: VALUE }, to: { nodeId: id, input: name } })
      }
    }
  }

  private range(feeds: RandomField): NumberRange {
    if (feeds === 'count' || feeds === 'pulses') return this.between(1, 3)
    // Never nothing, which a Flicker refuses, and always shorter than its Seconds.
    if (feeds === 'beat') return this.stepsOf(this.between(1, 8))
    if (feeds !== 'duration' && feeds !== 'seconds') return this.between(0, 255)
    // A random duration moves in steps of 0.05 seconds, so both its ends are on one. Short ones are
    // often no time at all, or the same as another, and long ones last as long as typed ones.
    return this.stepsOf(this.between(0, this.random.pick([6, 60])))
  }

  /** A range of seconds, from one of steps of 0.05. */
  private stepsOf({ min, max }: NumberRange): NumberRange {
    return { min: min / 20, max: max / 20 }
  }

  private between(least: number, most: number): NumberRange {
    const min = this.random.whole(least, most)
    return { min, max: this.random.whole(min, most) }
  }

  // --- Nodes and wires ---

  private add<T extends NodeType>(type: T, fields: NodeFields[T]): string {
    const id = `n${this.script.nodes.length + 1}`
    this.script = { ...this.script, nodes: [...this.script.nodes, node(id, type, fields)] }
    if (!isValueNode(type) && type !== 'start') this.room--
    return id
  }

  private addStep(): string {
    if (this.random.chance(0.35)) return this.add('wait', { duration: this.random.pick(typedSeconds) })
    if (this.random.chance(0.15)) return this.addDrain()
    if (this.random.chance(0.15)) return this.addPulse()
    if (this.random.chance(0.15)) return this.addFlicker()
    if (this.random.chance(0.15)) return this.addWave()
    const level = this.random.whole(0, 255)
    const move = {
      target: this.target(),
      duration: this.random.pick(typedSeconds),
      easing: this.random.pick(['linear', 'easeIn', 'easeOut', 'easeInOut'] as const),
    }
    if (this.random.chance(0.5)) return this.add(this.random.pick(['setBrightness', 'setMotorSpeed'] as const), { ...move, value: level })
    return this.add(this.random.pick(['changeBrightness', 'changeMotorSpeed'] as const), {
      ...move,
      direction: this.random.pick(['up', 'down'] as const),
      amount: level,
    })
  }

  /** An Effect with a Wait for All in it: the places of a side may repeat or cover one another, but no Cocoon is on both sides. */
  private addDrain(): string {
    const { mobile } = this.script
    const one = [this.random.pick(targetOptions(mobile).filter(({ target }) => target.kind !== 'mobile')).target]
    /** One to three places that share no Cocoon with the given ones. There always is one, as no Branch holds every Cocoon. */
    const apartFrom = (places: Target[]) => {
      const taken = new Set(places.flatMap((place) => [...cocoonsOf(mobile, place)]))
      const free = targetOptions(mobile).filter(({ target }) => ![...cocoonsOf(mobile, target)].some((cocoonId) => taken.has(cocoonId)))
      return Array.from({ length: this.random.whole(1, 3) }, () => this.random.pick(free).target)
    }
    const other = apartFrom(one)
    one.push(...apartFrom(other))
    const [from, to] = this.random.chance(0.5) ? [one, other] : [other, one]
    const on = this.random.pick(['brightness', 'motorSpeed', 'both'] as const)
    // Often a small amount, which a level has room for.
    const amount = () => this.random.whole(0, this.random.pick([60, 255]))
    return this.add('drain', {
      from,
      to,
      brightness: on !== 'motorSpeed',
      brightnessAmount: amount(),
      motorSpeed: on !== 'brightness',
      speedAmount: amount(),
      seconds: this.random.pick(typedSeconds),
    })
  }

  /** An Effect: its places may repeat or cover one another. */
  private addPulse(): string {
    return this.add('pulse', {
      places: Array.from({ length: this.random.whole(1, 3) }, () => this.target()),
      property: this.random.pick(['brightness', 'brightness', 'motorSpeed'] as const),
      low: this.random.whole(0, 255),
      high: this.random.whole(0, 255),
      seconds: this.random.pick(typedSeconds),
      pulses: this.random.whole(1, 3),
    })
  }

  /** Its beat, typed or random, is shorter than its Seconds, and sometimes the two are hard to subtract or need rounding. */
  private addFlicker(): string {
    const levels = this.between(0, 255)
    return this.add('flicker', {
      places: Array.from({ length: this.random.whole(1, 3) }, () => this.target()),
      lowest: levels.min,
      highest: levels.max,
      seconds: this.random.pick([0.5, 0.7, 1, 1.2345, 2]),
      beat: this.random.pick([0.1, 0.15, 0.2, 0.3, 0.1234, 0.45]),
    })
  }

  /** An Effect with Waits for All in it: it may come back to a place, but no two in a row share a Cocoon. */
  private addWave(): string {
    const { mobile } = this.script
    const places = [this.target()]
    for (let more = this.random.whole(0, 4); more > 0; more--) {
      const next = this.target()
      const last = cocoonsOf(mobile, places.at(-1)!)
      if (![...cocoonsOf(mobile, next)].some((cocoonId) => last.has(cocoonId))) places.push(next)
    }
    return this.add('wave', {
      places,
      property: this.random.pick(['brightness', 'brightness', 'motorSpeed'] as const),
      low: this.random.whole(0, 255),
      high: this.random.whole(0, 255),
      seconds: this.random.pick(typedSeconds),
    })
  }

  /** A Repeat, counted or for some seconds: seldom long, since its passes may be short. */
  private addRepeat(): { id: string; forSeconds: boolean } {
    const forSeconds = this.random.chance(0.5)
    const fields = { count: this.random.whole(1, 3), seconds: this.random.pick([0, 0.5, 1, 1.2345, 2, 3]) }
    return { id: this.add('repeat', { runsFor: forSeconds ? 'seconds' : 'times', ...fields }), forSeconds }
  }

  private addAny(): string {
    switch (this.random.pick(['step', 'step', 'choice', 'repeat', 'waitForAll', 'waitForAll'] as const)) {
      case 'choice':
        return this.add('randomChoice', { options: [{ id: 'o1', weight: 1 }, { id: 'o2', weight: this.random.whole(1, 3) }] })
      case 'repeat':
        return this.addRepeat().id
      case 'waitForAll':
        return this.add('waitForAll', {})
      default:
        return this.addStep()
    }
  }

  private target(): Target {
    const { cocoons, branches } = this.script.mobile
    const kind = this.random.pick(['cocoon', 'cocoon', 'branch', 'branch', 'mobile'] as const)
    if (kind === 'cocoon') return { kind, cocoonId: this.random.pick(cocoons).id }
    if (kind === 'branch') return { kind, branchId: this.random.pick(branches).id }
    return { kind }
  }

  /** Draws the wire, if the editor would: it refuses one that leads back round, or that is already there. */
  private wire(from: Exit, to: string) {
    this.script = connect(this.script, { from, to: { nodeId: to, input: IN } })
  }
}

/**
 * The Script as code to paste into an ordinary Analyser test, built with the
 * helpers of `src/analyser/testing.ts`: one line for each Node and wire.
 */
export function asTestCode(script: Script): string {
  const call = (name: string, ...args: unknown[]) => `${name}(${args.map((arg) => JSON.stringify(arg)).join(', ')})`
  const wires = script.wires.map((w) => {
    if (isDataWire(script, w)) return call('dataWire', w.from.nodeId, w.to.nodeId, w.to.input)
    return call('wire', w.from.nodeId, w.to.nodeId, ...(w.from.output === NEXT ? [] : [w.from.output]))
  })
  const mobile = script.mobile === builtMobile ? [] : [`  mobile: ${JSON.stringify(script.mobile)},`]
  return [
    'script({',
    ...mobile,
    '  nodes: [',
    ...script.nodes.map((n) => `    ${call('node', n.id, n.type, n.fields)},`),
    '  ],',
    '  wires: [',
    ...wires.map((w) => `    ${w},`),
    '  ],',
    '})',
  ].join('\n')
}
