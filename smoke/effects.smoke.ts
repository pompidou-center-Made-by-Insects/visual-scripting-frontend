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

test('A Pulse is expanded into the Nodes it says it stands for, and one undo brings it back', async ({ editor }) => {
  const start = editor.node('Start')
  const pulse = editor.node('Pulse')
  const repeat = editor.node('Repeat')
  const sets = editor.node('Set Brightness')
  await editor.moveNode(start, { x: 110, y: 40 })
  await editor.addNode('Pulse', { x: 340, y: 40 })
  const wait = await editor.addNode('Wait', { x: 110, y: 560 })
  await editor.connect(start, pulse)
  await editor.connect(pulse, wait)
  await editor.changePlace(pulse, 1, 'remove')
  await editor.addPlace(pulse)
  await editor.addPlace(pulse)
  await expect(pulse).toContainText('Stands for 5 Nodes')
  const [place, waitPlace] = [await editor.placeOf(pulse), await editor.placeOf(wait)]
  const collapsed = await editor.exportAnimation()

  await editor.rightClick(wait)
  await expect(editor.menuItems()).toHaveText([/^Cut/, /^Copy/, /^Delete/])
  await editor.press('Escape')
  await editor.rightClick(pulse)
  await editor.screenshot('expand-menu')
  await editor.choose('Expand')
  await expect(pulse).toHaveCount(0)
  await expect(editor.nodes).toHaveCount(2 + 5)
  await expect(sets).toHaveCount(4)
  await editor.expectWire(start, repeat)
  await editor.expectWire(repeat, wait, { output: 'Done' })
  expect(await editor.placeOf(repeat)).toEqual(place)
  expect(await editor.placeOf(wait)).toEqual(waitPlace)
  await editor.expectApart()
  await editor.screenshot('expanded')
  expect(await editor.exportAnimation()).toEqual(collapsed)

  // The new Nodes are the selection, so they move together, and nothing else does.
  await editor.moveSelection(repeat, { x: 380, y: 100 })
  await editor.expectApart()
  const placesOfSets = await Promise.all((await sets.all()).map((set) => editor.placeOf(set)))
  expect(Math.min(...placesOfSets.map(({ y }) => y))).toBe((await editor.placeOf(repeat)).y)
  expect((await editor.placeOf(repeat)).y).toBe(place.y + 60)
  expect(await editor.placeOf(wait)).toEqual(waitPlace)

  await editor.press('Control+z')
  await editor.press('Control+z')
  await expect(editor.nodes).toHaveCount(3)
  await editor.expectWire(start, pulse)
  await editor.expectWire(pulse, wait)
  await expect(pulse).toContainText('Stands for 5 Nodes')
  expect(await editor.placeOf(pulse)).toEqual(place)
})

test('A Flicker follows its places and its random beat, and expands into its Nodes, a Random Number of its own included', async ({ editor }) => {
  const start = editor.node('Start')
  const flicker = editor.node('Flicker')
  await editor.moveNode(start, { x: 110, y: 40 })
  await editor.addNode('Flicker', { x: 340, y: 40 })
  await editor.connect(start, flicker)
  await expect(flicker).toContainText('Stands for 13 Nodes')

  await editor.places(flicker).selectOption('Branch 2')
  await expect(flicker).toContainText('Stands for 7 Nodes')
  const random = await editor.addNode('Random Number', { x: 110, y: 420 })
  await editor.field(random, 'Minimum').fill('0')
  await editor.field(random, 'Maximum').fill('0.3')
  await editor.connect(random, flicker, { field: 'Beat' })
  await expect(editor.problemsList).toContainText('Flicker: "Beat" could be 0 seconds.')
  await expect(flicker).toContainText('Stands for no Nodes yet')
  await editor.field(random, 'Minimum').fill('0.05')
  await expect(flicker).toContainText('Stands for 7 Nodes')
  await editor.screenshot('flicker')

  const jump = { type: 'setBrightness', value: { min: 0, max: 255 }, duration: 0, easing: 'linear' }
  const collapsed = await editor.exportAnimation()
  expect(collapsed).toMatchObject({
    nodes: [
      { type: 'start', next: [1] },
      { type: 'repeat', seconds: 4.7, body: [7], done: [] },
      { type: 'randomChoice', options: [{ weight: 1, next: [3] }, { weight: 1, next: [4] }] },
      { ...jump, target: { cocoon: 3 }, next: [4] },
      { type: 'randomChoice', options: [{ weight: 1, next: [5] }, { weight: 1, next: [6] }] },
      { ...jump, target: { cocoon: 4 }, next: [6] },
      { type: 'wait', duration: { shared: 0 }, next: [] },
      { type: 'draw', slot: 0, min: 0.05, max: 0.3, step: 0.05, next: [2] },
    ],
  })

  await editor.rightClick(flicker)
  await editor.choose('Expand')
  await expect(flicker).toHaveCount(0)
  await expect(editor.nodes).toHaveCount(2 + 7)
  await expect(editor.node('Random Number')).toHaveCount(2)
  await editor.screenshot('flicker-expanded')
  expect(await editor.exportAnimation()).toEqual(collapsed)

  await editor.press('Control+z')
  await expect(editor.nodes).toHaveCount(3)
  await expect(flicker).toContainText('Stands for 7 Nodes')
})

test('Expand is greyed out with its reason when the Pulse has no places, or is not the only Node selected', async ({ editor }) => {
  const pulse = await editor.addNode('Pulse', { x: 420, y: 60 })
  await editor.changePlace(pulse, 1, 'remove')
  await expect(pulse).toContainText('Stands for no Nodes yet')

  const expand = editor.menuItems().filter({ hasText: 'Expand' })
  await editor.rightClick(pulse)
  await expect(expand).toBeDisabled()
  await expect(editor.reason).toHaveCount(0)
  await expand.hover()
  await expect(editor.reason).toHaveText('"Places" is empty. Add at least one place.')
  await editor.screenshot('reason')
  // Choosing it does nothing, and the reason stays.
  await expand.click({ force: true })
  await expect(editor.reason).toBeVisible()
  await expect(pulse).toHaveCount(1)
  await editor.menuItems().filter({ hasText: 'Copy' }).hover()
  await expect(editor.reason).toHaveCount(0)
  await editor.press('Escape')

  // By keyboard: Expand is the last item, one up from the top.
  await editor.rightClick(pulse)
  await editor.press('ArrowUp')
  await expect(expand).toBeFocused()
  await expect(expand).toHaveAccessibleDescription('"Places" is empty. Add at least one place.')
  await expect(editor.reason).toBeVisible()
  await editor.press('Enter')
  await expect(editor.nodes).toHaveCount(2)
  await expect(editor.menu).toBeVisible()
  await editor.press('Escape')

  await editor.addPlace(pulse)
  await editor.clickCanvas({ x: 120, y: 480 })
  await editor.select(editor.node('Start'), pulse)
  await editor.rightClick(pulse)
  await expand.hover()
  await expect(expand).toBeDisabled()
  await expect(editor.reason).toHaveText('Several Nodes are selected. Select only the Effect to expand.')
  await editor.press('Escape')
})

test('A Wave starts with every Cocoon of the Mobile Setup in order, and expands into steps from left to right', async ({ editor }) => {
  const start = editor.node('Start')
  await editor.moveNode(start, { x: 110, y: 40 })
  await editor.dropWire(start, 'output', { x: 300, y: 40 })
  await editor.choose('Effects', 'Wave')
  const wave = editor.node('Wave')
  await editor.expectWire(start, wave)
  await expect(editor.places(wave).locator('option:checked')).toHaveText(['Cocoon 1', 'Cocoon 2', 'Cocoon 3', 'Cocoon 4', 'Cocoon 5'])
  await expect(wave).toContainText('Stands for 14 Nodes')
  await expect(editor.problemsList).not.toContainText('Wave')
  await editor.screenshot('wave')

  await editor.places(wave).nth(1).selectOption('Branch 1')
  await expect(editor.problemsList).toContainText('Wave: Place 1 (Cocoon 1) and place 2 (Branch 1) share a Cocoon')
  await editor.expectMark(wave, 'error')
  await editor.places(wave).nth(1).selectOption('Cocoon 2')
  const collapsed = await editor.exportAnimation()

  await editor.rightClick(wave)
  await editor.choose('Expand')
  await expect(editor.nodes).toHaveCount(1 + 14)
  await editor.expectApart()
  // Zoomed out, to see all of it in the screenshot.
  for (let i = 0; i < 12; i++) await editor.zoom({ x: 5, y: 5 })
  await editor.screenshot('wave-expanded')
  expect(await editor.exportAnimation()).toEqual(collapsed)
})

test('A Drain is given places on both sides, and switched from Brightness to Motor Speed', async ({ editor }) => {
  const start = editor.node('Start')
  await editor.moveNode(start, { x: 110, y: 40 })
  await editor.dropWire(start, 'output', { x: 420, y: 40 })
  await editor.choose('Effects', 'Drain')
  const drain = editor.node('Drain')
  await editor.expectWire(start, drain)
  await expect(drain).toContainText('Stands for no Nodes yet')
  await expect(editor.problemsList).toContainText('Drain: "From" is empty.')
  await expect(editor.problemsList).toContainText('Drain: "To" is empty.')

  const [from, to] = [editor.placesField(drain, 'From'), editor.placesField(drain, 'To')]
  await editor.addPlace(from)
  await editor.addPlace(to)
  await expect(editor.problemsList).toContainText('Drain: "From" and "To" share Cocoon 1')
  await editor.expectMark(drain, 'error')
  await editor.screenshot('drain-shared-cocoon')
  await editor.places(from).selectOption('Branch 2')
  await expect(editor.problemsList).not.toContainText('Drain')
  await expect(drain).toContainText('Stands for 3 Nodes')

  // The amount of a property is there only while the property is on, and so is a wire into it.
  const random = await editor.addNode('Random Number', { x: 110, y: 420 })
  await editor.connect(random, drain, { field: 'Brightness amount' })
  await expect(editor.field(drain, 'Speed amount')).toHaveCount(0)
  await editor.field(drain, 'Motor Speed').check()
  await editor.typeNumber(drain, 'Speed amount', '30')
  await expect(drain).toContainText('Stands for 5 Nodes')
  await editor.expectWire(random, drain, { field: 'Brightness amount' })
  await editor.screenshot('drain-both')
  await editor.field(drain, 'Brightness').uncheck()
  await expect(editor.wires).toHaveCount(1)
  await expect(drain).not.toContainText('Brightness amount')
  await expect(drain).toContainText('Stands for 3 Nodes')

  const change = { type: 'changeMotor', amount: 30, duration: 5, easing: 'linear', next: [3] }
  expect(await editor.exportAnimation()).toMatchObject({
    nodes: [
      { type: 'start', next: [1, 2] },
      { ...change, target: { branch: 1 }, direction: 'down' },
      { ...change, target: { cocoon: 0 }, direction: 'up' },
      { type: 'waitForAll', arrivals: 2, next: [] },
    ],
  })

  await editor.field(drain, 'Motor Speed').uncheck()
  await expect(editor.problemsList).toContainText('Drain: Neither "Brightness" nor "Motor Speed" is on.')
})
