import type { MobileSetup, Target } from './types'

/** This piece's layout: Branch 1 = Cocoons 1–3, Branch 2 = Cocoons 4–5. */
export function pieceMobileSetup(): MobileSetup {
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

/** Every Target a Node can pick: the whole Mobile, each Branch, each Cocoon. */
export function targetOptions(mobile: MobileSetup): TargetOption[] {
  return [
    { target: { kind: 'mobile' }, label: 'Whole Mobile' },
    ...mobile.branches.map((branch): TargetOption => ({
      target: { kind: 'branch', branchId: branch.id },
      label: branch.name,
    })),
    ...mobile.cocoons.map((cocoon): TargetOption => ({
      target: { kind: 'cocoon', cocoonId: cocoon.id },
      label: cocoon.name,
    })),
  ]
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
