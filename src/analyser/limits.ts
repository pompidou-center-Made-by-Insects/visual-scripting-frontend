import { easingLabels, levelLimits, weightLimits, type FieldDefinition } from '../script/catalog'
import type { Easing, NumberRange } from '../script/types'

/**
 * What each kind of field accepts. This is the one definition of it: the
 * encoders, the Loop Length and the problems list all ask here, so the export
 * is never refused for a value the problems list does not report.
 */

/** The numbers a field accepts, and how to say so to the artist. */
export interface Accepts {
  fits(value: unknown): value is number
  /** Completes "must be …". */
  described: string
}

/** Whole numbers within a range, both ends included. */
export function wholeNumbersIn(range: NumberRange): Accepts {
  return {
    fits: (value): value is number =>
      typeof value === 'number' && Number.isInteger(value) && value >= range.min && value <= range.max,
    described: `a whole number from ${range.min} to ${range.max}`,
  }
}

/** Motor Speed and Brightness. */
export const levels = wholeNumbersIn(levelLimits)

/** The weight of a Random Choice option: at least 1, so that every option can be taken. */
export const weights = wholeNumbersIn(weightLimits)

/** A duration, as the artist types it: it cannot be negative, and it ends. */
const seconds: Accepts = {
  fits: (value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0,
  described: '0 seconds or more',
}

/** A bound of a Random Number: what it may be is up to the fields it is wired into. */
export const anyNumber: Accepts = {
  fits: (value): value is number => typeof value === 'number' && Number.isFinite(value),
  described: 'a number',
}

/** The numbers a field accepts, or `null` for a field that does not hold a number. */
export function acceptedBy(field: FieldDefinition): Accepts | null {
  switch (field.kind) {
    case 'number':
      return wholeNumbersIn(field)
    case 'seconds':
      return seconds
    case 'bound':
      return anyNumber
    default:
      return null
  }
}

export function isEasing(value: unknown): value is Easing {
  return typeof value === 'string' && Object.hasOwn(easingLabels, value)
}
