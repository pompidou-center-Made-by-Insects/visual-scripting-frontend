import { expect, test } from './editor'

/** A point of the canvas with nothing on it in any of these flows. */
const empty = { x: 120, y: 480 }

test('Nodes are cut, copied, pasted and deleted from the menu, and added where it was opened', async ({ editor }) => {
  const start = editor.node('Start')
  await editor.rightClick(empty)
  await expect(editor.menuItems().filter({ hasText: 'Paste' })).toBeDisabled()
  await editor.openSubmenu('Flow')
  await expect(editor.menuItems('Flow')).toHaveText(['Wait', 'Random Choice', 'Repeat', 'Wait for All'])
  await editor.screenshot('canvas-menu')
  await editor.openSubmenu('Motor')
  await expect(editor.menuItems('Motor')).toHaveText(['Set Motor Speed', 'Change Motor Speed'])
  await editor.choose('Flow', 'Wait')
  const wait = editor.node('Wait')
  await expect(wait).toHaveCount(1)
  expect(await editor.placeOf(wait)).toEqual(empty)
  // It is not selected, so Delete leaves it.
  await editor.press('Delete')
  await expect(wait).toHaveCount(1)
  await editor.moveNode(wait, { x: 420, y: 120 })
  await editor.addNode('Set Brightness', { x: 700, y: 120 })
  // Looked up by its title, since it is made anew when pasted.
  const set = editor.node('Set Brightness')
  await editor.connect(start, wait)
  await editor.connect(wait, set)

  // On one of several selected Nodes the menu acts on them all, and right-clicking the canvas leaves them selected.
  await editor.clickCanvas(empty)
  await editor.select(wait, set)
  await editor.rightClick(empty)
  await editor.press('Escape')
  await editor.rightClick(set)
  await editor.screenshot('node-menu')
  await editor.choose('Cut')
  await expect(editor.nodes).toHaveCount(1)
  await expect(editor.wires).toHaveCount(0)

  // The cut is one step to undo. What was cut is pasted with its layout, its corner where the menu was opened.
  await editor.press('Control+z')
  await expect(editor.nodes).toHaveCount(3)
  await editor.press('Control+y')
  await expect(editor.nodes).toHaveCount(1)
  await editor.rightClick(empty)
  await editor.choose('Paste')
  await expect(editor.nodes).toHaveCount(3)
  await editor.expectWire(wait, set)
  const placed = [await editor.placeOf(wait), await editor.placeOf(set)]
  expect({ x: Math.min(...placed.map((p) => p.x)), y: Math.min(...placed.map((p) => p.y)) }).toEqual(empty)

  // The pasted Nodes are selected, but the menu on a Node that is not selected acts on that one alone.
  await editor.rightClick(start)
  for (const label of ['Cut', 'Copy', 'Delete']) {
    await expect(editor.menuItems().filter({ hasText: label })).toBeDisabled()
  }
  await editor.clickCanvas({ x: 120, y: 420 })
  await expect(editor.menu).toHaveCount(0)
  await editor.rightClick(set)
  await editor.choose('Delete')
  await expect(set).toHaveCount(0)
  await expect(wait).toHaveCount(1)
  await editor.select(wait)
  await editor.press('Control+x')
  await expect(wait).toHaveCount(0)
})

test('The menu works by keyboard, deletes a wire, stays on the page and leaves text boxes alone', async ({
  editor,
}) => {
  const start = editor.node('Start')
  await editor.rightClick(empty)
  // Paste is greyed out, so this goes to Motor and into it.
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight', 'Enter']) await editor.press(key)
  const motor = editor.node('Set Motor Speed')
  await expect(motor).toHaveCount(1)
  await editor.moveNode(motor, { x: 480, y: 120 })
  await editor.connect(start, motor)

  await editor.rightClickWire()
  await expect(editor.menuItems()).toHaveText([/^Delete/])
  await editor.choose('Delete')
  await expect(editor.wires).toHaveCount(0)
  await expect(motor).toHaveCount(1)

  await editor.expectNoMenuOn(editor.field(motor, 'Speed'))
  await editor.press('Escape')
  await editor.expectNoMenuOn(editor.minimap)
  await editor.press('Escape')

  // In the corners of the window the menu and its submenu open the other way.
  await editor.rightClickCorner('right', 'top', 5)
  await editor.expectMenusInWindow()
  await editor.press('Escape')
  await editor.rightClickCorner('left', 'bottom', 5)
  await editor.openSubmenu('Flow')
  await editor.expectMenusInWindow()
  await editor.screenshot('corner-menu')

  await editor.zoom({ x: 700, y: 400 })
  await expect(editor.menu).toHaveCount(0)
})

test('A new wire dropped on empty canvas offers the Nodes that fit, and adds one wired on', async ({ editor }) => {
  const start = editor.node('Start')
  await editor.dropWire(start, 'output', { x: 420, y: 200 })
  await expect(editor.menuItems()).toHaveText([/^Flow/, /^Motor/, /^Light/, /^Effects/])
  await expect(editor.wires, 'the loose wire stays').toHaveCount(1)
  await editor.screenshot('wire-dropped')
  await editor.clickCanvas(empty)
  await expect(editor.menu).toHaveCount(0)
  await expect(editor.wires).toHaveCount(0)
  await expect(editor.nodes).toHaveCount(1)

  // Clicking a socket and then the canvas does the same as dragging there.
  await editor.clickOutput(start)
  await editor.clickCanvas({ x: 420, y: 200 })
  await expect(editor.menuItems()).toHaveText([/^Flow/, /^Motor/, /^Light/, /^Effects/])
  await expect(editor.wires).toHaveCount(1)
  await editor.clickCanvas(empty)
  await expect(editor.menu).toHaveCount(0)
  await expect(editor.wires).toHaveCount(0)
  // Moving the canvas is not a click: the wire is let go and nothing is offered.
  await editor.clickOutput(start)
  await editor.pan({ x: 420, y: 400 }, { x: 440, y: 400 })
  await expect(editor.wires).toHaveCount(0)
  await expect(editor.menu).toHaveCount(0)

  await editor.dropWire(start, 'output', { x: 420, y: 200 })
  await editor.choose('Light', 'Set Brightness')
  const set = editor.node('Set Brightness')
  await editor.expectWire(start, set)
  await expect(editor.wires).toHaveCount(1)
  await editor.press('Control+z')
  await expect(editor.nodes).toHaveCount(1)
  await expect(editor.wires).toHaveCount(0)
  await editor.press('Control+y')
  await editor.expectWire(start, set)

  // Backwards from a field, only a Random Number fits.
  await editor.dropWire(set, 'input', { x: 330, y: 500 }, { field: 'Brightness' })
  await expect(editor.menuItems()).toHaveText([/^Values/])
  await editor.choose('Values', 'Random Number')
  const random = editor.node('Random Number')
  await editor.expectWire(random, set, { field: 'Brightness' })
  await editor.screenshot('random-number-added')

  // Taking a wire off its input still only disconnects it.
  await editor.dropWire(set, 'input', { x: 700, y: 500 }, { field: 'Brightness' })
  await expect(editor.wires).toHaveCount(1)
  await expect(editor.menu).toHaveCount(0)
})
