import { expect, test } from './editor'

test('An added Node, a wire and a field edit are undone and redone by keyboard', async ({ editor }) => {
  const start = editor.node('Start')
  // Each in turn: the edit, undone, redone. The Node is made anew when redone, so it is looked up by its title.
  // It is left where it lands for now: moving it would be an edit to undo as well.
  const wait = editor.node('Wait')
  await editor.addNode('Wait')
  await editor.press('Control+z')
  await expect(editor.nodes).toHaveCount(1)
  await editor.press('Control+Shift+Z')
  await expect(wait).toBeVisible()

  await editor.moveNode(wait, { x: 480, y: 120 })
  await editor.connect(start, wait)
  await editor.press('Control+z')
  await expect(editor.wires).toHaveCount(0)
  await editor.press('Control+y')
  await editor.expectWire(start, wait)
  await expect(editor.wires).toHaveCount(1)

  // The focus is in the field here, and what was typed is undone as one.
  await editor.typeNumber(wait, 'Seconds', '42')
  await editor.press('Control+z')
  await expect(editor.field(wait, 'Seconds')).toHaveValue('1')
  await editor.screenshot('field-undone')
  await editor.press('Control+Shift+Z')
  await expect(editor.field(wait, 'Seconds')).toHaveValue('42')
  await editor.screenshot('field-redone')
  expect(await editor.exportAnimation()).toMatchObject({
    nodes: [
      { type: 'start', next: [1] },
      { type: 'wait', duration: 42, next: [] },
    ],
  })
})

test('Two wired Nodes are copied and pasted, without Start, and the minimap shows them', async ({ editor }) => {
  const start = editor.node('Start')
  const set = await editor.addNode('Set Brightness', { x: 420, y: 120 })
  const wait = await editor.addNode('Wait', { x: 740, y: 120 })
  await editor.connect(start, set)
  await editor.connect(set, wait)
  await editor.typeNumber(set, 'Brightness', '64')
  await editor.typeNumber(wait, 'Seconds', '7')
  await expect(editor.minimap).toBeVisible()
  await expect(editor.minimapNodes).toHaveCount(3)

  // Straight from a field: Nodes picked on the canvas are what is copied, not the text in the field.
  await editor.select(start, set, wait)
  await editor.press('Control+c')
  await editor.press('Control+v')
  await expect(editor.nodes).toHaveCount(5)
  await expect(start).toHaveCount(1)
  await expect(editor.node('Set Brightness')).toHaveCount(2)
  await expect(editor.node('Wait')).toHaveCount(2)
  await expect(editor.wires).toHaveCount(3)
  await expect(editor.minimapNodes).toHaveCount(5)
  await editor.screenshot('pasted')

  const { nodes, wires } = (await editor.saveScript()).script
  const copies = nodes.slice(1, 3)
  const pasted = nodes.slice(3)
  expect(pasted).toMatchObject([
    { id: 'n4', type: 'setBrightness', fields: { value: 64 } },
    { id: 'n5', type: 'wait', fields: { duration: 7 } },
  ])
  // Pasted a little to the side, so that the copies do not hide what they were copied from.
  expect(pasted.map(({ position }) => position)).toEqual(
    copies.map(({ position }) => ({ x: position.x + 40, y: position.y + 40 })),
  )
  expect(wires).toEqual([
    { from: { nodeId: 'n1', output: 'next' }, to: { nodeId: 'n2', input: 'in' } },
    { from: { nodeId: 'n2', output: 'next' }, to: { nodeId: 'n3', input: 'in' } },
    { from: { nodeId: 'n4', output: 'next' }, to: { nodeId: 'n5', input: 'in' } },
  ])
})
