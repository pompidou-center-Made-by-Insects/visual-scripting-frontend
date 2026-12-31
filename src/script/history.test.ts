import { describe, expect, it } from 'vitest'
import { node, script } from '../analyser/testing'
import { amendEdit, canRedo, canUndo, recordEdit, redoEdit, startHistory, undoEdit, type ScriptHistory } from './history'
import type { Script } from './types'

/** A Script told apart from the others by the duration of its one Wait. */
const holding = (duration: number): Script => script({ nodes: [node('hold', 'wait', { duration })] })

const [first, second, third, fourth] = [holding(1), holding(2), holding(3), holding(4)] as const

/** Edits far enough apart in time that nothing but a merge key could join them. */
const editedTo = (...scripts: Script[]): ScriptHistory =>
  scripts.reduce((history, next, index) => recordEdit(history, next, index * 60_000), startHistory(first))

describe('undo and redo', () => {
  it('has nothing to undo or redo at first', () => {
    const history = startHistory(first)

    expect(history.script).toBe(first)
    expect(undoEdit(history)).toBe(history)
    expect(redoEdit(history)).toBe(history)
  })

  it('steps back through the edits, then forward again', () => {
    const edited = editedTo(second, third)
    const undoneOnce = undoEdit(edited)
    const undoneTwice = undoEdit(undoneOnce)
    const redoneOnce = redoEdit(undoneTwice)
    const redoneTwice = redoEdit(redoneOnce)

    expect([edited, undoneOnce, undoneTwice, redoneOnce, redoneTwice].map((history) => history.script)).toEqual([
      third,
      second,
      first,
      second,
      third,
    ])
    expect([undoneTwice, undoneOnce, edited].map(canUndo)).toEqual([false, true, true])
    expect([undoneTwice, undoneOnce, edited].map(canRedo)).toEqual([true, true, false])
    expect(undoEdit(undoneTwice)).toBe(undoneTwice)
    expect(redoEdit(redoneTwice)).toBe(redoneTwice)
  })

  it('discards the redo steps when a new edit follows an undo', () => {
    const history = recordEdit(undoEdit(editedTo(second, third)), fourth, 200_000)

    expect(history.script).toBe(fourth)
    expect(redoEdit(history)).toBe(history)
    expect(undoEdit(history).script).toBe(second)
  })

  it('takes no step, and keeps the redo steps, for an edit that changes nothing', () => {
    const history = undoEdit(editedTo(second))

    expect(recordEdit(history, first, 200_000)).toBe(history)
  })

  it('remembers the last 200 edits', () => {
    let history = startHistory(holding(0))
    for (let edit = 1; edit <= 205; edit++) history = recordEdit(history, holding(edit), edit)

    let steps = 0
    for (let undone = undoEdit(history); undone !== history; undone = undoEdit(history)) {
      history = undone
      steps++
    }

    expect(steps).toBe(200)
    expect(history.script).toEqual(holding(5))
  })
})

describe('edits that undo as one step', () => {
  it('joins edits with the same merge key less than a second apart, however long they go on', () => {
    let history = recordEdit(startHistory(first), second, 0, 'typing')
    history = recordEdit(history, third, 900, 'typing')
    history = recordEdit(history, fourth, 1800, 'typing')

    expect(history.script).toBe(fourth)
    expect(undoEdit(history).script).toBe(first)
    expect(redoEdit(undoEdit(history)).script).toBe(fourth)
  })

  it('separates edits with the same merge key a second or more apart', () => {
    let history = recordEdit(startHistory(first), second, 0, 'typing')
    history = recordEdit(history, third, 1000, 'typing')

    expect(undoEdit(history).script).toBe(second)
  })

  it('separates edits with different merge keys', () => {
    let history = recordEdit(startHistory(first), second, 0, 'typing here')
    history = recordEdit(history, third, 1, 'typing there')

    expect(undoEdit(history).script).toBe(second)
  })

  it('separates edits without a merge key, however close together', () => {
    let history = recordEdit(startHistory(first), second, 0)
    history = recordEdit(history, third, 0)

    expect(undoEdit(history).script).toBe(second)
  })

  it('separates edits with the same merge key when another edit came between them', () => {
    let history = recordEdit(startHistory(first), second, 0, 'typing')
    history = recordEdit(history, third, 1)
    history = recordEdit(history, fourth, 2, 'typing')

    expect(undoEdit(history).script).toBe(third)
  })

  it('separates an edit from those before an undo or a redo, even with the same merge key', () => {
    const typed = recordEdit(recordEdit(startHistory(first), second, 0), third, 1, 'typing')
    const afterUndo = recordEdit(undoEdit(typed), fourth, 2, 'typing')
    const afterRedo = recordEdit(redoEdit(undoEdit(typed)), fourth, 2, 'typing')

    expect(undoEdit(afterUndo).script).toBe(second)
    expect(undoEdit(afterRedo).script).toBe(third)
  })
})

describe('amending the last edit', () => {
  it('changes the Script without a step of its own to undo', () => {
    const amended = amendEdit(editedTo(second), third)

    expect(amended.script).toBe(third)
    expect(undoEdit(amended).script).toBe(first)
  })

  it('changes nothing when the Script is the same', () => {
    const history = editedTo(second)

    expect(amendEdit(history, second)).toBe(history)
  })
})
