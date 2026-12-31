import { catalog, definitionOf, outputsOf, VALUE } from './catalog'
import { jsonCopy } from './jsonCopy'
import { sectionColors } from './sections'
import type { Branch, Cocoon, LayoutAtRest, MobileSetup, NodeType, Position, Script, ScriptNode, Section, Size, Slid, Wire } from './types'

/**
 * The Script file: the editable form of a Script, which the artist saves,
 * opens and shares. It holds the whole Script model, and so the canvas layout
 * too, since every Node carries its position.
 *
 * It is not the Animation JSON, which is what the Mobile plays. The two are
 * told apart by file name (`.script.json` against `animation.json`) and by
 * the `format` marker inside.
 *
 * Everything here is pure: text in, a Script or a message out.
 */

/** Marks a file as a Script file. The Animation JSON has no such field. */
export const SCRIPT_FILE_FORMAT = 'mobile-script'

/**
 * The Script file's own version, separate from the Animation's. Raise it when
 * the Script model changes in a way older files do not already satisfy, and
 * either add a step to `migrations` that brings a file of the previous version
 * up or, as for versions 2 and 3, leave the step out so that such files are refused.
 *
 * Version 2 marks two changes to the Script model, made together before any
 * release. ADR 4: a Cocoon kept Brightness as its one light property, and the
 * Node types for the others went with them. Then the two Node types that
 * changed a property, instantly or over time, became one Set with a duration,
 * so a file holding the retired types is refused as an old format, or as
 * damaged if it claims version 2 (`readNodes` knows no such type). Nothing was
 * released and no artist had files, so a version 1 file is refused rather than
 * migrated.
 *
 * Version 3: "Vary per Cocoon" on a Set became "Vary per use" on the Random
 * Number wired into it, and a Random Number without it gives one shared number
 * (ADR 5). A version 2 file would open and play differently, and the ones that
 * exist are not worth keeping, so they are refused too.
 */
export const SCRIPT_FILE_VERSION = 3

/** What a saved Script is called, so it cannot be mistaken for `animation.json`. */
export const SCRIPT_FILE_NAME = 'mobile.script.json'

export interface ScriptFile {
  format: typeof SCRIPT_FILE_FORMAT
  version: number
  script: Script
}

export type ParsedScriptFile = { ok: true; script: Script } | { ok: false; message: string }

export function toScriptFile(script: Script): ScriptFile {
  return { format: SCRIPT_FILE_FORMAT, version: SCRIPT_FILE_VERSION, script }
}

export function serializeScriptFile(script: Script): string {
  return JSON.stringify(toScriptFile(script), null, 2) + '\n'
}

/**
 * Reads the text of a Script file. Returns the Script, or a message for the
 * artist saying why the file cannot be opened. Never throws.
 */
export function parseScriptFile(text: string): ParsedScriptFile {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return invalid('This is not a Script file: it is not JSON.')
  }
  if (!isRecord(data)) return invalid('This is not a Script file.')

  if (data.format !== SCRIPT_FILE_FORMAT) {
    if (looksLikeAnimation(data)) {
      return invalid(
        'This is an exported Animation, not a Script. An Animation is for the Mobile and cannot be opened for editing; open the Script file it was exported from.',
      )
    }
    return invalid('This is not a Script file.')
  }

  const version = data.version
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return invalid('This Script file has no valid format version.')
  }
  if (version > SCRIPT_FILE_VERSION) {
    return invalid(
      `This Script file was saved by a newer version of the editor (file format ${version}; this editor reads up to ${SCRIPT_FILE_VERSION}). Reload the editor and try again.`,
    )
  }

  let script: unknown = data.script
  for (let v = version; v < SCRIPT_FILE_VERSION; v++) {
    const migrate = migrations[v]
    if (!migrate) return invalid(`This Script file is in an old format (${version}) this editor can no longer read.`)
    script = migrate(script)
  }

  try {
    return { ok: true, script: readScript(script) }
  } catch (error) {
    if (error instanceof InvalidScript) return invalid(`This Script file is damaged: ${error.message}.`)
    throw error
  }
}

/**
 * How to bring a Script from each older file version up by one: the entry at
 * `n` turns the `script` of a version-n file into that of version n + 1. A
 * version with no entry is refused as an old format. Empty: files of versions
 * 1 and 2 are not migrated.
 */
const migrations: Record<number, (script: unknown) => unknown> = {}

// --- Reading the Script ------------------------------------------------------

/** Thrown with a description of what is wrong, phrased to follow "This Script file is damaged: ". */
class InvalidScript extends Error {}

function readScript(data: unknown): Script {
  if (!isRecord(data)) throw new InvalidScript('it holds no Script')
  const mobile = readMobile(data.mobile)
  const nodes = readNodes(data.nodes)
  const wires = readWires(data.wires, nodes)
  const sections = readSections(data.sections, nodes)
  if (!sections) return { mobile, nodes, wires }
  const atRest = readAtRest(data.atRest, nodes, sections)
  return { mobile, nodes, wires, sections, ...(atRest && { atRest }) }
}

function readMobile(data: unknown): MobileSetup {
  if (!isRecord(data) || !Array.isArray(data.cocoons) || !Array.isArray(data.branches)) {
    throw new InvalidScript('its Mobile Setup is missing')
  }
  const cocoons = data.cocoons.map((item, index): Cocoon => {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.name !== 'string') {
      throw new InvalidScript(`Cocoon ${index + 1} of its Mobile Setup is not valid`)
    }
    return { id: item.id, name: item.name }
  })
  if (hasDuplicates(cocoons.map((cocoon) => cocoon.id))) {
    throw new InvalidScript('two Cocoons of its Mobile Setup share an id')
  }
  const cocoonIds = new Set(cocoons.map((cocoon) => cocoon.id))
  const branches = data.branches.map((item, index): Branch => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.name !== 'string' ||
      !Array.isArray(item.cocoonIds) ||
      !item.cocoonIds.every((id): id is string => typeof id === 'string' && cocoonIds.has(id))
    ) {
      throw new InvalidScript(`Branch ${index + 1} of its Mobile Setup is not valid`)
    }
    return { id: item.id, name: item.name, cocoonIds: [...item.cocoonIds] }
  })
  if (hasDuplicates(branches.map((branch) => branch.id))) {
    throw new InvalidScript('two Branches of its Mobile Setup share an id')
  }
  return { cocoons, branches }
}

function readNodes(data: unknown): ScriptNode[] {
  if (!Array.isArray(data)) throw new InvalidScript('its Nodes are missing')
  const nodes = data.map((item, index): ScriptNode => {
    const where = `Node ${index + 1}`
    if (!isRecord(item) || typeof item.id !== 'string') throw new InvalidScript(`${where} is not valid`)
    if (typeof item.type !== 'string' || !Object.hasOwn(catalog, item.type)) {
      throw new InvalidScript(`${where} is of a type this editor does not know (${String(item.type)})`)
    }
    const position = item.position
    if (!isPosition(position)) {
      throw new InvalidScript(`${where} has no position on the canvas`)
    }
    if (!isRecord(item.fields)) throw new InvalidScript(`${where} has no fields`)
    const type = item.type as NodeType
    const node = {
      id: item.id,
      type,
      position: { x: position.x, y: position.y },
      // A field the file lacks (one added to the Node type since it was saved) takes its default.
      // What each field holds is not checked here: the Analyser reports fields it cannot use.
      fields: { ...jsonCopy(catalog[type].defaults), ...item.fields },
    } as ScriptNode
    // Except the options of a Random Choice, which are its outputs: wires and the canvas rely on their shape.
    if (node.type === 'randomChoice' && !areOptions(node.fields.options)) {
      throw new InvalidScript(`${where} has options that are not valid`)
    }
    // And lists of places, which everything that looks for the Targets of a Node goes through.
    const fields = node.fields as Record<string, unknown>
    if (definitionOf(type).fields.some((field) => field.kind === 'places' && !arePlaces(fields[field.name]))) {
      throw new InvalidScript(`${where} has places that are not valid`)
    }
    return node
  })
  if (hasDuplicates(nodes.map((node) => node.id))) throw new InvalidScript('two Nodes share an id')
  return nodes
}

function readWires(data: unknown, nodes: ScriptNode[]): Wire[] {
  if (!Array.isArray(data)) throw new InvalidScript('its wires are missing')
  const nodeIds = new Set(nodes.map((node) => node.id))
  return data.map((item, index): Wire => {
    const from = isRecord(item) ? item.from : undefined
    const to = isRecord(item) ? item.to : undefined
    if (
      !isRecord(from) ||
      !isRecord(to) ||
      typeof from.nodeId !== 'string' ||
      typeof from.output !== 'string' ||
      typeof to.nodeId !== 'string' ||
      typeof to.input !== 'string'
    ) {
      throw new InvalidScript(`wire ${index + 1} is not valid`)
    }
    const source = nodes.find((node) => node.id === from.nodeId)
    if (!source || !nodeIds.has(to.nodeId)) {
      throw new InvalidScript(`wire ${index + 1} joins a Node that is not in the file`)
    }
    // A Node's outputs can depend on its fields (the options of a Random Choice), so each wire is checked
    // against the Node it leaves: one from an output that is not there would be followed but never run.
    const outputs = catalog[source.type].supplies ? [VALUE] : outputsOf(source).map((port) => port.name)
    if (!outputs.includes(from.output)) {
      throw new InvalidScript(`wire ${index + 1} leaves its Node by an output the Node does not have`)
    }
    return { from: { nodeId: from.nodeId, output: from.output }, to: { nodeId: to.nodeId, input: to.input } }
  })
}

/** The Sections, or undefined in a file without any, as every file from before there were Sections is. */
function readSections(data: unknown, nodes: ScriptNode[]): Section[] | undefined {
  if (data === undefined) return undefined
  if (!Array.isArray(data)) throw new InvalidScript('its Sections are not a list')
  const ids = [...nodes.map(({ id }) => id), ...data.map((item) => (isRecord(item) ? String(item.id) : ''))]
  if (hasDuplicates(ids)) throw new InvalidScript('two of its Sections and Nodes share an id')
  const sections = data.map((item, index): Section => {
    const where = `Section ${index + 1}`
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.name !== 'string') {
      throw new InvalidScript(`${where} is not valid`)
    }
    const color = sectionColors.find((known) => known === item.color)
    if (!color) throw new InvalidScript(`${where} is of a colour this editor does not know`)
    return { id: item.id, name: item.name, color, ...readShape(item, where, new Set(ids)) }
  })
  checkHiding(sections)
  return sections
}

/** Where a Section is, how large, and whether it is folded or smaller than it was made. */
function readShape(data: unknown, where: string, ids: ReadonlySet<string>): LayoutAtRest['sections'][string] {
  if (!isRecord(data) || !isPosition(data.position) || !isSize(data.size)) {
    throw new InvalidScript(`${where} has no place on the canvas`)
  }
  const { position, size, folded, tight } = data
  const shape: LayoutAtRest['sections'][string] = {
    position: { x: position.x, y: position.y },
    size: { width: size.width, height: size.height },
  }
  const readSlid = (slid: unknown): Slid => {
    if (!isRecord(slid) || !Object.entries(slid).every(([id, by]) => ids.has(id) && isPosition(by))) {
      throw new InvalidScript(`${where} has neighbours that are not valid`)
    }
    return slid as Slid
  }
  if (folded !== undefined) {
    const hides: unknown = isRecord(folded) ? folded.hides : undefined
    if (!isRecord(folded) || !Array.isArray(hides) || !hides.every((id): id is string => typeof id === 'string' && ids.has(id))) {
      throw new InvalidScript(`${where} hides something that is not in the file`)
    }
    shape.folded = { hides, slid: readSlid(folded.slid) }
  }
  if (tight !== undefined) {
    if (!isRecord(tight) || !isSize(tight.size)) throw new InvalidScript(`${where} has no size to go back to`)
    shape.tight = { size: { width: tight.size.width, height: tight.size.height }, slid: readSlid(tight.slid) }
  }
  return shape
}

/** What a folded Section hides must be hidden with all that is in it in turn, and never the Section itself: it could not be unfolded. */
function checkHiding(sections: readonly { id: string; folded?: Section['folded'] }[]) {
  const hidesOf = new Map(sections.map(({ id, folded }) => [id, folded?.hides ?? []]))
  for (const [id, hides] of hidesOf) {
    if (hides.includes(id) || hides.some((inner) => hidesOf.get(inner)?.some((deeper) => !hides.includes(deeper)))) {
      throw new InvalidScript('its folded Sections hide each other')
    }
  }
}

function readAtRest(data: unknown, nodes: ScriptNode[], sections: Section[]): LayoutAtRest | undefined {
  if (data === undefined) return undefined
  if (!isRecord(data) || !isRecord(data.nodes) || !isRecord(data.sections) || !Object.values(data.nodes).every(isPosition)) {
    throw new InvalidScript('the layout to go back to when its Sections are unfolded is not valid')
  }
  const ids = new Set([...nodes, ...sections].map(({ id }) => id))
  const shapes = Object.entries(data.sections).map(
    ([id, shape]) => [id, readShape(shape, `Section ${id} at rest`, ids)] as const,
  )
  checkHiding(shapes.map(([id, { folded }]) => ({ id, ...(folded && { folded }) })))
  return {
    nodes: data.nodes as LayoutAtRest['nodes'],
    sections: Object.fromEntries(shapes),
    ...(data.moved === true && { moved: true }),
  }
}

// --- Helpers -------------------------------------------------------------------

function invalid(message: string): ParsedScriptFile {
  return { ok: false, message }
}

/** Whether a value is a list of Random Choice options: each with an id of its own, and a weight or none yet. */
function areOptions(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (option) =>
        isRecord(option) && typeof option.id === 'string' && (option.weight === null || isFiniteNumber(option.weight)),
    ) &&
    !hasDuplicates(value.map((option: { id: string }) => option.id))
  )
}

/** Whether a value is a list of Targets. Whether each is in the Mobile Setup is for the Analyser to say. */
function arePlaces(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (place) =>
        isRecord(place) &&
        (place.kind === 'mobile' ||
          (place.kind === 'branch' && typeof place.branchId === 'string') ||
          (place.kind === 'cocoon' && typeof place.cocoonId === 'string')),
    )
  )
}

function looksLikeAnimation(data: Record<string, unknown>): boolean {
  return 'start' in data && Array.isArray(data.nodes) && 'mobile' in data
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isPosition(value: unknown): value is Position {
  return isRecord(value) && isFiniteNumber(value.x) && isFiniteNumber(value.y)
}

function isSize(value: unknown): value is Size {
  return isRecord(value) && isFiniteNumber(value.width) && isFiniteNumber(value.height) && value.width > 0 && value.height > 0
}

function hasDuplicates(values: string[]): boolean {
  return new Set(values).size !== values.length
}
