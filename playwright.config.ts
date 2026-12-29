import { defineConfig } from '@playwright/test'

/**
 * The smoke run: the built editor, driven in a real browser. See
 * `docs/testing.md`. `npm run smoke` builds the site first; this serves it.
 */

/** Not a port Vite uses, so a dev server or preview left running is never tested by mistake. */
const port = 14173
const url = `http://127.0.0.1:${port}/`

export default defineConfig({
  testDir: 'smoke',
  testMatch: '*.smoke.ts',
  // Each flow has a browser context, and so a new Script, of its own.
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  // Emptied at the start of every run. Each flow's screenshots have a folder in here.
  outputDir: 'smoke-results',
  use: {
    baseURL: url,
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `npm run preview -- --host 127.0.0.1 --port ${port} --strictPort`,
    url,
    reuseExistingServer: false,
  },
})
