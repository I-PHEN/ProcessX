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
import { dailyQuestions, TOPICS, weekIndex, weekTopic } from '../src/lib/predict/schedule';
import { accuracyPct, scoreGuess, shareText, squares } from '../src/lib/predict/scoring';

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

function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

console.log('\nThe schedule');
await check('weeks start on Monday 2026-01-05 and topics rotate in order', () => {
  assert.equal(weekIndex('2026-01-05'), 0);
  assert.equal(weekIndex('2026-01-11'), 0);
  assert.equal(weekIndex('2026-01-12'), 1);
  for (let w = 0; w < 8; w += 1) assert.equal(weekTopic(addDays('2026-01-05', w * 7)), TOPICS[w % 4]);
});
await check('every day of the next 8 weeks has 3 questions on the week topic, from 3 different templates', () => {
  for (let d = 0; d < 56; d += 1) {
    const day = addDays('2026-12-14', d);
    const qs = dailyQuestions(day);
    assert.equal(qs.length, 3, day);
    assert.deepEqual(qs.map((q) => q.index), [0, 1, 2]);
    assert.equal(new Set(qs.map((q) => q.templateId)).size, 3, `${day}: repeated template`);
    for (const q of qs) {
      const t = PREDICT_BANK.find((x) => x.id === q.templateId)!;
      assert.equal(t.topic, weekTopic(day), `${day}: off-topic ${q.templateId}`);
      assert.ok(t.values.includes(q.value as never), `${day}: ${q.value} is not a variant of ${t.id}`);
    }
  }
});
await check('no question repeats within a week, and the same day always gives the same questions', () => {
  for (let w = 0; w < 8; w += 1) {
    const monday = addDays('2026-12-14', w * 7);
    const seen = new Set<string>();
    for (let d = 0; d < 7; d += 1) {
      for (const q of dailyQuestions(addDays(monday, d))) {
        const key = `${q.templateId}@${q.value}`;
        assert.ok(!seen.has(key), `${monday}: ${key} repeats`);
        seen.add(key);
      }
    }
  }
  assert.deepEqual(dailyQuestions('2026-12-17'), dailyQuestions('2026-12-17'));
});

console.log('\nScoring and sharing');
await check('bands are inclusive at the edges and symmetric', () => {
  const b = { green: 1, yellow: 2.5 };
  assert.equal(scoreGuess(b, 50, 50), 'green');
  assert.equal(scoreGuess(b, 51, 50), 'green');
  assert.equal(scoreGuess(b, 48, 50), 'yellow');
  assert.equal(scoreGuess(b, 52.5, 50), 'yellow');
  assert.equal(scoreGuess(b, 52.6, 50), 'red');
  assert.equal(scoreGuess(b, 47.4, 50), 'red');
});
await check('accuracy and the share text carry no answers', () => {
  assert.equal(accuracyPct(['green', 'yellow', 'red']), 50);
  assert.equal(accuracyPct(['green', 'green', 'green']), 100);
  assert.equal(squares(['green', 'yellow', 'red']), '🟩🟨🟥');
  const text = shareText('2026-12-17', ['green', 'yellow', 'red'], 'https://processx-six.vercel.app/predict');
  assert.equal(text, 'ProcessX Daily Predict · 17 Dec\n🟩🟨🟥\nhttps://processx-six.vercel.app/predict');
});

console.log(`\n${passed} daily predict checks passed.`);
