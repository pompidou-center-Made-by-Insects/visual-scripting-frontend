import { expect, test } from './editor'

test('Targets and the exported layout follow the Mobile Setup', async ({ editor }) => {
  const set = await editor.addNode('Set Brightness', { x: 480, y: 120 })
  await editor.connect(editor.node('Start'), set)
  const target = editor.field(set, 'Target')
  const targets = target.locator('option')

  await editor.cocoonName(5).fill('Lantern')
  await expect(targets).toHaveText([
    'Whole Mobile',
    'Branch 1',
    'Branch 2',
    'Cocoon 1',
    'Cocoon 2',
    'Cocoon 3',
    'Cocoon 4',
    'Lantern',
  ])
  await target.selectOption('Lantern')
  await editor.screenshot('cocoon-renamed')

  // Only the last Cocoon can be removed. The Set targets it, so the editor asks first.
  const question = await editor.answering('Cancel', () => editor.removeLastCocoon())
  expect(question).toContain('Remove “Lantern”? 1 Node still targets it.')
  await expect(editor.cocoonName(5)).toHaveValue('Lantern')
  await expect(editor.problemsList).toContainText('No problems.')

  await editor.answering('OK', () => editor.removeLastCocoon())
  await expect(editor.cocoonName(5)).toHaveCount(0)
  await expect(editor.problemsList).toContainText('Set Brightness: Target no longer exists.')
  await editor.expectMark(set, 'error')
  await expect(editor.exportButton).toBeDisabled()
  await editor.screenshot('target-removed')

  await target.selectOption('Branch 2')
  await editor.branchHolds(2, 'Cocoon 1').check()
  await expect(editor.branchHolds(1, 'Cocoon 1')).not.toBeChecked()
  await expect(editor.problemsList).toContainText('No problems.')
  await editor.screenshot('cocoon-moved')
  expect(await editor.exportAnimation()).toEqual({
    version: 1,
    mobile: { cocoons: 4, branches: [[1, 2], [0, 3]] },
    start: 0,
    nodes: [
      { type: 'start', next: [1] },
      { type: 'setBrightness', target: { branch: 1 }, value: 255, duration: 0, easing: 'linear', next: [] },
    ],
  })
})
