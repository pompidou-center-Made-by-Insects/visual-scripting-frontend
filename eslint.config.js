import parser from '@typescript-eslint/parser'
import { defineConfig } from 'eslint/config'
import globals from 'globals'

/**
 * Only the documented rules about what may depend on what: the Script model
 * stays pure, and the fuzz's simulator stays apart from both the editor and
 * the Analyser. See `docs/testing.md`. This is not a style guide.
 */

const pure = 'The Script model must not depend on Rete, React or the browser.'
const testOnly = 'The fuzz is test code: only the tests of the Analyser may import it (ADR 3).'
const independent = 'The simulator must share nothing with the Analyser but the shape of an Animation.'

const code = '*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'
const theFuzz = { regex: '(^|/)fuzz(/|$)', message: testOnly }

export default defineConfig([
  {
    files: [`src/**/${code}`],
    languageOptions: { parser },
    // A comment cannot switch a rule off.
    linterOptions: { noInlineConfig: true },
  },
  {
    files: [`src/script/**/${code}`],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { regex: '^(rete|react|styled-components)([-/]|$)', message: pure },
            { regex: '(^|/)\\.\\./(.*/)?(editor|main)([./]|$)', message: pure },
            theFuzz,
          ],
        },
      ],
      // Everything browsers provide, including what Node.js provides too (timers, fetch, console), and
      // the ways around naming it: the global object itself, and `require`.
      'no-restricted-globals': [
        'error',
        ...[...Object.keys(globals.browser), 'globalThis', 'global', 'require'].map((name) => ({ name, message: pure })),
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ImportExpression, TSImportType, TSExternalModuleReference',
          message: 'Import at the top of the file, where the import rule can check it.',
        },
        // JSX uses React without importing it.
        { selector: 'JSXElement, JSXFragment', message: pure },
      ],
    },
  },
  {
    files: [`src/**/${code}`],
    ignores: ['src/script/**', 'src/analyser/fuzz/**', 'src/analyser/**/*.test.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [theFuzz] }],
      'no-restricted-syntax': ['error', { selector: 'ImportExpression[source.value=/fuzz/]', message: testOnly }],
    },
  },
  {
    files: ['src/analyser/fuzz/simulator.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ regex: '^(?!\\.\\./animation$|\\./random$)', message: independent }] },
      ],
    },
  },
])
