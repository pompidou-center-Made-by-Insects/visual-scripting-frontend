/**
 * Known boards and their limits. Moving the Mobile to a different board is a
 * change here: add a profile and hand it to the Analyser.
 *
 * The limits are what the board budget is measured against. They are this
 * editor's estimates, not measurements: the real byte layout and the
 * interpreter's memory belong to the firmware repo (ADR 2).
 */
export interface BoardProfile {
  id: string
  name: string
  /** How many bytes of the board's flash the Animation may fill. The rest is left to the firmware. */
  animationFlashBytes: number
  /** How many bytes of flash one exported Node is estimated to take. */
  flashBytesPerNode: number
  /** The most Paths the board can run at once. What limits it is RAM: each running Path keeps its place and its clock. */
  maxPaths: number
}

/**
 * Arduino Uno R3: 32 KB of flash, 2 KB of RAM.
 *
 * The three limits are conservative choices made here, to be confirmed by the
 * firmware developer:
 *
 * - `animationFlashBytes`: a quarter of the flash. The bootloader takes 0.5 KB,
 *   and the interpreter with its LED and motor drivers is assumed to need most
 *   of the rest.
 * - `flashBytesPerNode`: the largest fixed-size Node, a Change with a random
 *   amount and a random duration, packs into about 21 bytes (type, Target,
 *   direction, amount range, two 4-byte durations, easing, a count of
 *   following Nodes and a few indexes). A Set is the same without the
 *   direction, about 20 bytes. Every Set and Change is that size, since each
 *   carries a duration and an easing. 32 leaves room for a Random
 *   Choice's options. With 8 KB that allows 256 Nodes. The `draw` steps the
 *   export adds for shared numbers are not counted, so a Script close to that
 *   can have more indexes than fit in one byte.
 * - `maxPaths`: at an assumed 16 bytes of RAM for each running Path, 16 Paths
 *   take 256 bytes, an eighth of the RAM, which leaves the rest for Sets
 *   and Changes still in progress, the five PCA9685 channel values (one Brightness per
 *   Cocoon) and the stack.
 */
export const unoR3: BoardProfile = {
  id: 'uno-r3',
  name: 'Arduino Uno R3',
  animationFlashBytes: 8192,
  flashBytesPerNode: 32,
  maxPaths: 16,
}

export const boardProfiles: BoardProfile[] = [unoR3]
