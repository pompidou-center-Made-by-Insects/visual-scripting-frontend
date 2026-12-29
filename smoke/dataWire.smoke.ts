import { expect, test } from './editor'

test('A Random Number wired into a Set makes its value a range in the Animation', async ({ editor }) => {
  const set = await editor.addNode('Set Brightness', { x: 520, y: 120 })
  const random = await editor.addNode('Random Number', { x: 180, y: 420 })
  await editor.connect(editor.node('Start'), set)
  await editor.typeNumber(random, 'Minimum', '80')
  await editor.typeNumber(random, 'Maximum', '200')

  // Where a Path arrives is no place for a number.
  await editor.connectRefused(random, set)
  await editor.screenshot('data-wire-refused')

  await editor.connect(random, set, { field: 'Brightness' })
  await expect(set).toContainText('from Random Number')
  await expect(editor.field(set, 'Brightness')).toHaveCount(0)
  await editor.field(set, 'Vary per Cocoon').check()
  await expect(editor.wires).toHaveCount(2)
  await editor.screenshot('data-wire-connected')

  // The Random Number is nowhere in the Animation but in the field it feeds.
  expect(await editor.exportAnimation()).toEqual({
    version: 1,
    mobile: { cocoons: 5, branches: [[0, 1, 2], [3, 4]] },
    start: 0,
    nodes: [
      { type: 'start', next: [1] },
      {
        type: 'setBrightness',
        target: { mobile: true },
        value: { min: 80, max: 200 },
        perCocoon: true,
        duration: 0,
        easing: 'linear',
        next: [],
      },
    ],
  })
})
