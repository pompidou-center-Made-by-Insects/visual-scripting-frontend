import { expect, test } from './editor'

test('A Change is added at the end of a dropped wire, and exports its direction and amount', async ({ editor }) => {
  await editor.dropWire(editor.node('Start'), 'output', { x: 420, y: 200 })
  await editor.openSubmenu('Light')
  await expect(editor.menuItems('Light')).toHaveText(['Set Brightness', 'Change Brightness'])
  await editor.choose('Light', 'Change Brightness')
  const change = editor.node('Change Brightness')
  await editor.expectWire(editor.node('Start'), change)

  const direction = editor.field(change, 'Direction')
  await expect(direction).toHaveValue('up')
  await direction.selectOption('Down')
  await editor.typeNumber(change, 'Amount', '80')
  await expect(editor.field(change, 'Easing')).toHaveCount(0)
  await editor.typeNumber(change, 'Over seconds', '2')
  await expect(editor.field(change, 'Easing')).toBeVisible()
  await editor.screenshot('change')

  expect(await editor.exportAnimation()).toMatchObject({
    nodes: [
      { type: 'start', next: [1] },
      { type: 'changeBrightness', target: { mobile: true }, direction: 'down', amount: 80, duration: 2, easing: 'linear', next: [] },
    ],
  })
})
