import { expect, test } from './editor'

// Too short for the right-hand column, and for the catalog.
test.use({ viewport: { width: 1280, height: 720 } })

test('In a short window the panels scroll and the page stays still', async ({ editor }) => {
  // All of the panel, give or take the part of a pixel its height can end on.
  const whole = { ratio: 0.99 }
  await expect(editor.problemsList).not.toBeInViewport(whole)

  await editor.scrollDownOver('Nodes')
  await expect(editor.catalogEnd).toBeInViewport({ ratio: 1 })
  // Again, now that the catalog is at its end.
  await editor.scrollDownOver('Nodes')
  await editor.expectPageStill()
  await editor.screenshot('catalog-at-its-end')

  await editor.scrollDownOver('Loop Length')
  await expect(editor.problemsList).toBeInViewport(whole)
  await editor.expectPageStill()
  await editor.screenshot('right-column-at-its-end')
})
