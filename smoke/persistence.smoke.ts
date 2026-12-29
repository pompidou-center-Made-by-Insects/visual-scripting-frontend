import { expect, test, type Editor } from './editor'

/**
 * Start → Set Brightness → Wait, with a Random Number wired into the Brightness, and no field left as it was.
 * Returns where the Nodes are. The last edit is only just made, so a reload straight after could lose it.
 */
async function buildScript(editor: Editor) {
  const set = await editor.addNode('Set Brightness', { x: 440, y: 150 })
  const wait = await editor.addNode('Wait', { x: 750, y: 90 })
  const random = await editor.addNode('Random Number', { x: 180, y: 430 })
  await editor.field(set, 'Target').selectOption('Cocoon 4')
  // Kept under the Random Number wired in below.
  await editor.typeNumber(set, 'Brightness', '33')
  await editor.field(set, 'Vary per Cocoon').check()
  await editor.typeNumber(set, 'Over seconds', '1.5')
  await editor.field(set, 'Easing').selectOption('Ease out')
  await editor.typeNumber(random, 'Minimum', '10')
  await editor.typeNumber(random, 'Maximum', '90')
  await editor.connect(editor.node('Start'), set)
  await editor.connect(set, wait)
  await editor.connect(random, set, { field: 'Brightness' })
  const places = await placesOf(editor)
  await editor.typeNumber(wait, 'Seconds', '2.75')
  return places
}

const titles = ['Start', 'Set Brightness', 'Wait', 'Random Number']

async function placesOf(editor: Editor) {
  return Promise.all(titles.map((title) => editor.placeOf(editor.node(title))))
}

/** Checks that `buildScript`'s Script is on the page, with its Nodes at these places. */
async function expectScript(editor: Editor, places: Awaited<ReturnType<typeof placesOf>>) {
  await expect(editor.nodes).toHaveCount(4)
  await expect(editor.wires).toHaveCount(3)
  const set = editor.node('Set Brightness')
  const wait = editor.node('Wait')
  const random = editor.node('Random Number')
  await editor.expectWire(editor.node('Start'), set)
  await editor.expectWire(set, wait)
  await editor.expectWire(random, set, { field: 'Brightness' })
  await expect(editor.field(set, 'Target').locator('option:checked')).toHaveText('Cocoon 4')
  await expect(editor.field(set, 'Vary per Cocoon')).toBeChecked()
  await expect(editor.field(set, 'Over seconds')).toHaveValue('1.5')
  await expect(editor.field(set, 'Easing').locator('option:checked')).toHaveText('Ease out')
  await expect(editor.field(wait, 'Seconds')).toHaveValue('2.75')
  await expect(editor.field(random, 'Minimum')).toHaveValue('10')
  await expect(editor.field(random, 'Maximum')).toHaveValue('90')
  expect(await placesOf(editor)).toEqual(places)
}

test('Save, New, then Open brings back the Script', async ({ editor }) => {
  const places = await buildScript(editor)
  await editor.screenshot('built')

  const file = await editor.saveScript()
  expect(file).toMatchObject({
    format: 'mobile-script',
    version: 2,
    script: {
      nodes: [
        { id: 'n1', type: 'start' },
        {
          id: 'n2',
          type: 'setBrightness',
          fields: {
            target: { kind: 'cocoon', cocoonId: 'cocoon-4' },
            value: 33,
            perCocoon: true,
            duration: 1.5,
            easing: 'easeOut',
          },
        },
        { id: 'n3', type: 'wait', fields: { duration: 2.75 } },
        { id: 'n4', type: 'randomNumber', fields: { min: 10, max: 90 } },
      ],
      wires: [
        { from: { nodeId: 'n1', output: 'next' }, to: { nodeId: 'n2', input: 'in' } },
        { from: { nodeId: 'n2', output: 'next' }, to: { nodeId: 'n3', input: 'in' } },
        { from: { nodeId: 'n4', output: 'value' }, to: { nodeId: 'n2', input: 'value' } },
      ],
    },
  })
  const saved = file.script.nodes.map(({ position }) => ({ x: Math.round(position.x), y: Math.round(position.y) }))
  expect(saved).toEqual(places)

  await editor.newScript()
  await expect(editor.nodes).toHaveCount(1)
  await expect(editor.wires).toHaveCount(0)
  await editor.screenshot('new')

  await editor.openFile('mobile.script.json', file)
  await expectScript(editor, places)
  await editor.screenshot('opened')
  expect(await editor.saveScript()).toEqual(file)
})

test('A reload restores the autosaved Script', async ({ editor }) => {
  const places = await buildScript(editor)
  await editor.reload()
  await expectScript(editor, places)
  await editor.screenshot('reloaded')
  const { nodes } = (await editor.saveScript()).script
  expect(nodes.find((node) => node.type === 'setBrightness')?.fields).toMatchObject({ value: 33 })
})

test('Opening an Animation as a Script says why not and leaves the Script as it was', async ({ editor }) => {
  const places = await buildScript(editor)
  const before = await editor.saveScript()
  const animation = await editor.exportAnimation()

  await editor.openFile('animation.json', animation)
  await expect(editor.openFileError).toContainText('“animation.json” could not be opened.')
  await expect(editor.openFileError).toContainText('This is an exported Animation, not a Script.')
  await expect(editor.openFileError).toContainText('The current Script is unchanged.')
  await editor.screenshot('refused')
  await expectScript(editor, places)
  expect(await editor.saveScript()).toEqual(before)
})
