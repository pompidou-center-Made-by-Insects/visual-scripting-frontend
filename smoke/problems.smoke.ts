import { expect, test } from './editor'

test('An empty field is an error on its Node that blocks Export until it is filled in', async ({ editor }) => {
  const start = editor.node('Start')
  const wait = await editor.addNode('Wait', { x: 480, y: 120 })
  await editor.connect(start, wait)
  await expect(editor.exportButton).toBeEnabled()

  await editor.emptyField(wait, 'Seconds')
  await expect(editor.problemsList).toContainText('Errors (1)')
  await expect(editor.problemsList).toContainText('Wait: "Seconds" is empty.')
  await editor.expectMark(wait, 'error')
  await editor.expectMark(start, 'none')
  await expect(editor.exportButton).toBeDisabled()
  await editor.screenshot('empty-field')

  await editor.typeNumber(wait, 'Seconds', '2')
  await expect(editor.problemsList).toContainText('No problems.')
  await editor.expectMark(wait, 'none')
  await expect(editor.exportButton).toBeEnabled()
  await editor.screenshot('fixed')
})

test('A Node not wired from Start is a warning, and is left out of the Animation', async ({ editor }) => {
  const wait = await editor.addNode('Wait', { x: 480, y: 120 })
  await expect(editor.problemsList).toContainText('Warnings (1)')
  await expect(editor.problemsList).toContainText('Wait is not connected to Start')
  await editor.expectMark(wait, 'warning')
  await editor.screenshot('not-connected')

  await expect(editor.exportButton).toBeEnabled()
  expect(await editor.exportAnimation()).toEqual({
    version: 1,
    mobile: { cocoons: 5, branches: [[0, 1, 2], [3, 4]] },
    start: 0,
    nodes: [{ type: 'start', next: [] }],
  })
})

test('A wire that would create a cycle is refused', async ({ editor }) => {
  const set = await editor.addNode('Set Brightness', { x: 420, y: 120 })
  const wait = await editor.addNode('Wait', { x: 740, y: 120 })
  await editor.connect(set, wait)
  await editor.connectRefused(wait, set)

  // The editor goes on as before, with the wires it had.
  await editor.connect(editor.node('Start'), set)
  await expect(editor.wires).toHaveCount(2)
  await expect(editor.problemsList).toContainText('No problems.')
  await editor.screenshot('cycle-refused')
  expect(await editor.exportAnimation()).toMatchObject({
    nodes: [
      { type: 'start', next: [1] },
      { type: 'setBrightness', next: [2] },
      { type: 'wait', next: [] },
    ],
  })
})
