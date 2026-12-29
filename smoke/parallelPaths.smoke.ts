import { expect, test } from './editor'

test('Parallel Paths, a Wait for All, a Random Choice and a Repeat are wired and exported', async ({ editor }) => {
  const start = editor.node('Start')
  await editor.moveNode(start, { x: 110, y: 40 })
  const short = await editor.addNode('Wait', { x: 330, y: 40 })
  const long = await editor.addNode('Wait', { x: 330, y: 260 })
  const waitForAll = await editor.addNode('Wait for All', { x: 550, y: 40 })
  const choice = await editor.addNode('Random Choice', { x: 780, y: 40 })
  const set = await editor.addNode('Set Brightness', { x: 110, y: 480 })
  const repeat = await editor.addNode('Repeat', { x: 330, y: 480 })
  const body = await editor.addNode('Wait', { x: 550, y: 400 })
  const done = await editor.addNode('Wait', { x: 550, y: 600 })
  await editor.typeNumber(short, 'Seconds', '1')
  await editor.typeNumber(long, 'Seconds', '3')
  await editor.typeNumber(repeat, 'Count', '4')
  await editor.typeNumber(body, 'Seconds', '0.5')
  await editor.typeNumber(done, 'Seconds', '2')
  await editor.addOption(choice)
  await editor.typeNumber(choice, 'Option 3', '5')
  await editor.screenshot('nodes-added')

  // One output to two Nodes starts parallel Paths, which meet again at the Wait for All.
  await editor.connect(start, short)
  await editor.connect(start, long)
  await editor.connect(short, waitForAll)
  await editor.connect(long, waitForAll)
  await editor.connect(waitForAll, choice)
  await editor.connect(choice, repeat, { output: 'Option 1' })
  await editor.connect(choice, set, { output: 'Option 3' })
  await editor.connect(repeat, body, { output: 'Body' })
  await editor.connect(repeat, done, { output: 'Done' })
  await expect(editor.wires).toHaveCount(9)
  await editor.screenshot('nodes-wired')

  await expect(editor.problemsList).toContainText('No problems.')
  expect(await editor.exportAnimation()).toEqual({
    version: 1,
    mobile: { cocoons: 5, branches: [[0, 1, 2], [3, 4]] },
    start: 0,
    nodes: [
      { type: 'start', next: [1, 2] },
      { type: 'wait', duration: 1, next: [3] },
      { type: 'wait', duration: 3, next: [3] },
      { type: 'waitForAll', arrivals: 2, next: [4] },
      {
        type: 'randomChoice',
        options: [
          { weight: 1, next: [5] },
          { weight: 1, next: [] },
          { weight: 5, next: [6] },
        ],
      },
      { type: 'repeat', count: 4, body: [7], done: [8] },
      { type: 'setBrightness', target: { mobile: true }, value: 255, duration: 0, easing: 'linear', next: [] },
      { type: 'wait', duration: 0.5, next: [] },
      { type: 'wait', duration: 2, next: [] },
    ],
  })
})
