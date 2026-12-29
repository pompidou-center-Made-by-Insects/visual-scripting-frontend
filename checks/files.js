/**
 * The mechanical rules a linter cannot see: where test files live, and the
 * word the glossary avoids for the Mobile. Run by `npm run rules`; described
 * in `docs/testing.md`.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

/** Every file of the repo as it is on disk, new files included, except those git ignores. */
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
  .split('\0')
  .filter((file) => file !== '' && existsSync(file))

const isNamedAsTestFile = (file) =>
  /\.(test|spec|smoke)\.[cm]?[jt]sx?$/.test(file) || /(^|\/)__tests__\//.test(file)

/** Catches a test file whatever its name. The smoke run's helpers and config use Playwright and are not test files. */
const usesTestRunner = (file) =>
  /\.[cm]?[jt]sx?$/.test(file) &&
  !/^(smoke\/|playwright\.config\.ts$)/.test(file) &&
  /(from|import|require\()\s*['"](vitest|@playwright\/test|node:test)['"]/.test(readFileSync(file, 'utf8'))

/** The smoke run's `test`, which its flows import, only runs in a flow. */
const usesSmokeTest = (file) =>
  /\.[cm]?[jt]sx?$/.test(file) &&
  !file.startsWith('smoke/') &&
  /(from|import|require\()\s*['"][^'"]*smoke\/editor(\.[jt]s)?['"]/.test(readFileSync(file, 'utf8'))

/** Playwright only runs `*.smoke.ts`, so a flow under any other name would be skipped without a word. */
const isStrayInSmoke = (file) => file.startsWith('smoke/') && file !== 'smoke/editor.ts'

/** What `npm test` and `npm run smoke` pick up, within the places tests are allowed. */
const isAllowedTestFile = (file) =>
  /^src\/(script|analyser)\/.*\.test\.ts$/.test(file) || /^smoke\/.*\.smoke\.ts$/.test(file)

/** Matches the word on its own or as a word of an identifier, but not inside another word ("piecewise"). */
const avoidedWord = /(?<![A-Za-z])pieces?(?![a-z])|Pieces?(?![a-z])|(?<![A-Za-z])PIECES?(?![A-Za-z])/

/** The ADRs are recorded decisions, the lockfile is generated, and this file has to name the word. */
const mayUseAvoidedWord = (file) =>
  file.startsWith('docs/adr/') || file === 'package-lock.json' || file === 'checks/files.js'

const failures = []

for (const file of files.filter((file) => !isAllowedTestFile(file))) {
  if (isStrayInSmoke(file)) {
    failures.push(`${file}: the smoke run only runs smoke/*.smoke.ts, so this would never run (docs/testing.md)`)
  } else if (isNamedAsTestFile(file) || usesTestRunner(file) || usesSmokeTest(file)) {
    failures.push(`${file}: a test file outside the places the testing rule allows (docs/testing.md)`)
  }
}

for (const file of files.filter((file) => !mayUseAvoidedWord(file))) {
  const report = (where) => failures.push(`${where}: "piece" is a word GLOSSARY.md avoids; say "Mobile"`)
  if (avoidedWord.test(file)) report(file)
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, index) => {
      const isGlossaryAvoidEntry = file === 'GLOSSARY.md' && line.startsWith('_Avoid_:')
      if (avoidedWord.test(line) && !isGlossaryAvoidEntry) report(`${file}:${index + 1}`)
    })
}

if (failures.length > 0) {
  console.error(failures.join('\n'))
  process.exitCode = 1
}
