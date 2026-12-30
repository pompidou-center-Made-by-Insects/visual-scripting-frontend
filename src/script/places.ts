import { cocoonsOf, targetKey, targetOptions } from './mobile'
import type { MobileSetup, Target } from './types'

/** A list of places, the field an Effect has instead of one Target: what can be done to it, each returning a new list. */

/** The place to add to a list: the first Cocoon it does not hold yet, or else the first Branch, or the whole Mobile. */
export function newPlace(mobile: MobileSetup, places: readonly Target[]): Target {
  const listed = new Set(places.map(targetKey))
  const free = targetOptions(mobile)
    .map((option) => option.target)
    .filter((target) => !listed.has(targetKey(target)))
  return free.find((target) => target.kind === 'cocoon') ?? free.find((target) => target.kind === 'branch') ?? { kind: 'mobile' }
}

/** The list with the place at `index` moved one up (`-1`) or down (`1`). */
export function movePlace(places: readonly Target[], index: number, by: -1 | 1): Target[] {
  const moved = [...places]
  const [place, other] = [moved[index], moved[index + by]]
  if (place && other) {
    moved[index] = other
    moved[index + by] = place
  }
  return moved
}

export function removePlace(places: readonly Target[], index: number): Target[] {
  return places.filter((_, i) => i !== index)
}

/**
 * The places without those wholly covered by another, for an Effect in which
 * the order means nothing: each Cocoon is then acted on once. Of several that
 * cover the same Cocoons, the first stays.
 */
export function withoutCovered(mobile: MobileSetup, places: readonly Target[]): Target[] {
  const covered = places.map((place) => cocoonsOf(mobile, place))
  return places.filter((_, i) => {
    const own = covered[i]!
    return !covered.some((other, j) => {
      const covers = [...own].every((cocoonId) => other.has(cocoonId))
      return j !== i && covers && (other.size > own.size || j < i)
    })
  })
}
