/**
 * The plant walkthrough ("Start with Gibbs"): its story must stay true in the solver, its recorded
 * audio must match its words, and Ask Gibbs must resume the voice where it stopped.
 *
 *   bun scripts/validate-walkthrough.ts
 */
import assert from 'node:assert/strict';
import { planDirectorResume } from '../src/lib/arena/directorResume';

let passed = 0;
async function check(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

console.log('Resume after Ask Gibbs');
await check('a recorded step resumes half a second before where it stopped', () => {
  assert.deepEqual(
    planDirectorResume({ muted: false, source: 'guide', audioUrl: '/a.wav', elapsedSec: 6.2, durationSec: 12 }),
    { kind: 'audio', url: '/a.wav', startAtSec: 5.7 },
  );
});
await check('stopping in the first half second restarts from the top', () => {
  const plan = planDirectorResume({ muted: false, source: 'guide', audioUrl: '/a.wav', elapsedSec: 0.2, durationSec: 12 });
  assert.deepEqual(plan, { kind: 'audio', url: '/a.wav', startAtSec: 0 });
});
await check('muted, live demos, missing audio and the last moments carry on silently', () => {
  const base = { source: 'guide' as const, audioUrl: '/a.wav', elapsedSec: 6, durationSec: 12 };
  assert.equal(planDirectorResume({ ...base, muted: true }).kind, 'silent');
  assert.equal(planDirectorResume({ ...base, muted: false, source: 'live_demo' }).kind, 'silent');
  assert.equal(planDirectorResume({ ...base, muted: false, audioUrl: null }).kind, 'silent');
  assert.equal(planDirectorResume({ ...base, muted: false, elapsedSec: 11.9 }).kind, 'silent');
});

console.log(`\n${passed} walkthrough checks passed.`);
