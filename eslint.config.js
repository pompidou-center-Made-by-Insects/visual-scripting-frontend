import parser from '@typescript-eslint/parser'
import { defineConfig } from 'eslint/config'
import globals from 'globals'

/**
 * Only the documented rule that the Script model stays pure: it imports
 * nothing of Rete, React or the editor, and uses nothing the browser provides.
 * See `docs/testing.md`. This is not a style guide.
 */

const pure = 'The Script model must not depend on Rete, React or the browser.'

export default defineConfig({
  files: ['src/script/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
  languageOptions: { parser },
  // A comment cannot switch the rule off.
  linterOptions: { noInlineConfig: true },
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          { regex: '^(rete|react|styled-components)([-/]|$)', message: pure },
          { regex: '^\\.\\.?/(.*/)?(editor|main)([./]|$)', message: pure },
        ],
      },
    ],
    // Everything browsers provide, including what Node.js provides too (timers, fetch, console).
    'no-restricted-globals': [
      'error',
      {
        globals: Object.keys(globals.browser).map((name) => ({ name, message: pure })),
        checkGlobalObject: true,
      },
    ],
    'no-restricted-syntax': [
      'error',
      {
        selector: 'ImportExpression, TSImportType',
        message: 'Import at the top of the file, where the import rule can check it.',
      },
    ],
  },
})
