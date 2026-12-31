import { expect, test, type Editor } from './editor'

/** Start → Set Brightness → Wait → Set Motor Speed, in a row, with the middle two in a Section called Opening. */
async function withSection(editor: Editor) {
  const start = editor.node('Start')
  await editor.moveNode(start, { x: 120, y: 140 })
  const set = await editor.addNode('Set Brightness', { x: 340, y: 140 })
  const wait = await editor.addNode('Wait', { x: 560, y: 140 })
  const motor = await editor.addNode('Set Motor Speed', { x: 840, y: 140 })
  await editor.connect(start, set)
  await editor.connect(set, wait)
  await editor.connect(wait, motor)
  await editor.clickCanvas({ x: 120, y: 600 })
  await editor.select(set, wait)
  await editor.rightClick(wait)
  await editor.choose('Put in a Section')
  await editor.typeSectionName('Opening')
  return { start, set, wait, motor }
}

test('A Section is put around Nodes, named, moved with them, resized and recoloured', async ({ editor }) => {
  const { start, set, wait, motor } = await withSection(editor)
  const exported = await editor.exportAnimation()
  await editor.screenshot('section')

  // By its bar, and by the inside of its edge once selected: the Nodes inside come along and no other.
  const before = { set: await editor.placeOf(set), wait: await editor.placeOf(wait), motor: await editor.placeOf(motor) }
  await editor.dragSection('Opening', 'bar', { x: 0, y: 60 })
  await editor.dragSection('Opening', 'inside the left edge', { x: 0, y: 40 })
  await expect.poll(() => editor.placeOf(set)).toEqual({ x: before.set.x, y: before.set.y + 100 })
  expect(await editor.placeOf(wait)).toEqual({ x: before.wait.x, y: before.wait.y + 100 })
  expect(await editor.placeOf(motor)).toEqual(before.motor)
  await editor.expectWire(start, set)

  // Each drag is one step to undo.
  await editor.press('Control+z')
  await expect.poll(() => editor.placeOf(set)).toEqual({ x: before.set.x, y: before.set.y + 60 })
  await editor.press('Control+z')
  await expect.poll(() => editor.placeOf(set)).toEqual(before.set)

  // Stretched over a Node, which lights up and then belongs to it.
  await editor.dragSection('Opening', 'bottom right corner', { x: 320, y: 60 }, async () => {
    await editor.expectJoining(motor)
    await editor.screenshot('joining')
  })
  await editor.dragSection('Opening', 'bar', { x: 0, y: 50 })
  await expect.poll(() => editor.placeOf(motor)).toEqual({ x: before.motor.x, y: before.motor.y + 50 })

  await editor.doubleClickSection('Opening', 'name')
  await editor.typeSectionName('First light')
  await editor.rightClickSection('First light')
  await editor.choose('Colour', 'Pink')
  await expect(editor.section('First light')).toHaveCSS('border-top-color', 'rgb(212, 88, 143)')
  await editor.screenshot('recoloured')

  // The Animation knows nothing of any of it, and the file and the autosave hold it all.
  expect(await editor.exportAnimation()).toEqual(exported)
  const saved = await editor.saveScript()
  expect(saved.script.sections).toMatchObject([{ name: 'First light', color: 'pink' }])
  await editor.reload()
  await expect(editor.section('First light')).toBeVisible()
})

test('A Section is folded and unfolded, and says what is wrong inside', async ({ editor }) => {
  const { start, set, wait, motor } = await withSection(editor)
  const before = { motor: await editor.placeOf(motor), set: await editor.placeOf(set) }
  const exported = await editor.exportAnimation()

  await editor.doubleClickSection('Opening', 'bar')
  await expect(set).toBeHidden()
  await expect(wait).toBeHidden()
  await expect(editor.section('Opening')).toContainText('2 Nodes')
  // What was to its right has slid in, and the wire between the two Nodes inside is gone from sight.
  expect((await editor.placeOf(motor)).x).toBeLessThan(before.motor.x - 100)
  await expect(editor.wires.locator('path').filter({ visible: true })).toHaveCount(2)
  await editor.screenshot('folded')
  expect(await editor.exportAnimation()).toEqual(exported)

  // The box moves as one, with what it hides.
  await editor.dragSection('Opening', 'bar', { x: 0, y: 200 })
  await editor.press('Control+z')
  await editor.press('Control+z')
  await expect(set).toBeVisible()
  expect(await editor.placeOf(set)).toEqual(before.set)
  expect(await editor.placeOf(motor)).toEqual(before.motor)
  await editor.expectWire(start, set)

  await editor.emptyField(wait, 'Seconds')
  await editor.doubleClickSection('Opening', 'bar')
  await expect(editor.section('Opening')).toHaveCSS('outline-style', 'solid')
  await expect(editor.section('Opening')).toHaveAttribute('title', /.+/)
  await editor.screenshot('folded-with-a-problem')
  await editor.doubleClickSection('Opening', 'bar')
  await expect(wait).toBeVisible()
  await editor.expectMark(wait, 'error')
  await expect.poll(() => editor.placeOf(motor)).toEqual(before.motor)
})

test('A selected Section is moved and resized where a Node covers it, and leaves the Nodes inside in reach', async ({ editor }) => {
  const { set, wait, motor } = await withSection(editor)
  const height = async () => (await editor.section('Opening').boundingBox())!.height
  const box = { ...(await editor.section('Opening').boundingBox())!, ...(await editor.placeOf(editor.section('Opening'))) }
  // Over the bottom right corner.
  await editor.moveNode(motor, { x: box.x + box.width - 10, y: box.y + box.height - 10 })
  const before = { set: await editor.placeOf(set), motor: await editor.placeOf(motor), height: await height() }
  await editor.dragSection('Opening', 'bar', { x: 0, y: 5 })
  await editor.screenshot('selected-in-front')
  await editor.dragSection('Opening', 'bottom right corner', { x: 0, y: 40 })
  await expect.poll(height).toBe(before.height + 40)
  expect(await editor.placeOf(motor)).toEqual(before.motor)

  // Over the bar too: on a selected Section it is the bar that is pressed, not the Node on it.
  await editor.moveNode(motor, { x: box.x + 150, y: box.y })
  await editor.clickCanvas({ x: 120, y: 600 })
  await editor.dragSection('Opening', 'right edge', { x: 10, y: 0 })
  const covered = await editor.placeOf(motor)
  await editor.dragSection('Opening', 'bar', { x: 0, y: 30 })
  await expect.poll(async () => (await editor.placeOf(set)).y).toBe(before.set.y + 35)
  expect(await editor.placeOf(motor)).toEqual(covered)

  // The Nodes inside still take a press while it is selected.
  await editor.typeNumber(wait, 'Seconds', '3')
})

test('A wire hidden in a folded Section is no longer selected, so Delete leaves it', async ({ editor }) => {
  const { set, wait } = await withSection(editor)
  await editor.clickWire(1)
  await editor.section('Opening').getByRole('button', { name: 'Fold Section' }).click()
  await expect(set).toBeHidden()
  await editor.press('Delete')
  await editor.section('Opening').getByRole('button', { name: 'Unfold Section' }).click()
  await editor.expectWire(set, wait)
})

test('A Section grows with a Node in it, as part of the same edit', async ({ editor }) => {
  const choice = await editor.addNode('Random Choice', { x: 400, y: 200 })
  await editor.clickCanvas({ x: 120, y: 600 })
  await editor.rightClick(choice)
  await editor.choose('Put in a Section')
  await editor.typeSectionName('Choices')
  const height = async () => (await editor.section('Choices').boundingBox())!.height
  const before = await height()
  await editor.addOption(choice)
  await editor.addOption(choice)
  await editor.addOption(choice)
  await expect.poll(height).toBeGreaterThan(before)
  await editor.screenshot('grown')
  await editor.press('Control+z')
  await editor.press('Control+z')
  await editor.press('Control+z')
  await expect.poll(height).toBe(before)
})

test('Sections are copied and deleted, with or without what is inside', async ({ editor }) => {
  await withSection(editor)
  await editor.clickCanvas({ x: 120, y: 600 })
  await editor.dragSection('Opening', 'bar', { x: 5, y: 0 })
  await editor.press('Control+c')
  await editor.press('Control+v')
  await expect(editor.sections).toHaveCount(2)
  await expect(editor.nodes).toHaveCount(6)
  await editor.screenshot('pasted')

  // The copy is selected. An open Section goes alone.
  await editor.press('Delete')
  await expect(editor.sections).toHaveCount(1)
  await expect(editor.nodes).toHaveCount(6)
  await editor.press('Control+z')
  await editor.press('Control+z')
  await expect(editor.nodes).toHaveCount(4)

  // A folded one takes what is inside along.
  await editor.doubleClickSection('Opening', 'bar')
  await editor.press('Delete')
  await expect(editor.sections).toHaveCount(0)
  await expect(editor.nodes).toHaveCount(2)
  await editor.press('Control+z')
  await editor.rightClickSection('Opening')
  await editor.screenshot('section-menu')
  await editor.choose('Delete Section only')
  await expect(editor.sections).toHaveCount(0)
  await expect(editor.node('Wait')).toBeVisible()

  await editor.rightClick({ x: 120, y: 500 })
  await editor.choose('Add Section')
  await editor.typeSectionName('Ending')
  await expect(editor.sections).toHaveCount(1)
})

test('A Node is dragged into a Section, and a Section moves together with a Node selected beside it', async ({ editor }) => {
  const { set, motor } = await withSection(editor)
  await editor.dragSection('Opening', 'bottom right corner', { x: 0, y: 300 })
  await editor.clickCanvas({ x: 60, y: 600 })
  await editor.dragNode(motor, { x: 360, y: 460 }, async () => {
    await editor.expectJoining(motor)
    await expect(editor.section('Opening')).toHaveAttribute('data-lit')
  })
  await editor.doubleClickSection('Opening', 'bar')
  await expect(motor).toBeHidden()
  await expect(editor.section('Opening')).toContainText('3 Nodes')
  await editor.press('Control+z')
  await expect(motor).toBeVisible()

  // Selected with Ctrl, Start goes with the Section, whichever of them is dragged.
  const start = editor.node('Start')
  await editor.clickCanvas({ x: 60, y: 600 })
  await editor.dragSection('Opening', 'bar', { x: 0, y: 5 })
  await editor.select(start)
  const before = [await editor.placeOf(start), await editor.placeOf(set)] as const
  await editor.dragSection('Opening', 'bar', { x: 10, y: 20 })
  await expect.poll(() => editor.placeOf(start)).toEqual({ x: before[0].x + 10, y: before[0].y + 20 })
  expect(await editor.placeOf(set)).toEqual({ x: before[1].x + 10, y: before[1].y + 20 })
  const title = await editor.placeOf(start)
  await editor.moveSelection(start, { x: title.x + 90, y: title.y + 60 })
  const moved = await editor.placeOf(start)
  await expect
    .poll(() => editor.placeOf(set))
    .toEqual({ x: before[1].x + moved.x - before[0].x, y: before[1].y + moved.y - before[0].y })
  await editor.press('Control+z')
  // Without Ctrl held too: they are still selected.
  await editor.moveNode(start, { x: title.x + 110, y: title.y + 70 })
  const again = await editor.placeOf(start)
  await expect
    .poll(() => editor.placeOf(set))
    .toEqual({ x: before[1].x + again.x - before[0].x, y: before[1].y + again.y - before[0].y })
  // A click on one of them selects it alone.
  await start.getByTestId('title').click()
  await editor.moveNode(start, { x: title.x + 150, y: title.y + 70 })
  expect((await editor.placeOf(set)).x).toBe(before[1].x + again.x - before[0].x)
  await editor.press('Control+z')
  await editor.press('Control+z')
  await editor.press('Control+z')
  await expect.poll(() => editor.placeOf(set)).toEqual(before[1])
})
