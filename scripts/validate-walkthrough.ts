/**
 * The plant walkthrough ("Start with Gibbs"): its story must stay true in the solver, its recorded
 * audio must match its words, and Ask Gibbs must resume the voice where it stopped.
 *
 *   bun scripts/validate-walkthrough.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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

const { toSpoken } = await import('../src/lib/audio/spoken');

console.log('\nSpoken units');
await check('kilowatts, seconds and kelvin after a number are read out in words', () => {
  assert.equal(toSpoken('It releases 964 kW.'), 'It releases 964 kilowatts.');
  assert.equal(toSpoken('Each drop stays about 625 s in the tank.'), 'Each drop stays about 625 seconds in the tank.');
  assert.equal(toSpoken('by another 95 K.'), 'by another 95 degrees.');
  assert.equal(toSpoken('the 3 stages and 2 Kelvin'), 'the 3 stages and 2 Kelvin');
});
await check("no other lab's recorded narration changes its spoken form", () => {
  for (const lab of ['distillation', 'heat-exchanger', 'cstr']) {
    const file = path.join(process.cwd(), 'src', 'data', lab, 'guide-audio-manifest.json');
    const m = JSON.parse(fs.readFileSync(file, 'utf8')) as { beats: Record<string, { narration: string }> };
    for (const [key, e] of Object.entries(m.beats)) {
      assert.doesNotMatch(e.narration, /\d\s*kW\b|\d s\b|\d K\b/, `${lab}/${key} would be re-spoken`);
    }
  }
});
await check('the two readouts the story adds', async () => {
  const { formatPlantReadout } = await import('../src/lib/plant/stageReadouts');
  const { solvePlant } = await import('../src/lib/plant/solver');
  const { BASELINE_PLANT_INPUT } = await import('../src/lib/plant/schema');
  const r = solvePlant(BASELINE_PLANT_INPUT);
  assert.equal(formatPlantReadout('r100.poLeftPct', r).text, '12 %');
  assert.equal(formatPlantReadout('r100.adiabaticRiseK', r).text, '95 K');
});

const { PLANT_WALKTHROUGH, PLANT_YOUR_TURN, answerYourTurn } = await import('../src/data/plant/director-scripts');
const { checkPlantWalkthrough, walkthroughStates, perturbedPlantInput } = await import('../src/lib/plant/walkthroughChecks');
const { solvePlant } = await import('../src/lib/plant/solver');
const { BASELINE_PLANT_INPUT } = await import('../src/lib/plant/schema');

console.log('\nThe cooling-water story');
await check('every step of the story is still true in the solver', () => {
  assert.deepEqual(checkPlantWalkthrough(), []);
});
await check('six steps, unique audio keys, short enough to record', () => {
  assert.equal(PLANT_WALKTHROUGH.beats.length, 6);
  const keys = PLANT_WALKTHROUGH.beats.map((b) => b.audioKey);
  assert.equal(new Set(keys).size, keys.length);
  for (const s of walkthroughStates(PLANT_WALKTHROUGH)) {
    assert.ok(s.narration.length <= 320, `${s.beatId} narration is ${s.narration.length} characters`);
    assert.doesNotMatch(s.narration, /NaN|undefined|Infinity/);
  }
});
await check('the story ends with the plant back exactly where it started', () => {
  const meddled = perturbedPlantInput();
  assert.notDeepEqual(meddled, BASELINE_PLANT_INPUT);
  const states = walkthroughStates(PLANT_WALKTHROUGH, meddled);
  assert.deepEqual(states[0].input, BASELINE_PLANT_INPUT);
  assert.deepEqual(states.at(-1)!.input, BASELINE_PLANT_INPUT);
  const noReset = { ...PLANT_WALKTHROUGH, beats: [...PLANT_WALKTHROUGH.beats] };
  noReset.beats[0] = { ...noReset.beats[0], inputPatch: undefined };
  assert.ok(checkPlantWalkthrough(noReset).some((p) => /does not reset/.test(p)));
});
await check('your turn has one clear answer, computed by the solver', () => {
  const before = solvePlant(BASELINE_PLANT_INPUT);
  const after = solvePlant(PLANT_YOUR_TURN.apply(structuredClone(BASELINE_PLANT_INPUT)));
  assert.equal(answerYourTurn(PLANT_YOUR_TURN, before, after), 'up');
  const delta = PLANT_YOUR_TURN.measure(after) - PLANT_YOUR_TURN.measure(before);
  assert.ok(Math.abs(delta) >= 2 * PLANT_YOUR_TURN.sameBand, `change ${delta} is too close to "about the same"`);
});

const { buildPlantGibbsSystemPrompt, PlantGibbsUiContextSchema } = await import('../src/lib/plant/gibbs');

console.log('\nGibbs during the walkthrough');
await check('the prompt names the paused step and tells Gibbs to answer briefly, then hand back', () => {
  const ctx = PlantGibbsUiContextSchema.parse({
    mode: 'lab',
    workbenchTab: 'operate',
    focusedUnit: 'r100',
    drawerOpen: false,
    input: BASELINE_PLANT_INPUT,
    baselineInput: null,
    viewingBaseline: false,
    shellMode: 'cutaway',
    colorMode: 'temperature',
    overlays: { flowPath: false, heatPath: false, isolate: false, explode: 0 },
    activePresetId: 'r100',
    walkthroughStep: { title: 'R-100 runs hotter', index: 2, total: 6, narration: 'I have cut the header to half.' },
  });
  const prompt = buildPlantGibbsSystemPrompt(ctx, solvePlant(BASELINE_PLANT_INPUT), 'why does it get hotter?');
  assert.match(prompt, /WALKTHROUGH PAUSED/);
  assert.match(prompt, /R-100 runs hotter/);
  assert.match(prompt, /step 2 of 6/);
});
await check('older clients without a walkthrough step still parse', () => {
  const ok = PlantGibbsUiContextSchema.safeParse({
    mode: 'lab', workbenchTab: 'operate', focusedUnit: 'overview', drawerOpen: false,
    input: BASELINE_PLANT_INPUT, baselineInput: null, viewingBaseline: false, shellMode: 'cutaway',
    colorMode: 'temperature', overlays: { flowPath: false, heatPath: false, isolate: false, explode: 0 },
    activePresetId: 'overview',
  });
  assert.ok(ok.success);
});

console.log('\nRecorded voice');
await check('every step has a manifest entry whose words match the script', () => {
  const file = path.join(process.cwd(), 'src', 'data', 'plant', 'guide-audio-manifest.json');
  assert.ok(fs.existsSync(file), 'run npm run generate:plant-audio');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as { beats: Record<string, { narration: string; audioUrl: string | null }> };
  for (const s of walkthroughStates(PLANT_WALKTHROUGH)) {
    const entry = manifest.beats[`plant_cooling_story/${s.beatId}`];
    assert.ok(entry, `no recording entry for ${s.beatId}`);
    assert.equal(entry.narration, s.narration, `${s.beatId} words changed: run npm run generate:plant-audio`);
    if (entry.audioUrl) {
      assert.ok(fs.existsSync(path.join(process.cwd(), 'public', entry.audioUrl)), `${entry.audioUrl} is missing`);
    }
  }
});
{
  // Caption-only is allowed (a Gemini quota day must not break the build), but never silently.
  const file = path.join(process.cwd(), 'src', 'data', 'plant', 'guide-audio-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as { beats: Record<string, { audioUrl: string | null }> };
  const states = walkthroughStates(PLANT_WALKTHROUGH);
  const silent = states.filter((s) => !manifest.beats[`plant_cooling_story/${s.beatId}`]?.audioUrl).map((s) => s.beatId);
  if (silent.length > 0) {
    console.warn(`  ⚠ ${silent.length} of ${states.length} walkthrough steps have captions only (${silent.join(', ')}): run npm run generate:plant-audio`);
  }
}

console.log(`\n${passed} walkthrough checks passed.`);
