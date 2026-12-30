import { expect, it } from 'vitest'
import { failureText, fuzz } from './comparison'

/**
 * `npm test` runs a short, fixed budget. `npm run fuzz` is the hunt: many more
 * Scripts, from a new seed every time. Its environment variables `FUZZ_SEED`,
 * `FUZZ_SCRIPTS` and `FUZZ_PLAYS` choose others, such as a failure's own seed.
 */
const hunting = import.meta.env.MODE === 'hunt'
const setting = (name: string, otherwise: number) => Number(import.meta.env[name] ?? otherwise)
const run = hunting
  ? {
      seed: setting('FUZZ_SEED', Date.now() % 1_000_000_000),
      scripts: setting('FUZZ_SCRIPTS', 100_000),
      plays: setting('FUZZ_PLAYS', 40),
    }
  : { seed: 1, scripts: 1500, plays: 20 }

it('plays random Scripts and sees nothing the Analyser said could not happen', { timeout: 3_600_000 }, () => {
  const result = fuzz(run)
  if (hunting) {
    const { generated, accepted, completedWaitForAll } = result
    console.log(
      `Seeds ${run.seed} to ${run.seed + run.scripts - 1}: ${generated} Scripts generated, ${accepted} accepted, ${completedWaitForAll} of them completing a Wait for All with several wires.`,
    )
  }
  if (result.failures.length > 0) expect.fail(failureText(result))

  // A fuzz that hardly plays anything proves nothing.
  if (!hunting) {
    expect(result.accepted).toBeGreaterThan(run.scripts / 2)
    expect(result.completedWaitForAll).toBeGreaterThan(run.scripts / 10)
  }
})
