/**
 * Fix: every case can be reasoned out and put right, the money follows from what the student does, and
 * nobody can beat the expert, not even with a lucky guess.
 *
 *   bun scripts/validate-fix.ts          (add --print to read every case with its route and costs)
 */
import assert from 'node:assert/strict';
import { LAB_OVERVIEWS } from '../src/data/labOverviews';
import { machineFor } from '../src/lib/arena/modeMachine';
import { strayNumbers } from '../src/lib/arena/narrationNumbers';
import { bill, checkUsd, cheapestProof, clearingParts, expert, hintUsd, hourUsd, innocents, nextHint, NOTHING_SPENT, reading, seenOf, usd, wrongFix, type Lab, type Spent } from '../src/lib/fix/cost';
import { keepBest, parseFix } from '../src/lib/fix/progress';
import type { Say } from '../src/lib/fix/types';
import { plainNumber } from '../src/lib/prove/score';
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

type AnyInput = Record<string, unknown>;
const TAG = /\b[A-Z]{1,3}-\d{2,3}\b/;
const JARGON = /\b(NPSHa?|enthalpy|entrainment|LMTD|Damk|Reynolds|Nusselt|Rankine|conversion|distillate|cavitation|Murphree|manipulated|setpoint)\b/i;

/** Every digit must have come through `n`, or be in a text whose own validator checks its numbers. */
/** What to do names the controls as the workbench does, so jargon passes there. */
function said(where: string, say: Say<unknown>, seen: unknown, well: unknown, max: number, ownNumbers: boolean): string {
  const out: string[] = [];
  const n: Num = (v, d) => {
    assert.ok(Number.isFinite(v), `${where}: not a number`);
    out.push(plainNumber(v, d));
    return out[out.length - 1];
  };
  const text = say({ seen, well, n });
  if (!ownNumbers) assert.deepEqual(strayNumbers(text, out), [], `${where}: a typed number in "${text}"`);
  assert.doesNotMatch(text, TAG, `${where}: a tag`);
  if (where !== 'todo') assert.doesNotMatch(text, JARGON, `${where}: ${JARGON.exec(text)?.[0]} is not plain`);
  assert.doesNotMatch(text, /undefined|NaN|—/, where);
  assert.ok(text.length <= max, `${where}: ${text.length} letters, ${max} is the most`);
  return text;
}

for (const o of LAB_OVERVIEWS) {
  const lab: Lab<AnyInput, unknown> = { set: o.fix, baseline: o.overview.baseline, solve: o.solve, notes: o.parts, partIds: [...o.vocab.partsAt(0).keys()] };
  const { set, baseline, solve, partIds } = lab;
  const well = solve(baseline);
  /** These keep their words, with their own number checks, in the lab's own file. */
  const ownNumbers = o.dataDir === 'boiler' || o.dataDir === 'decanter' || o.dataDir === 'compressor';
  console.log(`\n${o.overview.name}: an hour is ${usd(hourUsd(lab))} (${set.hour.tonnes(well).toFixed(1)} t of ${set.hour.of} at $${set.hour.usdPerTonne})`);
  check('the hourly loss is a sensible estimate, and the parts that need opening are real', () => {
    assert.ok(hourUsd(lab) >= 300 && hourUsd(lab) <= 2000);
    for (const p of set.inside) assert.ok(partIds.includes(p), p);
    assert.ok(checkUsd(lab, partIds.find((p) => !set.inside.includes(p))!) < hintUsd(lab), 'a hint costs more than a look');
    assert.ok(set.cases.length >= 4 && new Set(set.cases.map((c) => c.id)).size === set.cases.length);
  });
  for (const c of set.cases) {
    check(c.title, () => {
      const seen = seenOf(lab, c);
      const mended = { ...baseline, ...c.fault, ...c.repair };
      const best = expert(lab, c);
      const lines: string[] = [];
      const story = said('story', c.story, seen, well, 420, ownNumbers);
      lines.push(story);
      for (const s of innocents(c)) lines.push(`cleared: "${s.label}" by ${clearingParts(lab, c, s).join(', ') || 'NOTHING'}; a wrong fix is ${usd(wrongFix(lab, s).usd)} (${wrongFix(lab, s).hours} h)`);
      lines.push(`expert: ${best.parts.map((p) => { const r = reading(lab, c, p)!; return `${r.name}: ${r.label} ${r.now} (good day ${r.well}, ${r.way})`; }).join(' + ')} = ${usd(best.usd)}`);
      if (PRINT) console.log(`      ${lines.join('\n      ')}\n      GUILTY ${c.suspects.find((s) => s.id === c.culprit)?.label}: ${c.diagnosis({ seen, well, n: plainNumber })} ${c.todo({ seen, well, n: plainNumber })}`);

      assert.ok(o.vocab.inputOk({ ...baseline, ...c.fault }) && o.vocab.inputOk(mended), 'the machine cannot be set like that');
      assert.equal(c.suspects.length, 3);
      assert.ok(c.suspects.some((s) => s.id === c.culprit), 'no such culprit');
      assert.ok(!story.includes(c.suspects.find((s) => s.id === c.culprit)!.label), 'the story names the culprit');
      assert.ok(c.recovery.some((r) => !r.ok(seen)), 'nothing is wrong with it');
      const after = solve(mended);
      for (const r of c.recovery) assert.ok(r.ok(after), `after the repair, "${r.label}" is ${r.value(after)}`);

      for (const s of innocents(c)) {
        assert.ok(s.why, `${s.id}: nothing to say when it is changed for nothing`);
        said(`${s.id} why`, s.why!, seen, well, 260, ownNumbers);
        const at = clearingParts(lab, c, s);
        assert.ok(at.length > 0, `nothing clears "${s.label}"`);
        for (const p of at) assert.ok(partIds.includes(p), `${s.id}: no part ${p}`);
        if (s.clearedBy) assert.ok(s.clearedBy.holds(seen, well), `${s.id}: what clears it is not so`);
        if (s.wouldBe) assert.ok(o.vocab.inputOk({ ...baseline, ...s.wouldBe }), `${s.id}: cannot be`);
        assert.ok(wrongFix(lab, s).usd > best.usd, `changing "${s.label}" for nothing (${usd(wrongFix(lab, s).usd)}) should cost more than finding out (${usd(best.usd)})`);
      }
      said('diagnosis', c.diagnosis, seen, well, 420, ownNumbers);
      said('todo', c.todo, seen, well, 260, ownNumbers);
      for (const [p, say] of Object.entries(c.finds ?? {})) {
        assert.ok(partIds.includes(p), `finds something at ${p}, which is not there`);
        said(`${p} find`, say, seen, well, 260, ownNumbers);
      }

      // Every way of playing it: any two checks, any innocent parts changed, then naming the culprit.
      assert.ok(best.parts.length > 0 && best.parts.length <= 2);
      const wrongs = innocents(c).map((s) => s.id);
      const wrongSets = [[], ...wrongs.map((w) => [w]), wrongs];
      const checkSets: string[][] = [[], ...partIds.map((p) => [p]), ...partIds.flatMap((p, i) => partIds.slice(i + 1).map((q) => [p, q]))];
      for (const wrong of wrongSets) {
        for (const checks of checkSets) {
          const spent: Spent = { checks, hints: [], wrong, named: true };
          const cost = bill(lab, c, spent).totalUsd;
          assert.ok(cost >= best.usd, `checks ${checks.join('+') || 'none'}, changed ${wrong.join('+') || 'none'}: ${usd(cost)} beats the expert's ${usd(best.usd)}`);
        }
      }
      // Following the hints always gets there.
      let spent: Spent = NOTHING_SPENT;
      for (let i = 0; i < 4; i += 1) {
        const p = nextHint(lab, c, spent);
        if (!p) break;
        spent = { ...spent, hints: [...spent.hints, p], checks: [...spent.checks, p] };
      }
      assert.deepEqual(cheapestProof(lab, c, spent), [], 'the hints run out before the answer');
    });
  }
}

console.log('\nThe rules');
{
  const o = LAB_OVERVIEWS.find((x) => x.dataDir === 'pump')!;
  const lab: Lab<AnyInput, unknown> = { set: o.fix, baseline: o.overview.baseline, solve: o.solve, notes: o.parts, partIds: [...o.vocab.partsAt(0).keys()] };
  const c = lab.set.cases[0];
  const [wrong] = innocents(c);
  const best = expert(lab, c);
  check('thinking is free; each action adds its own price and nothing else', () => {
    assert.equal(bill(lab, c, NOTHING_SPENT).totalUsd, 0);
    assert.equal(bill(lab, c, { ...NOTHING_SPENT, checks: ['pi102'] }).totalUsd, checkUsd(lab, 'pi102'));
    assert.equal(bill(lab, c, { ...NOTHING_SPENT, hints: ['pi102'] }).totalUsd, hintUsd(lab));
    assert.equal(bill(lab, c, { ...NOTHING_SPENT, wrong: [wrong.id] }).totalUsd, wrongFix(lab, wrong).usd);
  });
  check('a lucky guess costs more than being sure', () => {
    const guess = bill(lab, c, { ...NOTHING_SPENT, named: true });
    assert.ok(guess.crewUsd > best.usd && guess.crewChecks.length > 0);
    assert.equal(bill(lab, c, { ...NOTHING_SPENT, checks: best.parts, named: true }).crewUsd, 0);
  });
  check('the best result is kept, and a broken save is an empty one', () => {
    const one = keepBest({}, 'pump', 'x', 500);
    assert.equal(keepBest(one, 'pump', 'x', 900), one);
    assert.equal(keepBest(one, 'pump', 'x', 200).pump.x, 200);
    assert.deepEqual(parseFix(JSON.stringify(one)), one);
    for (const bad of [null, '', '{', '[]', 'null', '{"pump":null}', '{"pump":{"x":"free"}}', '{"pump":{"x":-3}}']) assert.deepEqual(parseFix(bad), {}, String(bad));
  });
}

console.log('\nEvery mode has its own machine');
check('Explore gets back its own, an open case its broken one, a lesson a healthy one; Prove sets its own', () => {
  const kept = { lab: 'mine', autopsy: 'broken' };
  assert.equal(machineFor('lab', kept, true, 'healthy'), 'mine');
  assert.equal(machineFor('lab', { autopsy: 'broken' }, true, 'healthy'), 'healthy');
  assert.equal(machineFor('autopsy', kept, true, 'healthy'), 'broken');
  assert.equal(machineFor('autopsy', kept, false, 'healthy'), 'healthy');
  assert.equal(machineFor('guide', kept, true, 'healthy'), 'healthy');
  assert.equal(machineFor('quiz', kept, true, 'healthy'), null);
});

console.log(`\n${passed} Fix checks passed.`);
if (failed > 0) {
  console.error(`${failed} failed.`);
  process.exit(1);
}
