import { expect, test } from './editor'

test('A Pulse is added on the end of a wire, its places are edited, and it is exported as ordinary Nodes', async ({ editor }) => {
  const start = editor.node('Start')
  await editor.dropWire(start, 'output', { x: 420, y: 60 })
  await editor.choose('Effects', 'Pulse')
  const pulse = editor.node('Pulse')
  await editor.expectWire(start, pulse)
  await expect(pulse).toContainText('Stands for 3 Nodes')
  await expect(editor.places(pulse)).toHaveValue('mobile')

  const random = await editor.addNode('Random Number', { x: 180, y: 480 })
  await editor.connect(random, pulse, { field: 'High' })

  await editor.addPlace(pulse)
  await editor.addPlace(pulse)
  await expect(editor.places(pulse).locator('option:checked')).toHaveText(['Whole Mobile', 'Cocoon 1', 'Cocoon 2'])
  await editor.places(pulse).nth(2).selectOption('Branch 2')
  await editor.changePlace(pulse, 1, 'remove')
  await editor.changePlace(pulse, 2, 'up')
  await expect(editor.places(pulse).locator('option:checked')).toHaveText(['Branch 2', 'Cocoon 1'])
  await expect(pulse).toContainText('Stands for 5 Nodes')
  await editor.expectWire(start, pulse)
  await editor.expectWire(random, pulse, { field: 'High' })
  await editor.screenshot('two-places')

  const set = { type: 'setBrightness', duration: 1, easing: 'easeInOut' }
  expect(await editor.exportAnimation()).toEqual({
    version: 1,
    mobile: { cocoons: 5, branches: [[0, 1, 2], [3, 4]] },
    start: 0,
    nodes: [
      { type: 'start', next: [1] },
      { type: 'repeat', count: 3, body: [6], done: [] },
      { ...set, target: { branch: 1 }, value: { shared: 0 }, next: [4] },
      { ...set, target: { cocoon: 0 }, value: { shared: 0 }, next: [5] },
      { ...set, target: { branch: 1 }, value: 0, next: [] },
      { ...set, target: { cocoon: 0 }, value: 0, next: [] },
      { type: 'draw', slot: 0, min: 0, max: 255, step: 1, next: [2, 3] },
    ],
  })

  await editor.changePlace(pulse, 1, 'remove')
  await editor.changePlace(pulse, 1, 'remove')
  await expect(pulse).toContainText('Stands for no Nodes yet')
  await expect(editor.problemsList).toContainText('Pulse: "Places" is empty.')
  await editor.expectMark(pulse, 'error')
  await expect(editor.exportButton).toBeDisabled()
  await editor.expectWire(random, pulse, { field: 'High' })
  await editor.screenshot('no-places')
})
