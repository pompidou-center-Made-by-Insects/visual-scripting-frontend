import { expect, test } from './editor'

test('The Loop Length and the board budget describe the Script', async ({ editor }) => {
  const start = editor.node('Start')
  await expect(editor.figure('Longest')).toHaveText('0 s')

  // One Path waits 1 to 4 seconds, then 2 seconds three times over. Another, alongside it, is instant.
  const wait = await editor.addNode('Wait', { x: 420, y: 60 })
  const repeat = await editor.addNode('Repeat', { x: 640, y: 60 })
  const body = await editor.addNode('Wait', { x: 860, y: 60 })
  const random = await editor.addNode('Random Number', { x: 170, y: 420 })
  const set = await editor.addNode('Set Brightness', { x: 420, y: 340 })
  await editor.typeNumber(random, 'Minimum', '1')
  await editor.typeNumber(random, 'Maximum', '4')
  await editor.typeNumber(repeat, 'Count', '3')
  await editor.typeNumber(body, 'Seconds', '2')
  await editor.connect(start, wait)
  await editor.connect(start, set)
  await editor.connect(random, wait, { field: 'Seconds' })
  await editor.connect(wait, repeat)
  await editor.connect(repeat, body, { output: 'Body' })

  await expect(editor.figure('Shortest')).toHaveText('7 s')
  await expect(editor.figure('Longest')).toHaveText('10 s')
  await expect(editor.figure('Typical (approximate)')).toHaveText('≈ 8.5 s')
  // Five Nodes at 32 bytes each: the Random Number is not one of them, nor is its draw step.
  await expect(editor.figure('Flash use (estimate)')).toHaveText('≈ 160 bytes of 8 KB')
  await expect(editor.figure('Most Paths at once')).toHaveText('2 of 16')
  await editor.screenshot('panels')

  // The Repeat runs for some seconds instead. Choosing that takes away the wire into its count, and one undo brings it back.
  await editor.connect(random, repeat, { field: 'Count' })
  await expect(editor.wires).toHaveCount(6)
  await editor.field(repeat, 'Runs for').selectOption('Some seconds')
  await expect(editor.wires).toHaveCount(5)
  await expect(editor.field(repeat, 'Count')).toHaveCount(0)
  await expect(editor.field(repeat, 'Seconds')).toHaveValue('5')
  await editor.press('Control+z')
  await expect(editor.wires).toHaveCount(6)
  await expect(editor.field(repeat, 'Runs for')).toHaveValue('times')
  await expect(editor.field(repeat, 'Seconds')).toHaveCount(0)
  await editor.press('Control+Shift+z')
  await editor.typeNumber(repeat, 'Seconds', '6')

  // Waits 1 to 4 seconds, then begins passes of 2 seconds for 6 seconds and finishes the last.
  await expect(editor.figure('Shortest')).toHaveText('7 s')
  await expect(editor.figure('Longest')).toHaveText('12 s')
  await expect(editor.figure('Typical (approximate)')).toHaveText('≈ 9.5 s')
  await editor.screenshot('repeat-for-seconds')
  const { nodes } = (await editor.exportAnimation()) as { nodes: unknown[] }
  expect(nodes[3]).toEqual({ type: 'repeat', seconds: 6, body: [4], done: [] })
})
