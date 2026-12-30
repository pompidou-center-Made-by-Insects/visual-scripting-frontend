import { definitionOf } from './catalog'
import type { Branch, Cocoon, MobileSetup, Script, ScriptNode, Target } from './types'

/** The Mobile as built: Branch 1 = Cocoons 1–3, Branch 2 = Cocoons 4–5. A new Script starts from it. */
export function defaultMobileSetup(): MobileSetup {
  return {
    cocoons: [1, 2, 3, 4, 5].map((n) => ({ id: `cocoon-${n}`, name: `Cocoon ${n}` })),
    branches: [
      { id: 'branch-1', name: 'Branch 1', cocoonIds: ['cocoon-1', 'cocoon-2', 'cocoon-3'] },
      { id: 'branch-2', name: 'Branch 2', cocoonIds: ['cocoon-4', 'cocoon-5'] },
    ],
  }
}

export interface TargetOption {
  target: Target
  label: string
}

/** Every Target a Node can pick: the whole Mobile, each Branch, each Cocoon, by the names the artist gave them. */
export function targetOptions(mobile: MobileSetup): TargetOption[] {
  return [
    { target: { kind: 'mobile' }, label: 'Whole Mobile' },
    ...mobile.branches.map((branch, index): TargetOption => ({
      target: { kind: 'branch', branchId: branch.id },
      label: branch.name.trim() || defaultBranchName(index),
    })),
    ...mobile.cocoons.map((cocoon, index): TargetOption => ({
      target: { kind: 'cocoon', cocoonId: cocoon.id },
      label: cocoon.name.trim() || defaultCocoonName(index),
    })),
  ]
}

/** What a Cocoon or Branch is called until the artist names it, and while its name is blank: by its place, from 1. */
export function defaultCocoonName(index: number): string {
  return `Cocoon ${index + 1}`
}

export function defaultBranchName(index: number): string {
  return `Branch ${index + 1}`
}

/** A stable string for a Target, for use as a key or a form value. */
export function targetKey(target: Target): string {
  switch (target.kind) {
    case 'mobile':
      return 'mobile'
    case 'branch':
      return `branch:${target.branchId}`
    case 'cocoon':
      return `cocoon:${target.cocoonId}`
  }
}

/** The ids of the Cocoons a Target covers, by the Mobile Setup: itself, those of its Branch, or every Cocoon. */
export function cocoonsOf(mobile: MobileSetup, target: Target): Set<string> {
  const existing = mobile.cocoons.map((cocoon) => cocoon.id)
  switch (target.kind) {
    case 'mobile':
      return new Set(existing)
    case 'branch': {
      const held = mobile.branches.find((branch) => branch.id === target.branchId)?.cocoonIds ?? []
      return new Set(existing.filter((cocoonId) => held.includes(cocoonId)))
    }
    case 'cocoon':
      return new Set(existing.filter((cocoonId) => cocoonId === target.cocoonId))
    default:
      // A Target of no known kind, which only a Script file could hold: it covers nothing, and has its own error.
      return new Set()
  }
}

/** Whether a Target is in the Mobile Setup. The whole Mobile always is. */
export function targetExists(mobile: MobileSetup, target: Target): boolean {
  switch (target.kind) {
    case 'mobile':
      return true
    case 'branch':
      return mobile.branches.some((branch) => branch.id === target.branchId)
    case 'cocoon':
      return mobile.cocoons.some((cocoon) => cocoon.id === target.cocoonId)
  }
}

// --- Editing the Mobile Setup -------------------------------------------------
//
// Like the operations in `operations.ts`: each takes a Script and returns a new
// one, or the Script it was given when there is nothing to change.
//
// Removing a Cocoon or Branch leaves the Nodes that target it as they are. Their
// Target then no longer exists, which the Analyser reports as an error on each
// until the artist retargets it; `nodesTargeting` says which Nodes those would
// be, so the editor can ask first.

/** Adds a Cocoon after the last one, on no Branch. */
export function addCocoon(script: Script): Script {
  const { mobile } = script
  const id = freeId('cocoon', mobile.cocoons, cocoonIdsTargeted(script))
  const cocoon: Cocoon = { id, name: defaultCocoonName(mobile.cocoons.length) }
  return { ...script, mobile: { ...mobile, cocoons: [...mobile.cocoons, cocoon] } }
}

/**
 * Removes the last Cocoon, taking it off its Branch. Only the last can go:
 * Cocoons are numbered by position, so removing one from the middle would
 * renumber every Cocoon after it on the real Mobile.
 */
export function removeLastCocoon(script: Script): Script {
  const { mobile } = script
  const last = mobile.cocoons.at(-1)
  if (!last) return script
  return {
    ...script,
    mobile: {
      cocoons: mobile.cocoons.slice(0, -1),
      branches: mobile.branches.map((branch) =>
        branch.cocoonIds.includes(last.id)
          ? { ...branch, cocoonIds: branch.cocoonIds.filter((id) => id !== last.id) }
          : branch,
      ),
    },
  }
}

export function renameCocoon(script: Script, cocoonId: string, name: string): Script {
  const { mobile } = script
  const cocoon = mobile.cocoons.find((c) => c.id === cocoonId)
  if (!cocoon || cocoon.name === name) return script
  return {
    ...script,
    mobile: { ...mobile, cocoons: mobile.cocoons.map((c) => (c.id === cocoonId ? { ...c, name } : c)) },
  }
}

/** Adds a Branch after the last one, holding no Cocoons yet. */
export function addBranch(script: Script): Script {
  const { mobile } = script
  const id = freeId('branch', mobile.branches, branchIdsTargeted(script))
  const branch: Branch = { id, name: defaultBranchName(mobile.branches.length), cocoonIds: [] }
  return { ...script, mobile: { ...mobile, branches: [...mobile.branches, branch] } }
}

/** Removes a Branch. Its Cocoons stay in the Mobile, on no Branch. */
export function removeBranch(script: Script, branchId: string): Script {
  const { mobile } = script
  if (!mobile.branches.some((branch) => branch.id === branchId)) return script
  return { ...script, mobile: { ...mobile, branches: mobile.branches.filter((b) => b.id !== branchId) } }
}

export function renameBranch(script: Script, branchId: string, name: string): Script {
  const { mobile } = script
  const branch = mobile.branches.find((b) => b.id === branchId)
  if (!branch || branch.name === name) return script
  return {
    ...script,
    mobile: { ...mobile, branches: mobile.branches.map((b) => (b.id === branchId ? { ...b, name } : b)) },
  }
}

/**
 * Says which Branch holds a Cocoon: the given one, or none for `null`.
 * A Cocoon hangs from one Branch at most, so it leaves any other Branch.
 * Within a Branch, Cocoons are kept in the Mobile's order.
 */
export function placeCocoon(script: Script, cocoonId: string, branchId: string | null): Script {
  const { mobile } = script
  if (!mobile.cocoons.some((cocoon) => cocoon.id === cocoonId)) return script
  if (branchId !== null && !mobile.branches.some((branch) => branch.id === branchId)) return script
  const order = new Map(mobile.cocoons.map((cocoon, index) => [cocoon.id, index]))
  let changed = false
  const branches = mobile.branches.map((branch) => {
    const holds = branch.cocoonIds.includes(cocoonId)
    if (holds === (branch.id === branchId)) return branch
    changed = true
    const cocoonIds = holds
      ? branch.cocoonIds.filter((id) => id !== cocoonId)
      : [...branch.cocoonIds, cocoonId].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
    return { ...branch, cocoonIds }
  })
  return changed ? { ...script, mobile: { ...mobile, branches } } : script
}

/** The Nodes with exactly this Target, in a list of places too: those that removing it would leave without a Target. */
export function nodesTargeting(script: Script, target: Target): ScriptNode[] {
  const key = targetKey(target)
  return script.nodes.filter((node) => targetsOf(node).some((t) => targetKey(t) === key))
}

/** Every Target a Node holds, in its Target fields that are filled in and its lists of places. */
function targetsOf(node: ScriptNode): Target[] {
  const fields = node.fields as Record<string, unknown>
  return definitionOf(node.type)
    .fields.filter((field) => field.kind === 'target' || field.kind === 'places')
    .flatMap((field) => fields[field.name] as Target | Target[] | null | undefined)
    .filter((target): target is Target => target != null)
}

function cocoonIdsTargeted(script: Script): string[] {
  return script.nodes.flatMap(targetsOf).flatMap((target) => (target.kind === 'cocoon' ? [target.cocoonId] : []))
}

function branchIdsTargeted(script: Script): string[] {
  return script.nodes.flatMap(targetsOf).flatMap((target) => (target.kind === 'branch' ? [target.branchId] : []))
}

/**
 * An id (`cocoon-6`, `branch-3`, …) that nothing has: not in the Mobile Setup,
 * and not still held by a Node as the Target of something since removed. A
 * Node left without a Target stays that way until the artist retargets it; a
 * new Cocoon or Branch never quietly takes the old one's place.
 */
function freeId(prefix: string, existing: { id: string }[], targeted: string[]): string {
  const taken = new Set([...existing.map((item) => item.id), ...targeted])
  let n = existing.length + 1
  while (taken.has(`${prefix}-${n}`)) n++
  return `${prefix}-${n}`
}
