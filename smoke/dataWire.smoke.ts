import { expect, test } from './editor'

test('A Random Number gives two Sets one shared number, or a new one per use', async ({ editor }) => {
  const light = await editor.addNode('Set Brightness', { x: 520, y: 60 })
  const motor = await editor.addNode('Set Motor Speed', { x: 520, y: 380 })
  const random = await editor.addNode('Random Number', { x: 180, y: 420 })
  await editor.connect(editor.node('Start'), light)
  await editor.connect(editor.node('Start'), motor)
  await editor.typeNumber(random, 'Minimum', '80')
  await editor.typeNumber(random, 'Maximum', '200')

  // Where a Path arrives is no place for a number.
  await editor.expectRefused(random, light)
  await editor.screenshot('data-wire-refused')

  await editor.connect(random, light, { field: 'Brightness' })
  await editor.connect(random, motor, { field: 'Speed' })
  await expect(light).toContainText('from Random Number')
  await expect(editor.field(light, 'Brightness')).toHaveCount(0)
  await expect(editor.wires).toHaveCount(4)
  await expect(editor.field(random, 'Vary per use')).not.toBeChecked()
  await editor.screenshot('shared')

  const set = { target: { mobile: true }, duration: 0, easing: 'linear', next: [] }
  const exported = (...nodes: unknown[]) => ({
    version: 1,
    mobile: { cocoons: 5, branches: [[0, 1, 2], [3, 4]] },
    start: 0,
    nodes,
  })
  expect(await editor.exportAnimation()).toEqual(
    exported(
      { type: 'start', next: [3] },
      { type: 'setBrightness', ...set, value: { shared: 0 } },
      { type: 'setMotor', ...set, value: { shared: 0 } },
      { type: 'draw', slot: 0, min: 80, max: 200, step: 1, next: [1, 2] },
    ),
  )

  await editor.field(random, 'Vary per use').check()
  await editor.screenshot('per-use')
  expect(await editor.exportAnimation()).toEqual(
    exported(
      { type: 'start', next: [1, 2] },
      { type: 'setBrightness', ...set, value: { min: 80, max: 200 } },
      { type: 'setMotor', ...set, value: { min: 80, max: 200 } },
    ),
  )
})
