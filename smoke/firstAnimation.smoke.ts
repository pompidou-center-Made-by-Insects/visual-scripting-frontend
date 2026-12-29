import { expect, test } from './editor'

test('Start → Set Brightness → Wait, built on a new Script, exports its Animation', async ({ editor }) => {
  await expect(editor.nodes).toHaveCount(1)
  const start = editor.node('Start')
  await expect(start).toBeVisible()

  // A new Node lands near the middle of the canvas, over the last one, so each is moved clear.
  await editor.addNode('Set Brightness')
  const set = editor.node('Set Brightness')
  await editor.moveNode(set, { x: 420, y: 120 })
  await editor.addNode('Wait')
  const wait = editor.node('Wait')
  await editor.moveNode(wait, { x: 740, y: 120 })
  await expect(editor.nodes).toHaveCount(3)
  await editor.screenshot('nodes-added')

  await editor.connect(start, set)
  await editor.connect(set, wait)
  await expect(editor.wires).toHaveCount(2)
  await editor.expectWire(start, set)
  await editor.expectWire(set, wait)
  await editor.screenshot('nodes-wired')

  await editor.field(set, 'Target').selectOption('Branch 2')
  await editor.typeNumber(set, 'Brightness', '120')
  await expect(editor.field(set, 'Over seconds')).toHaveValue('0')
  await editor.typeNumber(wait, 'Seconds', '2.5')
  await editor.screenshot('fields-filled')

  await expect(editor.errors).toHaveCount(0)
  await expect(editor.exportButton).toBeEnabled()
  expect(await editor.exportAnimation()).toEqual({
    version: 1,
    mobile: { cocoons: 5, branches: [[0, 1, 2], [3, 4]] },
    start: 0,
    nodes: [
      { type: 'start', next: [1] },
      { type: 'setBrightness', target: { branch: 1 }, value: 120, duration: 0, easing: 'linear', next: [2] },
      { type: 'wait', duration: 2.5, next: [] },
    ],
  })
})
