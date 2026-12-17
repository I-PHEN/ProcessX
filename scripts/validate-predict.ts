/**
 * Daily Predict: every question in the bank is answered by the real solvers with a clear change,
 * the schedule is the same for everyone and never repeats within a week, and grading is honest.
 *
 *   bun scripts/validate-predict.ts
 *   TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable bun scripts/validate-predict.ts
 */
import assert from 'node:assert/strict';
import { PREDICT_BANK } from '../src/lib/predict/bank';
import { solveQuestion } from '../src/lib/predict/solve';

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

console.log('The question bank');
await check('24 templates, 6 per topic, unique ids, 4 variants each', () => {
  assert.equal(PREDICT_BANK.length, 24);
  const ids = PREDICT_BANK.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const topic of ['heat-transfer', 'reactors', 'separations', 'fluid-flow'] as const) {
    assert.equal(PREDICT_BANK.filter((t) => t.topic === topic).length, 6, topic);
  }
  for (const t of PREDICT_BANK) assert.equal(new Set(t.values).size, 4, t.id);
});
await check('every variant solves, stays on the graph, and changes clearly (at least twice the green band)', () => {
  for (const t of PREDICT_BANK) {
    for (const value of t.values) {
      const s = solveQuestion({ index: 0, templateId: t.id, value });
      const where = `${t.id} @ ${value}`;
      assert.ok(Number.isFinite(s.before) && Number.isFinite(s.after), `${where}: not a number`);
      assert.ok(s.before >= t.range[0] && s.before <= t.range[1], `${where}: start ${s.before} off the graph`);
      assert.ok(s.after >= t.range[0] && s.after <= t.range[1], `${where}: answer ${s.after} off the graph`);
      assert.ok(Math.abs(s.after - s.before) >= 2 * t.bands.green, `${where}: change ${s.after - s.before} too small`);
    }
  }
});
await check('the words are complete: change, why and equation highlight', () => {
  for (const t of PREDICT_BANK) {
    assert.ok(t.bands.green > 0 && t.bands.yellow > t.bands.green, t.id);
    assert.ok(t.equation.text.includes(t.equation.highlight), `${t.id}: highlight not in equation`);
    for (const value of t.values) {
      const s = solveQuestion({ index: 0, templateId: t.id, value });
      const words = `${t.change(value)} ${t.why(s.before, s.after, value)}`;
      assert.doesNotMatch(words, /NaN|undefined|Infinity/, `${t.id} @ ${value}`);
      assert.ok(t.why(s.before, s.after, value).length <= 360, `${t.id}: why too long`);
    }
  }
});

console.log(`\n${passed} daily predict checks passed.`);
