/**
 * Known boards. Moving the Mobile to a different board is a change here.
 * Limits (flash, Paths at once) are added with the board budget.
 */
export interface BoardProfile {
  id: string
  name: string
}

export const unoR3: BoardProfile = {
  id: 'uno-r3',
  name: 'Arduino Uno R3',
}

export const boardProfiles: BoardProfile[] = [unoR3]
