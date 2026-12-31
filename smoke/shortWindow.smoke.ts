import { expect, test } from './editor'

// Too short for the right-hand column, and for the catalog.
test.use({ viewport: { width: 1280, height: 720 } })

test('In a short window the panels scroll and the page stays still', async ({ editor }) => {
  const lastLine = editor.problemsList.getByText('No problems. The Script is ready to export.')
  await expect(lastLine).not.toBeInViewport()

  await editor.scrollDownOver('Nodes')
  await expect(editor.catalogHint).toBeInViewport({ ratio: 1 })
  // Again, now that the catalog is at its end.
  await editor.scrollDownOver('Nodes')
  await editor.expectPageStill()
  await editor.screenshot('catalog-at-its-end')

  await editor.scrollDownOver('Loop Length')
  await expect(lastLine).toBeInViewport({ ratio: 1 })
  await editor.expectPageStill()
  await editor.screenshot('right-column-at-its-end')
})
