/**
 * Prove: every call has one clear answer from the real solver, every reason given is true, every job
 * can be done with the controls it names, nothing gives the answer away, and the first answer stays.
 *
 *   bun scripts/validate-prove.ts          (add --print to read every item with its numbers)
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LAB_OVERVIEWS } from '../src/data/labOverviews';
import { strayNumbers } from '../src/lib/arena/narrationNumbers';
import { keepFirstAnswer, parseProve } from '../src/lib/prove/progress';
import { machineAfterProve } from '../src/lib/prove/restore';
import { goalMet, goalWant, markCall, NEAR, onlyMoved, plainNumber, solveCall, verdict, withUnit } from '../src/lib/prove/score';
import { toSpoken } from '../src/lib/audio/spoken';
import type { Num } from '../src/lib/prove/types';

const PRINT = process.argv.includes('--print');
let passed = 0;
let failed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  ✗ ${name}: ${(err as Error).message.split('\n')[0]}`);
  }
}

/** Formats like the app does, and remembers what it was given. */
function recorder() {
  const said: string[] = [];
  const n: Num = (v, d) => {
    assert.ok(Number.isFinite(v), 'not a number');
    const s = plainNumber(v, d);
    said.push(s);
    return s;
  };
  return { n, said };
}
const TAG = /\b[A-Z]{1,3}-\d{2,3}\b/;
const JARGON = /\b(NPSHa?|duty|kettle|enthalpy|momentum|entrainment|LMTD|Damk|Reynolds|Nusselt|residence time|setpoint|conversion|distillate|bottoms|fouling|interface)\b/i;

/** What Gibbs says aloud must have no unit left as letters. */
function soundsOk(where: string, text: string) {
  assert.doesNotMatch(toSpoken(text), /\d ?(k?Pa|kg|kW|MW|m|mm|cm|s|ppm|rpm\/|°C)\b|[²³/]/, `${where} aloud: ${toSpoken(text)}`);
}

function wordsOk(where: string, text: string, max: number) {
  assert.doesNotMatch(text, TAG, `${where}: a tag`);
  assert.doesNotMatch(text, JARGON, `${where}: ${JARGON.exec(text)?.[0]} is not plain`);
  assert.doesNotMatch(text, /undefined|NaN|—/, where);
  assert.ok(text.length <= max, `${where}: ${text.length} letters, ${max} is the most`);
}

for (const lab of LAB_OVERVIEWS) {
  const { prove: items, overview, presets, solve, vocab } = lab;
  const base = overview.baseline;
  console.log(`\n${overview.name}`);
  check('five calls, then one job; each seen from one of the lab’s own views', () => {
    assert.deepEqual(items.map((i) => i.kind), ['call', 'call', 'call', 'call', 'call', 'job']);
    assert.equal(new Set(items.map((i) => i.id)).size, items.length);
    for (const i of items) assert.ok(presets.some((p) => p.id === i.view), `${i.id}: no view "${i.view}"`);
    assert.ok(new Set(items.map((i) => (i.kind === 'call' ? i.gauge.label : i.kind))).size >= 3, 'the same gauge again and again');
  });
  for (const item of items) {
    if (item.kind === 'call') {
      check(item.title, () => {
        const c = solveCall(item, base, solve);
        const g = item.gauge;
        if (PRINT) console.log(`      [${g.label}] ${withUnit(c.before, g)} → ${withUnit(c.after, g)} (±${g.close})`);
        assert.ok(vocab.inputOk(c.from) && vocab.inputOk(c.to), 'the machine cannot be set like that');
        for (const v of [c.before, c.after]) assert.ok(v >= g.range[0] && v <= g.range[1], `${v} is off the gauge`);
        const moved = Math.abs(c.after - c.before);
        if (item.hardlyMoves) assert.ok(moved <= g.close, `moves by ${moved}, more than ${g.close}`);
        else assert.ok(moved > NEAR * g.close, `moves by ${moved}: leaving the mark where it is would score`);
        assert.ok(g.close / (g.range[1] - g.range[0]) >= 0.02, 'too fine to hit with a finger');
        assert.ok(g.close / (g.range[1] - g.range[0]) <= 0.09, 'too easy');
        assert.ok(item.holds(c.was, c.now), 'the reason given is not what the solver does');
        const a = recorder();
        const scene = item.scene({ from: c.from, to: c.to, n: a.n });
        const b = recorder();
        const [before, after] = [withUnit(c.before, g), withUnit(c.after, g)];
        const why = item.why({ was: c.was, now: c.now, before, after, n: b.n });
        if (PRINT) console.log(`      ${scene} ${item.ask}\n      ${why}`);
        assert.deepEqual(strayNumbers(scene, a.said), [], 'a typed number');
        assert.deepEqual(strayNumbers(item.ask, []), []);
        wordsOk('scene', scene, 190);
        wordsOk('ask', item.ask, 90);
        assert.deepEqual(strayNumbers(why, [...b.said, before, after]), [], 'a typed number');
        wordsOk('why', why, 330);
        soundsOk('why', why);
        assert.ok(!scene.includes(after), 'the scene gives the answer');
      });
    } else {
      check(`${item.title} (job)`, () => {
        const start = { ...base, ...item.start };
        const done = { ...start, ...item.solution };
        assert.ok(vocab.inputOk(start) && vocab.inputOk(done), 'the machine cannot be set like that');
        const was = solve(start);
        const now = solve(done);
        const seen = `${item.goals.map((g) => `${g.label} ${plainNumber(g.read(was), 2)} → ${plainNumber(g.read(now), 2)} (${goalWant(g as never)})`).join('; ')}`;
        if (PRINT) console.log(`      ${seen}\n      ${item.why({ was, now, n: plainNumber })}`);
        assert.ok(!item.goals.every((g) => goalMet(g, was)), `already done: ${seen}`);
        assert.ok(item.goals.every((g) => goalMet(g, now)), `the solution fails: ${seen}`);
        assert.ok(onlyMoved(item as never, start, done), 'the solution moves something it may not');
        const a = recorder();
        const why = item.why({ was, now, n: a.n });
        assert.deepEqual(strayNumbers(why, a.said), [], 'a typed number');
        assert.deepEqual(strayNumbers(`${item.scene} ${item.ask}`, []), [], 'a typed number');
        wordsOk('scene', item.scene, 190);
        // A job names its controls the way the workbench does, so jargon is allowed here.
        assert.doesNotMatch(item.ask, TAG);
        assert.ok(item.ask.length <= 90 && item.ask.startsWith('Use only '), 'ask');
        wordsOk('why', why, 330);
        soundsOk('why', why);
      });
    }
  }
}

console.log('\nLeaving Prove');
check('Explore gets back its own machine, never a broken one; an open case gets its own back', () => {
  const lab = { input: 'mine', mode: 'lab', caseId: null } as const;
  const broken = { input: 'broken', mode: 'autopsy', caseId: 'c1' } as const;
  const to = (mode: 'guide' | 'lab' | 'autopsy' | 'quiz', caseId: string | null = null, storyOn = false) => ({ mode, caseId, storyOn });
  assert.equal(machineAfterProve(lab, to('lab'), 'healthy'), 'mine');
  assert.equal(machineAfterProve(broken, to('lab', 'c1'), 'healthy'), 'healthy');
  assert.equal(machineAfterProve({ ...lab, input: 'lesson', mode: 'guide' }, to('lab'), 'healthy'), 'healthy');
  assert.equal(machineAfterProve(broken, to('autopsy', 'c1'), 'healthy'), 'broken');
  assert.equal(machineAfterProve({ ...broken, mode: 'lab' }, to('autopsy', 'c1'), 'healthy'), 'broken', 'by way of Explore');
  assert.equal(machineAfterProve(lab, to('autopsy'), 'healthy'), 'healthy');
  assert.equal(machineAfterProve(broken, to('autopsy', 'c2'), 'healthy'), null, 'a new case has set the machine itself');
  assert.equal(machineAfterProve(broken, to('autopsy'), 'healthy'), 'healthy', 'the case was closed on the way in');
  assert.equal(machineAfterProve(lab, to('guide'), 'healthy'), null);
  assert.equal(machineAfterProve(lab, to('lab', null, true), 'healthy'), null, 'a story has set it');
});

console.log('\nNothing gives it away');
check('the Break-It panel, which names the fix, is hidden in Prove in every lab', () => {
  assert.ok(readFileSync('src/components/arena/FailureConsequencePanel.tsx', 'utf8').includes('data-break-it'));
  assert.match(readFileSync('src/components/arena/EquipmentArenaShell.tsx', 'utf8'), /mode === 'quiz' \? '\[&_\[data-break-it\]\]:hidden'/);
});

console.log('\nScoring and saving');
check('close is a hit, a bit further is near, the rest is off; the words match what happened', () => {
  assert.deepEqual([80, 82, 85, 85.1].map((g) => markCall(2, g, 80)), ['hit', 'hit', 'near', 'off']);
  assert.equal(verdict(2, 75, 81, 80), 'You called it.');
  assert.equal(verdict(2, 75, 84, 80), 'Close.');
  assert.equal(verdict(2, 75, 60, 100), 'It goes the other way.');
  assert.equal(verdict(2, 75, 85, 100), 'Right way, wrong size.');
  assert.equal(verdict(2, 75, 75, 100), 'It does move.');
  assert.equal(verdict(2, 75, 74, 100), 'It goes the other way.');
  assert.equal(verdict(2, 75, 95, 75.5), 'It hardly moves.');
});
check('the first answer stays, and a broken save is an empty one', () => {
  const once = keepFirstAnswer({}, 'pump', 'x', { mark: 'off', guess: 3 });
  assert.equal(keepFirstAnswer(once, 'pump', 'x', { mark: 'hit', guess: 9 }), once);
  assert.deepEqual(parseProve(JSON.stringify(once)), once);
  for (const bad of [null, '', '{', '[]', '{"pump":{"x":{"mark":"best"}}}', '{"pump":null}', 'null']) assert.deepEqual(parseProve(bad), {}, String(bad));
});

console.log(`\n${passed} Prove checks passed.`);
if (failed > 0) {
  console.error(`${failed} failed.`);
  process.exit(1);
}
