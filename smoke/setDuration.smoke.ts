import { expect, test } from './editor'

test('A Set shows its Easing only while it takes time, and exports both', async ({ editor }) => {
  const set = await editor.addNode('Set Motor Speed', { x: 520, y: 120 })
  const random = await editor.addNode('Random Number', { x: 180, y: 420 })
  await editor.connect(editor.node('Start'), set)
  const duration = editor.field(set, 'Over seconds')
  const easing = editor.field(set, 'Easing')
  const exported = (duration: unknown) => ({
    version: 1,
    mobile: { cocoons: 5, branches: [[0, 1, 2], [3, 4]] },
    start: 0,
    nodes: [
      { type: 'start', next: [1] },
      { type: 'setMotor', target: { mobile: true }, value: 255, duration, easing: 'easeInOut', next: [] },
    ],
  })

  await expect(duration).toHaveValue('0')
  await expect(easing).toHaveCount(0)
  await editor.screenshot('instant')

  await editor.typeNumber(set, 'Over seconds', '1.25')
  await expect(easing).toBeVisible()
  await easing.selectOption('Ease in-out')
  await editor.screenshot('over-time')
  expect(await editor.exportAnimation()).toEqual(exported(1.25))

  await editor.typeNumber(set, 'Over seconds', '0')
  await expect(easing).toHaveCount(0)

  await editor.typeNumber(random, 'Minimum', '1.5')
  await editor.typeNumber(random, 'Maximum', '4')
  await editor.field(random, 'Vary per use').check()
  await editor.connect(random, set, { field: 'Over seconds' })
  await expect(easing).toBeVisible()
  await editor.screenshot('random-duration')
  expect(await editor.exportAnimation()).toEqual(exported({ min: 1.5, max: 4 }))
})
