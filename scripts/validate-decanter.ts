/**
 * Physics checks for the D-101 gravity decanter (src/lib/decanter/solver.ts): Stokes settling and the
 * cut size agree with hand sums, every kilogram that enters leaves, the unit answers the way an
 * operator expects, the lab's parts, sources and Break-It faults are real, and everything its episodes,
 * fault cases, missions and quiz say is what the solver does.
 *
 *   bun scripts/validate-decanter.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import componentsJson from '../src/data/decanter/components.json';
import provenanceJson from '../src/data/decanter/provenance.json';
import { DECANTER_CASES, checkDecanterRecovery, panelAlerts } from '../src/data/decanter/autopsyCases';
import { DECANTER_EPISODE_CLAIMS, DECANTER_GUIDE } from '../src/data/decanter/guide';
import { DECANTER_QUIZ, DECANTER_QUIZ_ANSWERS } from '../src/data/decanter/quiz';
import { SAY } from '../src/data/decanter/say';
import { restoresMachine } from '../src/components/decanter/leavingMode';
import { strayNumbers } from '../src/lib/arena/narrationNumbers';
import { splitIntoNetflixCues } from '../src/lib/audio/subtitleCues';
import { getDecanterComponentRecord, resultToDecanter3dState } from '../src/lib/decanter/knowledge';
import { getDecanterPresets } from '../src/lib/decanter/presets';
import { sampleDecanterProbe } from '../src/lib/decanter/probe';
import { BASELINE_DECANTER_INPUT, DECANTER_INPUT_LIMITS, type DecanterInput } from '../src/lib/decanter/schema';
import {
  D101,
  DECANTER_SPEC,
  decanterInSpec,
  liquidProperties,
  lognormalUndersize,
  segmentAreaM2,
  solveDecanter,
  stokesVelocityMs,
} from '../src/lib/decanter/solver';
import { DECANTER_MACHINE_BLOCK } from '../src/lib/machine/blocks/decanterBlock';
import { DECANTER_MISSIONS, DECANTER_MISSION_ASIDES } from '../src/lib/missions/decanter';
import { buildDecanterSpatialTargets } from '../src/lib/three/decanterSpatial';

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
const B = BASELINE_DECANTER_INPUT;
const solve = (patch: Partial<DecanterInput> = {}) => solveDecanter({ ...B, ...patch });
const near = (a: number, b: number, tol: number, what: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (±${tol})`);
const base = solve();
const codes = (r: ReturnType<typeof solve>) => r.warnings.map((w) => w.code);

console.log('Settling');
check("Stokes' law matches the hand sum: 100 µm, Δρ 200, 3 mPa·s settles at 0.363 mm/s", () => {
  near(stokesVelocityMs(100, 200, 0.003) * 1000, (9.81 * 200 * 1e-8) / (18 * 0.003) * 1000, 1e-9, 'mm/s');
  near(stokesVelocityMs(100, 200, 0.003) * 1000, 0.3633, 0.0005, 'mm/s');
});
check('a drop twice as wide settles four times as fast', () => {
  near(stokesVelocityMs(200, 200, 0.003) / stokesVelocityMs(100, 200, 0.003), 4, 1e-9, 'ratio');
});
check('Stokes holds: the cut-size drops creep (Re below 0.1)', () => assert.ok(base.cutReynolds < 0.1, `${base.cutReynolds}`));
check('biodiesel viscosity sits in the EN 14214 band at 40 °C (3.5 to 5.0 mm²/s)', () => {
  const p = liquidProperties(40);
  const nu = (p.muLightPaS / p.rhoLightKgM3) * 1e6;
  assert.ok(nu > 3.5 && nu < 5, `${nu}`);
});
check('warm oil is thinner, and glycerol is always the heavier layer', () => {
  assert.ok(liquidProperties(60).muLightPaS < liquidProperties(25).muLightPaS);
  for (const t of [20, 40, 62]) assert.ok(liquidProperties(t).rhoHeavyKgM3 > liquidProperties(t).rhoLightKgM3 + 150);
});
check('half the drops by volume are smaller than the median', () => {
  near(lognormalUndersize(180, 180), 0.5, 1e-6, 'undersize');
  assert.ok(lognormalUndersize(40, 180) < 0.02 && lognormalUndersize(900, 180) > 0.98);
});

console.log('\nTime and space');
check('a half-full vessel has half the circle, and a full one all of it', () => {
  const full = (Math.PI * D101.idM ** 2) / 4;
  near(segmentAreaM2(D101.idM / 2), full / 2, 1e-9, 'half');
  near(segmentAreaM2(D101.idM), full, 1e-9, 'full');
});
check('residence time is the liquid held over its flow', () => {
  near(base.residenceLightMin, (base.clearLightVolM3 / base.lightFeedM3h) * 60, 1e-9, 'min');
  assert.ok(base.residenceLightMin > 20 && base.residenceLightMin < 60, `${base.residenceLightMin}`);
});
check('the cut-size drop needs exactly the time it has', () => {
  const r = solve({ plateFoulingPct: 100 });
  const v = stokesVelocityMs(r.cutMicron, r.props.rhoHeavyKgM3 - r.props.rhoLightKgM3, r.props.muLightPaS);
  near(r.clearLightM / v / 60, r.residenceLightMin, 1e-6, 'fall time');
});
check('clean plates catch far finer drops than the open vessel', () => {
  assert.ok(base.cutMicron < 0.6 * solve({ plateFoulingPct: 100 }).cutMicron);
});
check('the interface stands at its set point and the gauge reads it', () => {
  near(base.interfacePct, B.interfaceSetPct, 1e-9, 'pct');
  near(base.interfaceM, (B.interfaceSetPct / 100) * D101.idM, 1e-9, 'm');
});
check('the equivalent heavy leg balances the two layers', () => {
  const p = base.props;
  near(base.heavyLegM * p.rhoHeavyKgM3, base.interfaceM * p.rhoHeavyKgM3 + (D101.weirM - base.interfaceM) * p.rhoLightKgM3, 1e-6, 'kg/m²');
});

console.log('\nMass balance');
check('both liquids close over the whole operating range, with nothing negative', () => {
  const L = DECANTER_INPUT_LIMITS;
  let n = 0;
  for (const feedFlowM3h of L.feedFlowM3h) for (const glycerolVolPct of L.glycerolVolPct) for (const tempC of L.tempC)
    for (const soapPpm of [0, 600, 6000, 10000]) for (const interfaceSetPct of L.interfaceSetPct)
      for (const levelValve of ['auto', 'stuck_shut', 'stuck_open'] as const) for (const plateFoulingPct of L.plateFoulingPct) {
        const r = solve({ feedFlowM3h, glycerolVolPct, tempC, soapPpm, interfaceSetPct, levelValve, plateFoulingPct });
        const s = r.streams;
        near(s.light.oilKgH + s.heavy.oilKgH, s.feed.oilKgH, 1e-6, 'biodiesel');
        near(s.light.glycerolKgH + s.heavy.glycerolKgH, s.feed.glycerolKgH, 1e-6, 'glycerol');
        for (const v of [s.light.oilKgH, s.light.glycerolKgH, s.heavy.oilKgH, s.heavy.glycerolKgH]) assert.ok(v >= -1e-9 && Number.isFinite(v), JSON.stringify(r.inputs));
        n += 1;
      }
  assert.ok(n >= 384, `${n} states`);
});

console.log('\nHow it answers');
check('the baseline makes on-spec product with no alarm', () => {
  assert.ok(decanterInSpec(base), JSON.stringify([base.glycerolInBiodieselPct, base.biodieselInGlycerolPct, codes(base)]));
  assert.deepEqual(codes(base), []);
  assert.equal(base.regime, 'separating');
});
check('more flow, colder feed, finer drops and blocked plates each let more glycerol through', () => {
  const g = base.glycerolInBiodieselPct;
  for (const p of [{ feedFlowM3h: 9 }, { tempC: 25 }, { dropletMicron: 90 }, { plateFoulingPct: 100 }]) {
    assert.ok(solve(p).glycerolInBiodieselPct > g, JSON.stringify(p));
  }
});
check('soap thickens the emulsion band until it goes over the weir', () => {
  let last = 0;
  for (const soapPpm of [0, 1500, 3000, 6000, 9000]) {
    const r = solve({ soapPpm });
    assert.ok(r.bandM > last, `${soapPpm}`);
    last = r.bandM;
  }
  const bad = solve({ soapPpm: 6000 });
  assert.equal(bad.regime, 'emulsion_carryover');
  assert.ok(codes(bad).includes('EMULSION_OVERFLOW') && bad.glycerolInBiodieselPct > 5 * DECANTER_SPEC.maxGlycerolInBiodieselPct);
  assert.equal(solve({ soapPpm: 2000 }).regime, 'separating', 'a little soap is survivable');
});
check('warmth shrinks the band', () => assert.ok(solve({ soapPpm: 3000, tempC: 60 }).bandM < solve({ soapPpm: 3000, tempC: 35 }).bandM));
check('a glycerol valve stuck shut sends all the glycerol over the weir', () => {
  const r = solve({ levelValve: 'stuck_shut' });
  near(r.interfaceM, D101.weirM, 1e-9, 'interface');
  near(r.streams.light.glycerolKgH, r.streams.feed.glycerolKgH, 1e-6, 'glycerol');
  assert.equal(r.streams.heavy.oilKgH, 0);
  near(base.minutesToWeir, ((segmentAreaM2(D101.weirM) - segmentAreaM2(base.interfaceM)) * D101.settlingLengthM * 60) / base.heavyFeedM3h, 1e-6, 'time to weir');
});
check('a glycerol valve stuck open drains biodiesel out of the bottom', () => {
  const r = solve({ levelValve: 'stuck_open' });
  assert.equal(r.regime, 'interface_lost');
  assert.ok(r.interfaceM < 0.05 && r.streams.heavy.oilKgH > 0.3 * r.streams.feed.oilKgH);
});
check('more glycerol than the valve can pass backs up over the weir', () => {
  const r = solve({ feedFlowM3h: 14, glycerolVolPct: 25 });
  near(r.valveOpeningPct, 100, 1e-9, 'valve');
  assert.equal(r.regime, 'glycerol_over_weir');
});
check('spec, not a warning list, decides what is in spec', () => {
  for (const p of DECANTER_MACHINE_BLOCK.stressPresets) assert.ok(!decanterInSpec(solve(p.patch as Partial<DecanterInput>)), p.id);
});

console.log('\nThe lab');
const parts = buildDecanterSpatialTargets();
const partIds = new Set(parts.map((p) => p.id));
const views = new Set(getDecanterPresets().map((v) => v.id));
const sources = new Set(provenanceJson.entries.map((e) => e.id));
check('every part has a record, a real view and a real source, and live values', () => {
  assert.deepEqual(componentsJson.components.map((c) => c.id).sort(), [...partIds].sort());
  for (const c of componentsJson.components) {
    assert.ok(views.has(c.cameraPreset), `${c.id}: ${c.cameraPreset}`);
    assert.ok(c.provenanceIds.length > 0 && c.provenanceIds.every((p) => sources.has(p)), c.id);
    assert.ok(Object.keys(getDecanterComponentRecord(c.id, base)!.liveValues).length >= 2, c.id);
  }
  assert.equal(new Set(parts.flatMap((p) => p.aliases)).size, parts.flatMap((p) => p.aliases).length, 'an alias names one part');
});
check('taking it apart moves the parts, and closing it puts them back', () => {
  const open = buildDecanterSpatialTargets({ explode: 1 });
  const moved = open.filter((p, i) => p.anchor.some((v, k) => Math.abs(v - parts[i].anchor[k]) > 0.1)).map((p) => p.id);
  for (const id of ['inlet_diverter', 'plate_pack', 'weir']) assert.ok(moved.includes(id), id);
  assert.deepEqual(buildDecanterSpatialTargets({ explode: 0 }), parts);
});
check('every source is cited in full', () => {
  for (const e of provenanceJson.entries) assert.ok(/\((1[89]|20)\d\d\)/.test(e.citation) && e.equation && e.scope, e.id);
  assert.ok(provenanceJson.modelBoundaries.length >= 4);
});
check('a probe reads the liquid it is standing in', () => {
  const at = (y: number) => sampleDecanterProbe({ partId: 'shell', point: [0.6, D101.bottomY + y, 0] }, base).title;
  assert.equal(new Set([at(0.05), at(base.interfaceM), at(0.9), at(1.12)]).size, 4, 'glycerol, emulsion, biodiesel and blanket gas');
});
check('the 3D state is finite and follows the solver', () => {
  const s = resultToDecanter3dState(solve({ soapPpm: 6000 }));
  for (const [k, v] of Object.entries(s)) if (typeof v === 'number') assert.ok(Number.isFinite(v), k);
  assert.ok(s.bandTopM > resultToDecanter3dState(base).bandTopM);
});
check('the solver, layout and block stay free of React, R3F and the DOM', () => {
  const files = [...fs.readdirSync('src/lib/decanter').map((f) => `src/lib/decanter/${f}`), 'src/lib/machine/blocks/decanterBlock.ts', 'src/lib/three/decanterSpatial.ts'];
  for (const f of files) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /from '(react|@react-three|three)|\bdocument\.|\bwindow\./, f);
});

console.log('\nWhat it teaches');
type R = ReturnType<typeof solve>;
const inputOk = (i: DecanterInput) => DECANTER_MACHINE_BLOCK.inputSchema.safeParse(i).success;
/** Every number a sentence may use, with its unit: this machine's own readings in the states it talks about. */
const known = (...results: R[]) => results.flatMap((r) => Object.values(SAY).map((say) => say(r)));
/** Plain words, real numbers. */
function sound(where: string, texts: string[], ...states: R[]) {
  for (const t of texts) {
    assert.doesNotMatch(t, /\b[A-Z]{1,4}-\d{3}\b/, `${where}: say the name, not the tag, in "${t}"`);
    assert.doesNotMatch(t, /NaN|undefined|Infinity|null|—/, `${where}: broken text "${t}"`);
    assert.deepEqual(strayNumbers(t, known(...states)), [], `${where}: number that is not a reading in "${t}"`);
  }
}

check('four episodes, each a question with its own tour, a real part, a real view and a real source', () => {
  const { chapters, scripts } = DECANTER_GUIDE;
  assert.equal(chapters.length, 4);
  assert.equal(new Set(chapters.map((c) => c.id)).size, 4);
  chapters.forEach((c, i) => {
    const script = scripts.find((x) => x.id === c.id);
    assert.ok(script && script.chapterIndex === i && c.number === i + 1, `${c.id} has no tour, or is out of order`);
    assert.equal(script.title, c.title, c.id);
    assert.match(c.title, /\?$/, c.id);
    assert.ok(partIds.has(c.targetPartId) && views.has(c.cameraPreset), c.id);
    assert.ok(c.keyTakeaways.length >= 2 && c.provenanceIds.length > 0 && c.provenanceIds.every((p) => sources.has(p)), c.id);
    assert.ok(inputOk({ ...B, ...c.suggestedInput }), c.id);
  });
});
check('every episode step says only what the solver says, and is short enough to listen to', () => {
  const claimed = new Set(Object.keys(DECANTER_EPISODE_CLAIMS));
  for (const script of DECANTER_GUIDE.scripts) {
    const chapter = DECANTER_GUIDE.chapters.find((c) => c.id === script.id)!;
    let input = { ...B };
    let prev: R | null = null;
    let seconds = 0;
    const seen: R[] = [base];
    script.beats.forEach((beat, i) => {
      const at = `${script.id}/${beat.id}`;
      if (i === 0) assert.deepEqual(Object.keys(beat.inputPatch ?? {}).sort(), Object.keys(B).sort(), `${at}: the first step must set every control`);
      input = { ...input, ...beat.inputPatch };
      assert.ok(inputOk(input), `${at}: control out of range`);
      const result = solveDecanter(input);
      seen.push(result);
      const text = beat.buildNarration({ result, prevResult: prev });
      prev = result;
      assert.ok(text.length > 40 && text.length <= 320, `${at}: ${text.length} characters`);
      sound(at, [text, beat.title], ...seen);
      seconds += splitIntoNetflixCues(text).at(-1)!.endSec;
      assert.ok(views.has(beat.cameraPreset ?? ''), `${at}: no view "${beat.cameraPreset}"`);
      assert.ok(!beat.targetPartId || partIds.has(beat.targetPartId), `${at}: no part "${beat.targetPartId}"`);
      assert.ok(beat.viewMode !== 'ghost' || beat.targetPartId, `${at}: ghost needs a part`);
      assert.ok(beat.overlays?.explode !== undefined && beat.shellMode && beat.colorMode, `${at}: set the whole picture on every step`);
      const claims = DECANTER_EPISODE_CLAIMS[at] ?? [];
      assert.ok(claims.length > 0, `${at}: nothing proves this step`);
      for (const c of claims) assert.ok(c.holds({ result, base }), `${at}: "${c.says}" is false (${c.shows({ result, base })})`);
      claimed.delete(at);
    });
    sound(chapter.id, [chapter.title, chapter.tagline, chapter.narrative, ...chapter.keyTakeaways], ...seen);
    assert.ok(seconds >= 30 && seconds <= 80, `${script.id}: ${seconds.toFixed(0)} s`);
  }
  assert.deepEqual([...claimed], [], 'claims for steps that do not exist');
});

check('six fault cases, each with one culprit and two innocents the solver clears', () => {
  assert.equal(DECANTER_CASES.length, 6);
  assert.equal(new Set(DECANTER_CASES.map((c) => c.id)).size, 6);
  for (const c of DECANTER_CASES) {
    const now = solve(c.faultyInput);
    assert.equal(c.suspects.length, 3, c.id);
    assert.equal(c.suspects.filter((s) => s.correct).length, 1, c.id);
    assert.equal(c.suspects.find((s) => s.correct)!.label, c.faultLabel, c.id);
    for (const s of c.suspects) assert.ok(s.proof({ now, base }), `${c.id}: "${s.label}" is not proven: ${s.why}`);
    assert.ok(c.provenanceIds.length > 0 && c.provenanceIds.every((p) => sources.has(p)), c.id);
  }
  assert.ok(new Set(DECANTER_CASES.map((c) => c.suspects.findIndex((s) => s.correct))).size === 3, 'the culprit is always in the same place');
});
check('every case starts sick, stays sick until its own fix, and then recovers in spec', () => {
  for (const c of DECANTER_CASES) {
    const sick = { ...B, ...c.faultyInput };
    const cured = { ...sick, ...c.fixInput };
    assert.ok(inputOk(sick) && inputOk(cured), c.id);
    const now = solveDecanter(sick);
    const after = solveDecanter(cured);
    assert.ok(!decanterInSpec(now) && !checkDecanterRecovery(c, now).recovered, `${c.id} is not a fault`);
    assert.ok(decanterInSpec(after) && checkDecanterRecovery(c, after).recovered, `${c.id}: the fix does not work, ${JSON.stringify(checkDecanterRecovery(c, after).checks)}`);
    assert.equal(DECANTER_MACHINE_BLOCK.evaluateFailures(after).severity, 'normal', c.id);
  }
});
check('every clue is a real reading at a real part, and no alarm or first look names the culprit', () => {
  for (const c of DECANTER_CASES) {
    const now = solve(c.faultyInput);
    const after = solve({ ...c.faultyInput, ...c.fixInput });
    const states = [now, after, base, ...(c.alsoSolved ?? []).map((p) => solve(p))];
    assert.equal(c.clues.length, 3, c.id);
    for (const cl of c.clues) {
      assert.ok(partIds.has(cl.targetPartId), `${c.id}/${cl.id}`);
      assert.ok(cl.holds({ now, base }), `${c.id}/${cl.id}: "${cl.detail}" is false`);
    }
    assert.ok(partIds.has(c.focusPartId), c.id);
    sound(c.id, [c.title, c.symptomHeadline, c.symptomSummary, c.faultLabel, c.faultDiagnosis, c.recommendedFix, ...c.clues.flatMap((x) => [x.title, x.detail]), ...c.suspects.flatMap((s) => [s.label, s.why])], ...states);
    assert.ok(panelAlerts(now, true).every((w) => ['GLYCEROL_CARRYOVER', 'OIL_LOSS'].includes(w.code)), c.id);
    assert.deepEqual(panelAlerts(now, false), now.warnings, c.id);
  }
});

check('four missions: the right prediction is what the solver does, and each can be done with the controls', () => {
  assert.equal(DECANTER_MISSIONS.length, 4);
  assert.equal(new Set(DECANTER_MISSIONS.map((m) => m.id)).size, 4);
  assert.ok(new Set(DECANTER_MISSIONS.map((m) => m.predict.correct)).size === 3, 'answers are too predictable');
  for (const m of DECANTER_MISSIONS) {
    const start = { ...B, ...m.setup };
    const end = { ...start, ...m.run.target };
    assert.ok(m.verify((p) => solveDecanter({ ...start, ...p })), m.id);
    assert.ok(inputOk(start) && inputOk(end), m.id);
    assert.ok(!m.run.isDone(start) && m.run.isDone(end), `${m.id}: done test`);
    for (const c of DECANTER_MACHINE_BLOCK.controls) {
      if (c.kind !== 'number' || !(c.key in m.run.target)) continue;
      const steps = (end[c.key as 'tempC'] - c.min!) / c.step!;
      near(steps, Math.round(steps), 1e-6, `${m.id}: ${c.key} is off the slider's steps`);
    }
    const texts = [m.title, m.goal, m.predict.question, m.run.instruction, m.probeHint ?? '', m.explain, m.takeaway, ...m.predict.options.map((o) => o.label)];
    sound(m.id, texts, solveDecanter(start), solveDecanter(end), base, ...(DECANTER_MISSION_ASIDES[m.id] ?? []).map((p) => solve(p)));
    for (const k of m.metrics) assert.ok(Number.isFinite(k.read(solveDecanter(end))), `${m.id}/${k.key}`);
  }
});

check('six quiz questions, and every answer is what the solver does', () => {
  assert.equal(DECANTER_QUIZ.length, 6);
  assert.equal(new Set(DECANTER_QUIZ.map((q) => q.id)).size, 6);
  assert.ok(new Set(DECANTER_QUIZ.map((q) => q.correctOptionId)).size >= 3, 'answers are too predictable');
  assert.equal(DECANTER_GUIDE.quiz, DECANTER_QUIZ);
  for (const q of DECANTER_QUIZ) {
    const now = solve(q.setupInput);
    const truth = DECANTER_QUIZ_ANSWERS[q.id];
    assert.ok(truth, `${q.id} has no solver check`);
    assert.ok(truth(base, now), q.id);
    assert.ok(inputOk({ ...B, ...q.setupInput }), q.id);
    assert.equal(new Set(q.options.map((o) => o.label)).size, 4, q.id);
    assert.ok(q.options.some((o) => o.id === q.correctOptionId) && partIds.has(q.focusPartId), q.id);
    assert.ok(q.provenanceIds.every((p) => sources.has(p)), q.id);
    sound(q.id, [q.topic, q.question, q.setupLabel, q.explanation, ...q.options.map((o) => o.label)], now, base);
  }
});

check('leaving a lesson, a fault case or a question puts the machine right, unless something else has just set it', () => {
  for (const from of ['guide', 'autopsy', 'quiz'] as const) {
    assert.ok(restoresMachine(from, 'lab', false), from);
    assert.ok(!restoresMachine(from, 'lab', true), `${from}: Gibbs, a story or the next question has just set it`);
    assert.ok(!restoresMachine(from, from, false), from);
  }
  for (const to of ['guide', 'autopsy', 'quiz'] as const) assert.ok(!restoresMachine('lab', to, false), `lab to ${to} keeps the student's settings`);
});

console.log(`\n${passed} decanter checks passed.`);
