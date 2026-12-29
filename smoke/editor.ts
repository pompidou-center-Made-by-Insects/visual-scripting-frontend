import { readFile } from 'node:fs/promises'
import { expect, test as base, type Locator, type Page, type TestInfo } from '@playwright/test'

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
    await use(new Editor(page, testInfo))
  },
})

/** The editor as the artist sees it: what is on the page, and what can be done to it. */
export class Editor {
  private screenshots = 0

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

  get exportButton(): Locator {
    return this.page.getByRole('button', { name: 'Export Animation' })
  }

  /** The Node with this title. Where there are several, narrow it with `.nth()`. */
  node(title: string): Locator {
    return this.nodes.filter({ has: this.page.getByTestId('title').and(this.page.getByText(title, { exact: true })) })
  }

  /** The box or list of a Node's field, by the label the artist reads. */
  field(node: Locator, label: string): Locator {
    return node
      .locator('.field')
      .filter({ has: this.page.getByText(label, { exact: true }) })
      .locator('input, select')
  }

  /** Adds a Node from the catalog. It lands near the middle of the canvas. */
  async addNode(label: string): Promise<void> {
    await this.page.locator('.catalog').getByRole('button', { name: label, exact: true }).click()
  }

  /** Drags a Node by its title until the title's middle is at this point of the canvas, in pixels from its top left. */
  async moveNode(node: Locator, to: Point): Promise<void> {
    const canvas = await boxOf(this.page.locator('.canvas'))
    await this.drag(node.getByTestId('title'), { x: canvas.x + to.x, y: canvas.y + to.y })
  }

  /** Drags a wire from the output of one Node to the input of another, and checks that it is drawn there. */
  async connect(from: Locator, to: Locator): Promise<void> {
    await this.drag(outputSocket(from), centreOf(await boxOf(inputSocket(to))))
    await this.expectWire(from, to)
  }

  /** Passes once some wire on the canvas is drawn from the output of one Node to the input of another. */
  async expectWire(from: Locator, to: Locator): Promise<void> {
    await expect(async () => {
      const start = centreOf(await boxOf(outputSocket(from)))
      const end = centreOf(await boxOf(inputSocket(to)))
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

  /** Presses Export and reads the Animation JSON the browser downloads. */
  async exportAnimation(): Promise<unknown> {
    const downloading = this.page.waitForEvent('download')
    await this.exportButton.click()
    const download = await downloading
    expect(download.suggestedFilename()).toBe('animation.json')
    return JSON.parse(await readFile(await download.path(), 'utf8'))
  }

  /** Saves a picture of the whole editor, for looking at: it is never compared with anything. */
  async screenshot(name: string): Promise<void> {
    this.screenshots += 1
    await this.page.screenshot({ path: this.testInfo.outputPath(`${this.screenshots}-${name}.png`) })
  }

  private async drag(from: Locator, to: Point): Promise<void> {
    await from.hover()
    await this.page.mouse.down()
    await this.page.mouse.move(to.x, to.y, { steps: 10 })
    await this.page.mouse.up()
  }
}

interface Point {
  x: number
  y: number
}

const outputSocket = (node: Locator) => node.getByTestId('output-next').getByTestId('output-socket')
const inputSocket = (node: Locator) => node.getByTestId('input-in').getByTestId('input-socket')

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
