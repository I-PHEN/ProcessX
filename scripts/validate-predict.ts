/**
 * Daily Predict: every question in the bank is answered by the real solvers with a clear change,
 * the schedule is the same for everyone and never repeats within a week, and grading is honest.
 *
 *   bun scripts/validate-predict.ts
 *   TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable bun scripts/validate-predict.ts
 */
import assert from 'node:assert/strict';
import { PREDICT_BANK } from '../src/lib/predict/bank';
import { gradeSubmission, solveQuestion } from '../src/lib/predict/solve';
import { dailyQuestions, TOPICS, weekIndex, weekTopic } from '../src/lib/predict/schedule';
import { parseRecord } from '../src/lib/predict/store';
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
// Golden days. The schedule is derived from the bank's order and ids, so reordering, renaming,
// adding or removing a template changes every past and future day's questions (and the grading
// of yesterday's submissions). If this check fails, that change must be deliberate.
await check('golden days: the schedule for four fixed dates is unchanged', () => {
  const golden: Record<string, Array<{ index: number; templateId: string; value: number }>> = {
    '2026-12-14': [
      { index: 0, templateId: 'r_feed_flow_conv', value: 0.9 },
      { index: 1, templateId: 'r_fouling_T', value: 4 },
      { index: 2, templateId: 'r_feed_conc_T', value: 0.9 },
    ],
    '2026-12-17': [
      { index: 0, templateId: 'r_feed_temp_conv', value: 10 },
      { index: 1, templateId: 'r_rpm_T', value: 1.5 },
      { index: 2, templateId: 'r_feed_flow_T', value: 1.3 },
    ],
    '2026-12-21': [
      { index: 0, templateId: 't_dfrac_xd', value: 0.85 },
      { index: 1, templateId: 't_boilup_flood', value: 0.8 },
      { index: 2, templateId: 't_ptop_flood', value: 1.1 },
    ],
    '2026-12-28': [
      { index: 0, templateId: 'p_speed_flow', value: 1.1 },
      { index: 1, templateId: 'p_impeller_flow', value: 0.95 },
      { index: 2, templateId: 'p_temp_npsh', value: 50 },
    ],
  };
  for (const [day, want] of Object.entries(golden)) assert.deepEqual(dailyQuestions(day), want, day);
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

console.log('\nGrading a submission');
const NOW = Date.parse('2026-12-17T12:00:00Z');
await check('the server recomputes every answer and grades the guess', () => {
  const qs = dailyQuestions('2026-12-17');
  const truths = qs.map((q) => solveQuestion(q).after);
  const out = gradeSubmission(
    '2026-12-17',
    [
      { index: 0, guess: truths[0], confidence: 'very' },
      { index: 1, guess: truths[1] + 1000, confidence: 'guess' },
      { index: 2, guess: truths[2], confidence: 'fairly' },
    ],
    NOW,
  );
  assert.ok(out.ok);
  if (!out.ok) return;
  assert.deepEqual(out.rows.map((r) => r.band), ['green', 'red', 'green']);
  assert.deepEqual(out.rows.map((r) => r.templateId), qs.map((q) => q.templateId));
});
await check('only today or yesterday, exactly three answers, real numbers', () => {
  const a = [0, 1, 2].map((index) => ({ index: index as 0 | 1 | 2, guess: 1, confidence: 'guess' as const }));
  assert.ok(gradeSubmission('2026-12-16', a, NOW).ok);
  assert.ok(!gradeSubmission('2026-12-15', a, NOW).ok);
  assert.ok(!gradeSubmission('2026-12-18', a, NOW).ok);
  assert.ok(!gradeSubmission('2026-12-17', a.slice(0, 2), NOW).ok);
  assert.ok(!gradeSubmission('2026-12-17', [a[0], a[0], a[2]], NOW).ok);
  assert.ok(!gradeSubmission('2026-12-17', [{ ...a[0], guess: Number.NaN }, a[1], a[2]], NOW).ok);
});

await check('a stored record is trusted only when it has exactly the shape we write', () => {
  const ok = { day: '2026-12-17', answers: [{ index: 0, guess: 1.5, confidence: 'fairly' }], bands: ['green', 'red'], completedAt: null, uploaded: false };
  assert.deepEqual(parseRecord(ok, '2026-12-17'), ok);
  assert.equal(parseRecord({ ...ok, uploaded: undefined }, '2026-12-17')?.uploaded, false);
  assert.equal(parseRecord({ ...ok, bands: 'green' }, '2026-12-17'), null);
  assert.equal(parseRecord({ ...ok, bands: ['green', 'blue'] }, '2026-12-17'), null);
  assert.equal(parseRecord({ ...ok, bands: ['green', 'green', 'red', 'red'] }, '2026-12-17'), null);
  assert.equal(parseRecord(ok, '2026-12-16'), null);
  assert.equal(parseRecord({ ...ok, answers: [{ index: 3, guess: 1, confidence: 'guess' }] }, '2026-12-17'), null);
  assert.equal(parseRecord({ ...ok, completedAt: 'x' }, '2026-12-17'), null);
  assert.equal(parseRecord(null, '2026-12-17'), null);
});

const TEST_DB = (process.env.TEST_DATABASE_URL ?? '').trim();
if (TEST_DB) {
  const { execFileSync } = await import('node:child_process');
  const { randomBytes, randomUUID } = await import('node:crypto');
  delete process.env.POSTGRES_URL;
  process.env.DATABASE_URL = TEST_DB;
  process.env.BETTER_AUTH_URL = 'http://localhost:3001';
  process.env.BETTER_AUTH_SECRET = randomBytes(36).toString('base64');
  const pg = await import('pg');
  const admin = new pg.default.Client({ connectionString: TEST_DB });
  await admin.connect();
  await admin.query('drop schema public cascade; create schema public;');
  execFileSync('node', ['scripts/db-migrate.mjs'], { env: { ...process.env }, stdio: 'pipe' });
  const route = await import('../src/app/api/predict/route');
  const { closePool } = await import('../src/lib/server/db');

  console.log('\nThe predict route');
  await check('saving needs a signed-in student', async () => {
    const res = await route.POST(
      new Request('http://localhost:3001/api/predict', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3001' },
        body: JSON.stringify({ day: '2026-12-17', answers: [] }),
      }),
    );
    assert.equal(res.status, 401);
  });
  await check("players today counts distinct visitors who finished today's three", async () => {
    const day = new Date().toISOString().slice(0, 10);
    const a = randomUUID();
    const b = randomUUID();
    const c = randomUUID();
    // two visitors are too few to show
    for (const vid of [a, b, b]) {
      await admin.query("insert into px_event (vid, name, props) values ($1, 'predict_complete', $2::jsonb)", [vid, JSON.stringify({ day, score: 50 })]);
    }
    const few = await route.GET();
    assert.deepEqual(await few.json(), { day, players: null });
    for (const vid of [a, c]) {
      await admin.query("insert into px_event (vid, name, props) values ($1, 'predict_complete', $2::jsonb)", [vid, JSON.stringify({ day, score: 50 })]);
    }
    await admin.query("insert into px_event (vid, name, props) values ($1, 'predict_complete', $2::jsonb)", [randomUUID(), JSON.stringify({ day: '2000-01-01', score: 0 })]);
    const res = await route.GET();
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control') ?? '', /s-maxage=60/);
    assert.deepEqual(await res.json(), { day, players: 3 });
  });
  await admin.end();
  await closePool();
}

console.log(`\n${passed} daily predict checks passed.`);
