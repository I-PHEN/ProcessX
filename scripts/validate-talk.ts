/**
 * Live talk: Gibbs hears when a student has finished, does not cut off someone who pauses to think,
 * and does not mistake a noisy room for a voice.
 *
 *   bun scripts/validate-talk.ts
 */
import assert from 'node:assert/strict';
import { SPEECH_END, SpeechEnd, type SpeechState } from '../src/lib/audio/speechEnd';

let passed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

/** Plays [loudness, ms] pieces at 50 ms steps; returns the final state and when it came. */
function hear(pieces: Array<[number, number]>): { state: SpeechState; atMs: number } {
  const ear = new SpeechEnd();
  let t = 0;
  let state: SpeechState = 'waiting';
  let n = 0;
  for (const [level, ms] of pieces) {
    for (const end = t + ms; t < end; t += 50) {
      n += 1;
      // A real voice rises and falls; so does the wobble of a room.
      state = ear.push(level * (0.75 + 0.5 * Math.abs(Math.sin(n * 0.9))), t);
      if (state === 'finished' || state === 'nothing') return { state, atMs: t };
    }
  }
  return { state, atMs: t };
}

const QUIET = 0.002;
const VOICE = 0.08;

console.log('Hearing the end of a question');
check('a question then silence ends about 1.3 s after the last word', () => {
  const r = hear([[QUIET, 600], [VOICE, 2000], [QUIET, 4000]]);
  assert.equal(r.state, 'finished');
  assert.ok(r.atMs >= 2600 + 1200 && r.atMs <= 2600 + 1600, `${r.atMs}`);
});
check('a one second pause to think does not cut them off', () => {
  const r = hear([[QUIET, 400], [VOICE, 900], [QUIET, 1000], [VOICE, 900], [QUIET, 3000]]);
  assert.equal(r.state, 'finished');
  assert.ok(r.atMs > 3200, `ended at ${r.atMs}`);
});
check('talking straight away works', () => {
  assert.equal(hear([[VOICE, 1500], [QUIET, 3000]]).state, 'finished');
});
check('a soft voice in a quiet room is heard', () => {
  assert.equal(hear([[0.001, 500], [0.02, 1500], [0.001, 3000]]).state, 'finished');
});
check('a steady fan is not a voice', () => {
  assert.equal(hear([[0.02, 12_000]]).state, 'nothing');
});
check('a voice over that fan is heard, and its end too', () => {
  assert.equal(hear([[0.015, 1500], [0.12, 1800], [0.015, 3000]]).state, 'finished');
});
check('a knock on the desk is not a question', () => {
  assert.equal(hear([[QUIET, 1000], [0.3, 100], [QUIET, 12_000]]).state, 'nothing');
});
check('saying nothing gives up after nine seconds', () => {
  const r = hear([[QUIET, 20_000]]);
  assert.deepEqual([r.state, r.atMs], ['nothing', SPEECH_END.idleMs]);
});
check('a speech without end is taken at 25 seconds', () => {
  const r = hear([[VOICE, 60_000]]);
  assert.deepEqual([r.state, r.atMs], ['finished', SPEECH_END.maxMs]);
});

console.log(`\n${passed} talk checks passed.`);
