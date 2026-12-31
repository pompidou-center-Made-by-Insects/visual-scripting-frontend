import { readFile } from 'node:fs/promises'
import { expect, test as base, type Locator, type Page, type TestInfo } from '@playwright/test'
import type { ScriptFile } from '../src/script'

export { expect }

/**
 * What every flow starts from: `editor`, the built editor open on a new
 * Script, driven the way an artist would. A flow fails if the page logs an
 * error or throws, whatever else it asserts.
 */
export const test = base.extend<{ editor: Editor }>({
  page: async ({ page }, use) => {
    const errors: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`logged: ${message.text()} (${message.location().url})`)
    })
    page.on('pageerror', (error) => errors.push(`thrown: ${error.stack ?? error.message}`))
    await use(page)
    expect(errors, 'the page logged errors or threw').toEqual([])
  },
  editor: async ({ page }, use, testInfo) => {
    await page.goto('/')
    const editor = new Editor(page, testInfo)
    await expect(editor.nodes, 'the editor opens on a new Script').toHaveCount(1)
    await use(editor)
  },
})

/** The editor as the artist sees it: what is on the page, and what can be done to it. */
export class Editor {
  private screenshots = 0
  private added = 0

  constructor(
    private readonly page: Page,
    private readonly testInfo: TestInfo,
  ) {}

  /** The Nodes on the canvas. */
  get nodes(): Locator {
    return this.page.getByTestId('node')
  }

  /** The wires on the canvas. */
  get wires(): Locator {
    return this.page.getByTestId('connection')
  }

  /** The problems list, whatever it says: assert on its text, so that a missing list fails. */
  get problemsList(): Locator {
    return this.page.locator('.problems')
  }

  /** The last thing in the catalog. */
  get catalogHint(): Locator {
    return this.page.locator('.catalog .hint')
  }

  get exportButton(): Locator {
    return this.page.getByRole('button', { name: 'Export Animation' })
  }

  /** The message shown when a file cannot be opened. */
  get openFileError(): Locator {
    return this.page.getByRole('alert')
  }

  get minimap(): Locator {
    return this.page.getByTestId('minimap')
  }

  /** The Nodes as the minimap draws them. */
  get minimapNodes(): Locator {
    return this.minimap.getByTestId('minimap-node')
  }

  /**
   * The Node with this title. Where there are several, use what `addNode`
   * returned: a Node moves to the end of the page when it is picked, so
   * `.nth()` does not stay on the same one.
   */
  node(title: string): Locator {
    return this.nodes.filter({ has: this.page.getByTestId('title').and(this.page.getByText(title, { exact: true })) })
  }

  /** The box or list of a Node's field, or of an option's weight, by the label the artist reads. */
  field(node: Locator, label: string): Locator {
    return node
      .locator('.field-label, .option-name')
      .and(this.page.getByText(label, { exact: true }))
      .locator('xpath=..')
      .locator('input, select')
  }

  /** A figure of the Loop Length or the board budget, by the label the artist reads. */
  figure(label: string): Locator {
    return this.page
      .locator('.sidebar dt')
      .and(this.page.getByText(label, { exact: true }))
      .locator('xpath=following-sibling::dd[1]')
  }

  /**
   * Adds a Node from the catalog. It lands near the middle of the canvas, over
   * the last one added, so say where to move it (see `moveNode`) if there will
   * be others. Returns that Node, whatever its title and however many share it.
   */
  async addNode(label: string, to?: Point): Promise<Locator> {
    const before = await this.nodes.count()
    await this.page.locator('.catalog').getByRole('button', { name: label, exact: true }).click()
    await expect(this.nodes).toHaveCount(before + 1)
    // The newest Node is the last on the page. Its place there changes, so it is tagged to be found again.
    this.added += 1
    const tag = `added-${this.added}`
    await this.nodes.last().evaluate((element, value) => element.parentElement!.setAttribute('data-smoke', value), tag)
    const node = this.page.locator(`[data-smoke="${tag}"]`).getByTestId('node')
    await expect(node.getByTestId('title')).toHaveText(label)
    if (to) await this.moveNode(node, to)
    return node
  }

  /** Drags a Node by its title until the title's middle is at this point of the canvas, in pixels from its top left. */
  async moveNode(node: Locator, to: Point): Promise<void> {
    const canvas = await boxOf(this.page.locator('.canvas'))
    await this.drag(node.getByTestId('title'), { x: canvas.x + to.x, y: canvas.y + to.y })
  }

  /** Drags as `moveNode` does with Ctrl held, which moves every selected Node with it. */
  async moveSelection(node: Locator, to: Point): Promise<void> {
    await this.page.keyboard.down('Control')
    await this.moveNode(node, to)
    await this.page.keyboard.up('Control')
  }

  /** Where the top left of a Node is on the canvas, in whole pixels. */
  async placeOf(node: Locator): Promise<Point> {
    const canvas = await boxOf(this.page.locator('.canvas'))
    const box = await boxOf(node)
    return { x: Math.round(box.x - canvas.x), y: Math.round(box.y - canvas.y) }
  }

  /** Passes if no two Nodes on the canvas overlap. */
  async expectApart(): Promise<void> {
    const boxes = await Promise.all((await this.nodes.all()).map(boxOf))
    const overlapping = boxes.flatMap((a, i) =>
      boxes
        .slice(i + 1)
        .filter((b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height)
        .map((b) => [a, b]),
    )
    expect(overlapping, 'Nodes that overlap').toEqual([])
  }

  /** Selects Nodes together, as Ctrl+click does. */
  async select(...nodes: Locator[]): Promise<void> {
    for (const node of nodes) await node.getByTestId('title').click({ modifiers: ['Control'] })
  }

  /** The Section with this name, open or folded. */
  section(name: string): Locator {
    return this.page.getByRole('group', { name, exact: true }).and(this.page.locator('.section'))
  }

  /** All Sections in sight. */
  get sections(): Locator {
    return this.page.locator('.section')
  }

  /** Types the name of the Section that is waiting for one. */
  async typeSectionName(name: string): Promise<void> {
    const box = this.page.getByRole('textbox', { name: 'Section name' })
    await expect(box).toBeFocused()
    await box.pressSequentially(name)
    await box.press('Enter')
    await expect(this.section(name)).toBeVisible()
  }

  /** Double-clicks a Section on its bar, or on its name. */
  async doubleClickSection(name: string, on: 'bar' | 'name'): Promise<void> {
    const section = this.section(name)
    if (on === 'name') return section.locator('.section-name').dblclick()
    await section.locator('.section-bar').dblclick({ position: barSpot })
  }

  /** Right-clicks a Section on its bar. */
  async rightClickSection(name: string): Promise<void> {
    await this.section(name).locator('.section-bar').click({ button: 'right', position: barSpot })
    await expect(this.menu).toBeVisible()
  }

  /**
   * Drags a Section by this much: by its bar, by the inside of its left edge
   * (only while it is selected), or by its right edge or a corner, which
   * resizes it. `during` runs before it is let go.
   */
  async dragSection(
    name: string,
    grip: 'bar' | 'inside the left edge' | 'right edge' | 'bottom right corner',
    by: Point,
    during?: () => Promise<void>,
  ): Promise<void> {
    const { x, y, width, height } = await boxOf(this.section(name))
    const from = {
      bar: { x: x + barSpot.x, y: y + barSpot.y },
      // Low down, clear of any wire that crosses the edge: a wire is in front.
      'inside the left edge': { x: x + 10, y: y + height - 30 },
      'right edge': { x: x + width - 1, y: y + height / 2 },
      'bottom right corner': { x: x + width - 1, y: y + height - 1 },
    }[grip]
    await this.page.mouse.move(from.x, from.y)
    await this.page.mouse.down()
    await this.page.mouse.move(from.x + by.x, from.y + by.y, { steps: 10 })
    await during?.()
    await this.page.mouse.up()
  }

  /** Drags a Node by its title until it is at this point of the canvas, as `moveNode` does. `during` runs before it is let go. */
  async dragNode(node: Locator, to: Point, during: () => Promise<void>): Promise<void> {
    const canvas = await boxOf(this.page.locator('.canvas'))
    await this.dragTo(node.getByTestId('title'), { x: canvas.x + to.x, y: canvas.y + to.y })
    await during()
    await this.page.mouse.up()
  }

  /** Whether a Node lights up as about to join a Section. */
  async expectJoining(node: Locator): Promise<void> {
    await expect(node.locator('xpath=ancestor::*[@data-joining]')).toHaveCount(1)
  }

  /** Presses keys wherever the focus is, such as `Control+z`. */
  async press(keys: string): Promise<void> {
    await this.page.keyboard.press(keys)
  }

  /** The context menu, without its submenus. */
  get menu(): Locator {
    return this.page.getByRole('menu', { name: 'Canvas menu' })
  }

  /** What can be chosen in the context menu, or in the submenu with this name. */
  menuItems(submenu?: string): Locator {
    const menu = submenu === undefined ? this.menu : this.page.getByRole('menu', { name: submenu, exact: true })
    return menu.locator(':scope > button')
  }

  /** Why the item of the context menu that is pointed at, or has the focus, is greyed out. */
  get reason(): Locator {
    return this.page.getByRole('tooltip')
  }

  /** Right-clicks a Node by its title, or a point of the canvas in pixels from its top left. */
  async rightClick(on: Locator | Point): Promise<void> {
    if ('x' in on) await this.page.locator('.canvas').click({ button: 'right', position: on })
    else await on.getByTestId('title').click({ button: 'right' })
    await expect(this.menu).toBeVisible()
  }

  /** Right-clicks the only wire on the canvas. */
  async rightClickWire(): Promise<void> {
    await this.wires.locator('path').click({ button: 'right' })
    await expect(this.menu).toBeVisible()
  }

  /** Clicks a wire in its middle, by the order the wires were drawn in, from 0. It is then the one selected. */
  async clickWire(index: number): Promise<void> {
    await this.wires.locator('path').nth(index).click()
    await expect(this.page.locator('[data-wire-selected]')).toHaveCount(1)
  }

  /** Right-clicks something that leaves the browser to show its own menu, and checks that ours does not open. */
  async expectNoMenuOn(place: Locator): Promise<void> {
    await place.click({ button: 'right' })
    await expect(this.menu).toHaveCount(0)
  }

  /** Right-clicks the canvas this many pixels in from its right (or left) and bottom (or top) edges. */
  async rightClickCorner(side: 'left' | 'right', end: 'top' | 'bottom', inset: number): Promise<void> {
    const { width, height } = await boxOf(this.page.locator('.canvas'))
    await this.rightClick({ x: side === 'left' ? inset : width - inset, y: end === 'top' ? inset : height - inset })
  }

  /** Points at a category of the context menu, which opens its submenu. */
  async openSubmenu(label: string): Promise<void> {
    await this.menuItems().filter({ hasText: label }).hover()
    await expect(this.menuItems(label).first()).toBeVisible()
  }

  /** Passes if the context menu, and the submenu open from it, are wholly within the window. */
  async expectMenusInWindow(): Promise<void> {
    for (const menu of await this.page.getByRole('menu').all()) await expect(menu).toBeInViewport({ ratio: 1 })
  }

  /** Turns the mouse wheel far down over the middle of the panel with this heading. */
  async scrollDownOver(heading: string): Promise<void> {
    const panel = this.page.locator('aside').filter({ has: this.page.getByRole('heading', { name: heading, exact: true }) })
    const { x, y, width, height } = await boxOf(panel)
    // Chromium keeps the wheel on what it last scrolled until the pointer moves, so the pointer leaves and comes back.
    await this.page.mouse.move(0, 0)
    await this.page.mouse.move(x + width / 2, y + height / 2)
    await this.page.mouse.wheel(0, 5000)
    // What the wheel scrolls has moved once the next frames are drawn.
    await this.page.evaluate(
      () => new Promise<void>((drawn) => requestAnimationFrame(() => requestAnimationFrame(() => drawn()))),
    )
  }

  /** Passes if the page itself has not scrolled: the toolbar is still at the top of the window. */
  async expectPageStill(): Promise<void> {
    expect((await boxOf(this.page.locator('.toolbar'))).y, 'where the toolbar is').toBe(0)
  }

  /** Turns the mouse wheel over a point of the canvas, which zooms it. */
  async zoom(at: Point): Promise<void> {
    const canvas = await boxOf(this.page.locator('.canvas'))
    await this.page.mouse.move(canvas.x + at.x, canvas.y + at.y)
    await this.page.mouse.wheel(0, 100)
  }

  /** Drags the canvas itself from one point of it to another. */
  async pan(from: Point, to: Point): Promise<void> {
    const canvas = await boxOf(this.page.locator('.canvas'))
    await this.page.mouse.move(canvas.x + from.x, canvas.y + from.y)
    await this.page.mouse.down()
    await this.page.mouse.move(canvas.x + to.x, canvas.y + to.y, { steps: 5 })
    await this.page.mouse.up()
  }

  /** Clicks an output without dragging, after which a wire follows the pointer. */
  async clickOutput(node: Locator): Promise<void> {
    await this.outputSocket(node, {}).click()
  }

  /** Clicks a point of the canvas, in pixels from its top left. */
  async clickCanvas(at: Point): Promise<void> {
    await this.page.locator('.canvas').click({ position: at })
  }

  /** Chooses from the context menu that is open: an item, or a submenu and an item in it. */
  async choose(label: string, inSubmenu?: string): Promise<void> {
    await this.menuItems().filter({ hasText: label }).hover()
    if (inSubmenu === undefined) await this.menuItems().filter({ hasText: label }).click()
    else await this.menuItems(label).and(this.page.getByText(inSubmenu, { exact: true })).click()
    await expect(this.menu).toHaveCount(0)
  }

  /** Drags a new wire from an output, or backwards from an input, and lets it go at a point of the canvas. */
  async dropWire(node: Locator, side: 'output' | 'input', at: Point, ends: WireEnds = {}): Promise<void> {
    const canvas = await boxOf(this.page.locator('.canvas'))
    const socket = side === 'output' ? this.outputSocket(node, ends) : this.inputSocket(node, ends)
    await this.drag(socket, { x: canvas.x + at.x, y: canvas.y + at.y })
  }

  /** Drags a wire from one Node to another, and checks that it is drawn there. */
  async connect(from: Locator, to: Locator, ends: WireEnds = {}): Promise<void> {
    await this.drag(this.outputSocket(from, ends), centreOf(await boxOf(this.inputSocket(to, ends))))
    await this.expectWire(from, to, ends)
  }

  /**
   * Drags a wire as `connect` does, checks that it reached the other socket,
   * and drops it there, where the editor must refuse it. A wire could still
   * appear a moment later, so count the wires again after the next step.
   */
  async expectRefused(from: Locator, to: Locator, ends: WireEnds = {}): Promise<void> {
    const before = await this.wires.count()
    await this.dragTo(this.outputSocket(from, ends), centreOf(await boxOf(this.inputSocket(to, ends))))
    await expect(this.wires, 'a wire follows the pointer').toHaveCount(before + 1)
    await this.expectWire(from, to, ends)
    await this.page.mouse.up()
    await expect(this.wires, 'the wire is refused').toHaveCount(before)
  }

  /** Passes once some wire on the canvas is drawn between these two sockets. */
  async expectWire(from: Locator, to: Locator, ends: WireEnds = {}): Promise<void> {
    await expect(async () => {
      const start = centreOf(await boxOf(this.outputSocket(from, ends)))
      const end = centreOf(await boxOf(this.inputSocket(to, ends)))
      const wires = await this.wires.locator('path').evaluateAll((paths) =>
        paths.map((element) => {
          const path = element as SVGPathElement
          const onScreen = (length: number) => {
            const { x, y } = path.getPointAtLength(length).matrixTransform(path.getScreenCTM()!)
            return { x, y }
          }
          return { start: onScreen(0), end: onScreen(path.getTotalLength()) }
        }),
      )
      expect(
        wires.some((wire) => isNear(wire.start, start) && isNear(wire.end, end)),
        `a wire is drawn from ${JSON.stringify(start)} to ${JSON.stringify(end)}; there are ${JSON.stringify(wires)}`,
      ).toBe(true)
    }).toPass({ timeout: 5000 })
  }

  /** Replaces what a number field holds by typing, one key at a time. */
  async typeNumber(node: Locator, label: string, text: string): Promise<void> {
    const field = this.field(node, label)
    await field.selectText()
    await field.pressSequentially(text)
    await expect(field).toHaveValue(text)
  }

  /** Empties a number field with the Delete key. */
  async emptyField(node: Locator, label: string): Promise<void> {
    const field = this.field(node, label)
    await field.selectText()
    await field.press('Delete')
    await expect(field).toHaveValue('')
  }

  /** One of an Effect's lists of places, by its label: only needed for an Effect with several. */
  placesField(node: Locator, label: string): Locator {
    return node.getByRole('group', { name: label, exact: true })
  }

  /** The lists of an Effect's places, in order. Given one of its fields, only those in it. */
  places(node: Locator): Locator {
    return node.getByRole('combobox', { name: /^Place \d+$/ })
  }

  /** Presses one of the buttons beside a place of an Effect, by the place's number. */
  async changePlace(node: Locator, number: number, change: 'up' | 'down' | 'remove'): Promise<void> {
    const name = change === 'remove' ? `Remove place ${number}` : `Move place ${number} ${change}`
    await node.getByRole('button', { name, exact: true }).click()
  }

  /** Adds a place to the end of an Effect's list. */
  async addPlace(node: Locator): Promise<void> {
    await node.getByRole('button', { name: '+ Place' }).click()
  }

  /** Adds an option to a Random Choice, which gives it one more output. */
  async addOption(node: Locator): Promise<void> {
    await node.getByRole('button', { name: '+ Option' }).click()
  }

  /** Passes once a Node is outlined on the canvas as having an error or a warning, or neither. */
  async expectMark(node: Locator, mark: 'error' | 'warning' | 'none'): Promise<void> {
    // An error is a solid outline and a warning a dashed one, so they differ by more than colour.
    await expect(node).toHaveCSS('outline-style', { error: 'solid', warning: 'dashed', none: 'none' }[mark])
  }

  /** The box in the Mobile Setup that holds the name of a Cocoon, by its number. */
  cocoonName(number: number): Locator {
    return this.page.getByRole('textbox', { name: `Name of Cocoon ${number}`, exact: true })
  }

  /** The box in the Mobile Setup ticked while a Branch, by its number, holds the Cocoon with this name. */
  branchHolds(branch: number, cocoon: string): Locator {
    return this.page
      .locator('.mobile-setup-branch')
      .filter({ has: this.page.getByRole('textbox', { name: `Name of Branch ${branch}`, exact: true }) })
      .getByRole('checkbox', { name: cocoon, exact: true })
  }

  /** Replaces the name of a Cocoon, by its number, by typing. */
  async renameCocoon(number: number, name: string): Promise<void> {
    const box = this.cocoonName(number)
    await box.selectText()
    await box.pressSequentially(name)
    await expect(box).toHaveValue(name)
  }

  async removeLastCocoon(): Promise<void> {
    await this.page.getByRole('button', { name: 'Remove the last Cocoon' }).click()
  }

  /** Does something that makes the editor ask the artist, answers OK or Cancel, and returns what it asked. */
  async answering(answer: 'OK' | 'Cancel', action: () => Promise<void>): Promise<string> {
    // The page stands still until the question is answered, so it is answered while the action waits.
    const asked = this.page.waitForEvent('dialog').then(async (dialog) => {
      if (answer === 'OK') await dialog.accept()
      else await dialog.dismiss()
      return dialog.message()
    })
    await action()
    return asked
  }

  async newScript(): Promise<void> {
    await this.page.getByRole('button', { name: 'New', exact: true }).click()
  }

  /** Presses Save Script and reads the Script file the browser downloads. */
  async saveScript(): Promise<ScriptFile> {
    const file = await this.download(this.page.getByRole('button', { name: 'Save Script' }), 'mobile.script.json')
    return file as ScriptFile
  }

  /** Presses Open and picks a JSON file with this name and content. */
  async openFile(name: string, content: unknown): Promise<void> {
    const choosing = this.page.waitForEvent('filechooser')
    await this.page.getByRole('button', { name: 'Open…' }).click()
    const chooser = await choosing
    await chooser.setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(content)) })
  }

  /** Reloads the page, as when the artist closes the editor and comes back to it. */
  async reload(): Promise<void> {
    await this.page.reload()
  }

  /** Presses Export and reads the Animation JSON the browser downloads. */
  async exportAnimation(): Promise<unknown> {
    return this.download(this.exportButton, 'animation.json')
  }

  /** Saves a picture of the whole editor, for looking at: it is never compared with anything. */
  async screenshot(name: string): Promise<void> {
    this.screenshots += 1
    await this.page.screenshot({ path: this.testInfo.outputPath(`${this.screenshots}-${name}.png`) })
  }

  private async download(button: Locator, filename: string): Promise<unknown> {
    const downloading = this.page.waitForEvent('download')
    await button.click()
    const download = await downloading
    expect(download.suggestedFilename()).toBe(filename)
    return JSON.parse(await readFile(await download.path(), 'utf8'))
  }

  private async drag(from: Locator, to: Point): Promise<void> {
    await this.dragTo(from, to)
    await this.page.mouse.up()
  }

  /** Drags without letting go. */
  private async dragTo(from: Locator, to: Point): Promise<void> {
    await from.hover()
    await this.page.mouse.down()
    await this.page.mouse.move(to.x, to.y, { steps: 10 })
  }

  private outputSocket(node: Locator, { output }: WireEnds): Locator {
    const sockets = node.getByTestId('output-socket')
    if (output === undefined) return sockets
    return node
      .getByTestId(/^output-/)
      .filter({ has: this.page.getByTestId('output-title').and(this.page.getByText(output, { exact: true })) })
      .getByTestId('output-socket')
  }

  private inputSocket(node: Locator, { field }: WireEnds): Locator {
    if (field === undefined) return node.getByTestId('input-in').getByTestId('input-socket')
    return node
      .getByTestId(/^input-/)
      .filter({ has: this.page.locator('.field-label').and(this.page.getByText(field, { exact: true })) })
      .getByTestId('input-socket')
  }
}

interface Point {
  x: number
  y: number
}

/** Which sockets a wire joins, by the labels the artist reads. */
interface WireEnds {
  /** The output it leaves by. Needed only on a Node with several. */
  output?: string
  /** The field a data wire goes into. Left out, the wire goes to where a Path arrives. */
  field?: string
}

/** A spot of a Section's bar past any name these flows give, and within even a folded box. */
const barSpot = { x: 190, y: 15 }

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  if (!box) throw new Error(`${locator} is not on the page`)
  return box
}

const centreOf = (box: { x: number; y: number; width: number; height: number }): Point => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
})

/** A wire is drawn to a little beside the middle of its socket, never as far as another socket. */
const isNear = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 20
