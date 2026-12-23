/**
 * The plant walkthrough ("Start with Gibbs"): its story must stay true in the solver, its recorded
 * audio must match its words, and Ask Gibbs must resume the voice where it stopped.
 *
 *   bun scripts/validate-walkthrough.ts
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
  assert.equal(toSpoken('On average the liquid spends 625 s in the tank.'), 'On average the liquid spends 625 seconds in the tank.');
  assert.equal(toSpoken('by another 95 K.'), 'by another 95 degrees.');
  assert.equal(toSpoken('the 3 stages and 2 Kelvin'), 'the 3 stages and 2 Kelvin');
});
await check('flow, height and speed after a number are read out in words', () => {
  assert.equal(toSpoken('It moves 14.6 m³/h.'), 'It moves 14.6 cubic meters per hour.');
  assert.equal(toSpoken('here it is 53.3 m.'), 'here it is 53.3 meters.');
  assert.equal(toSpoken('rises at 0.701 m/s.'), 'rises at 0.701 meters per second.');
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

const { PLANT_WALKTHROUGH, PLANT_DIRECTOR_SCRIPTS, say } = await import('../src/data/plant/director-scripts');
const { checkPlantStory, narrationNumberProblems, walkthroughStates, perturbedPlantInput } = await import(
  '../src/lib/plant/walkthroughChecks'
);
const { PLANT_STORY_CLAIMS } = await import('../src/lib/plant/storyClaims');
const { solvePlant } = await import('../src/lib/plant/solver');
const { BASELINE_PLANT_INPUT } = await import('../src/lib/plant/schema');

console.log('\nFollow one molecule');
await check('seven stops in the spec order, one audio key each', () => {
  assert.equal(PLANT_WALKTHROUGH.id, 'plant_molecule_story');
  assert.deepEqual(
    PLANT_WALKTHROUGH.beats.map((b) => b.id),
    ['stop_01_job', 'stop_02_r100', 'stop_03_heat', 'stop_04_e100', 'stop_05_v102', 'stop_06_t101', 'stop_07_your_turn'],
  );
  for (const b of PLANT_WALKTHROUGH.beats) assert.equal(b.audioKey, `${PLANT_WALKTHROUGH.id}/${b.id}`);
});
await check('every claim the story makes is true in the solver (check 1)', () => {
  assert.deepEqual(checkPlantStory(), []);
});
await check('every stop lists its claims, including the headline ones', () => {
  for (const b of PLANT_WALKTHROUGH.beats) assert.ok((PLANT_STORY_CLAIMS[b.id] ?? []).length > 0, `${b.id} has no claims`);
  const all = Object.values(PLANT_STORY_CLAIMS).flat().map((c) => c.says).join('\n');
  for (const must of [/larger share/, /one in six and one in ten/, /bubble point at line pressure/, /more than 80 K/, /bottoms carry the glycol/]) {
    assert.match(all, must);
  }
});
await check('every number spoken is a live readout, written exactly as the labels write it', () => {
  assert.deepEqual(narrationNumberProblems(PLANT_WALKTHROUGH), []);
  const first = walkthroughStates(PLANT_WALKTHROUGH)[0];
  assert.ok(first.narration.includes(say('t101.pgKgH', first.result)), 'stop 1 speaks the PG label value');
  const typed = {
    ...PLANT_WALKTHROUGH,
    beats: [{ ...PLANT_WALKTHROUGH.beats[0], buildNarration: () => 'This plant makes 3117 kilograms an hour.' }],
  };
  assert.match(narrationNumberProblems(typed).join('\n'), /stop_01_job: typed number\(s\) 3117/);
});
await check('short enough to record, chemical names spoken in full, nothing broken', () => {
  for (const script of PLANT_DIRECTOR_SCRIPTS) {
    for (const s of walkthroughStates(script)) {
      assert.ok(s.narration.length <= 320, `${s.beatId} narration is ${s.narration.length} characters`);
      assert.doesNotMatch(s.narration, /NaN|undefined|Infinity|—/);
      assert.doesNotMatch(s.narration, /\bP[OG]\b/, `${s.beatId}: say the chemical names in full`);
    }
  }
});
await check('stop 1 resets the plant and the story ends on the plant as designed', () => {
  const meddled = perturbedPlantInput();
  assert.notDeepEqual(meddled, BASELINE_PLANT_INPUT);
  const states = walkthroughStates(PLANT_WALKTHROUGH, meddled);
  assert.deepEqual(states[0].input, BASELINE_PLANT_INPUT);
  assert.deepEqual(states.at(-1)!.input, BASELINE_PLANT_INPUT);
  const noReset = { ...PLANT_WALKTHROUGH, beats: [...PLANT_WALKTHROUGH.beats] };
  noReset.beats[0] = { ...noReset.beats[0], inputPatch: undefined };
  assert.ok(checkPlantStory(noReset).some((p) => /stop 1 does not reset/.test(p)));
});
await check('a claim the model no longer supports fails the check', () => {
  const warm = { ...PLANT_WALKTHROUGH, beats: [...PLANT_WALKTHROUGH.beats] };
  warm.beats[0] = {
    ...warm.beats[0],
    inputPatch: { ...warm.beats[0].inputPatch, r100: { ...BASELINE_PLANT_INPUT.r100, feedTempC: 35 } },
  };
  assert.match(checkPlantStory(warm).join('\n'), /stop_02_r100: "Between one in six and one in ten/);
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

const { PLANT_COOLING_CHALLENGE, PLANT_COOLING_FOLLOW_UP, scoreYourTurn, coolingWaterAt } = await import(
  '../src/data/plant/director-scripts'
);
const { checkPlantYourTurn } = await import('../src/lib/plant/walkthroughChecks');
const { PLANT_YOUR_TURN_CLAIMS } = await import('../src/lib/plant/storyClaims');

console.log('\nYour turn: half the cooling water');
await check('the follow-up walks back through the same units, one audio key each', () => {
  assert.equal(PLANT_COOLING_CHALLENGE.followUp, PLANT_COOLING_FOLLOW_UP);
  assert.deepEqual(PLANT_DIRECTOR_SCRIPTS, [PLANT_WALKTHROUGH, PLANT_COOLING_FOLLOW_UP]);
  assert.deepEqual(
    PLANT_COOLING_FOLLOW_UP.beats.map((b) => b.cameraPreset),
    ['r100', 'e100', 'v102', 't101', 'overview'],
  );
  for (const b of PLANT_COOLING_FOLLOW_UP.beats) assert.equal(b.audioKey, `${PLANT_COOLING_FOLLOW_UP.id}/${b.id}`);
});
await check('every claim the follow-up makes is true in the solver, every number is live (check 1)', () => {
  assert.deepEqual(checkPlantYourTurn(), []);
  for (const b of PLANT_COOLING_FOLLOW_UP.beats) assert.ok((PLANT_YOUR_TURN_CLAIMS[b.id] ?? []).length > 0, b.id);
});
await check('three predictions, each answered by the solver, all true at half cooling', () => {
  assert.deepEqual(PLANT_COOLING_CHALLENGE.claims.map((c) => c.id), ['r100_hotter', 'v102_more_vapour', 't101_off_spec']);
  const before = solvePlant(BASELINE_PLANT_INPUT);
  const after = solvePlant({ ...BASELINE_PLANT_INPUT, ...coolingWaterAt(0.5) });
  const rows = scoreYourTurn(PLANT_COOLING_CHALLENGE, { r100_hotter: true, v102_more_vapour: false, t101_off_spec: true }, before, after);
  assert.deepEqual(rows.map((r) => r.truth), [true, true, true]);
  assert.deepEqual(rows.map((r) => r.right), [true, false, true]);
  assert.deepEqual(rows.map((r) => [r.before, r.after]), [['75 °C', '83 °C'], ['3.3 %', '5.5 %'], ['91 %', '86 %']]);
});
await check('only the cut changes a control and shows the workbench; putting the water back restores the design', () => {
  const [cut, ...rest] = PLANT_COOLING_FOLLOW_UP.beats;
  assert.equal(cut.workbenchTab, 'operate');
  assert.ok(cut.inputPatch);
  for (const b of rest) assert.ok(!b.workbenchTab && !b.inputPatch, b.id);
  const halved = { ...BASELINE_PLANT_INPUT, ...coolingWaterAt(0.5) };
  assert.equal(halved.r100.coolantFlowKgS, BASELINE_PLANT_INPUT.r100.coolantFlowKgS / 2);
  assert.equal(halved.e100.mColdKgS, BASELINE_PLANT_INPUT.e100.mColdKgS / 2);
  assert.deepEqual(PLANT_COOLING_CHALLENGE.restore(halved), BASELINE_PLANT_INPUT);
});
await check('a cut too small to matter fails the follow-up check', () => {
  const weak = { ...PLANT_COOLING_FOLLOW_UP, beats: [...PLANT_COOLING_FOLLOW_UP.beats] };
  weak.beats[0] = { ...weak.beats[0], inputPatch: coolingWaterAt(0.95) };
  const problems = checkPlantYourTurn({ ...PLANT_COOLING_CHALLENGE, followUp: weak }).join('\n');
  assert.match(problems, /beat_01_r100: "R-100 passes its/);
  assert.match(problems, /should happen but does not/);
});

console.log('\nThe plant page');
await check('analytics and the first win fire exactly as before', () => {
  const src = fs.readFileSync('src/components/plant/PlantArena.tsx', 'utf8');
  assert.equal(src.match(/track\('walkthrough_start', \{ plant: 'pg' \}\)/g)?.length, 1);
  assert.equal(src.match(/track\('walkthrough_complete', \{ plant: 'pg' \}\)/g)?.length, 1);
  assert.match(src, /if \(script\.id === PLANT_WALKTHROUGH\.id\) \{\s*track\('walkthrough_complete', \{ plant: 'pg' \}\);/);
  assert.equal(src.match(/recordWin\('walkthrough'\)/g)?.length, 1);
  assert.match(src, /if \(recordWin\('walkthrough'\)\.first\) track\('first_win', \{ source: 'walkthrough' \}\);\s*endWalkthrough\(\);/);
});
await check('the cut plays the follow-up, and the old feed question is gone', () => {
  const src = fs.readFileSync('src/components/plant/PlantArena.tsx', 'utf8');
  assert.match(src, /director\.playScript\(PLANT_COOLING_CHALLENGE\.followUp, 0\)/);
  assert.match(src, /script\.id === PLANT_COOLING_CHALLENGE\.followUp\.id/);
  assert.doesNotMatch(src, /PLANT_YOUR_TURN\b/);
  const data = fs.readFileSync('src/data/plant/director-scripts.ts', 'utf8');
  assert.doesNotMatch(data, /feed_up_flooding|answerYourTurn|YourTurnQuestion/);
  assert.ok(!fs.existsSync('src/components/plant/YourTurnSheet.tsx'), 'one your-turn sheet, not two');
  const sheet = fs.readFileSync('src/components/arena/YourTurnSheet.tsx', 'utf8');
  assert.match(sheet, /if \(phase === 'watching'\) return null;/);
  assert.match(sheet, /\{restoreLabel\}/);
});

console.log('\nRecorded voice (check 3)');
const manifestFile = path.join(process.cwd(), 'src', 'data', 'plant', 'guide-audio-manifest.json');
type ManifestEntry = { narration: string; audioUrl: string | null; textHash: string };
const readManifest = () =>
  JSON.parse(fs.readFileSync(manifestFile, 'utf8')) as { voice: string; beats: Record<string, ManifestEntry> };
const allSteps = () =>
  PLANT_DIRECTOR_SCRIPTS.flatMap((script) => walkthroughStates(script).map((s) => ({ ...s, key: `${script.id}/${s.beatId}` })));

await check('every step has a manifest entry whose words match the script', () => {
  assert.ok(fs.existsSync(manifestFile), 'run npm run generate:plant-audio');
  const manifest = readManifest();
  for (const s of allSteps()) {
    const entry = manifest.beats[s.key];
    assert.ok(entry, `no recording entry for ${s.key}`);
    assert.equal(entry.narration, s.narration, `${s.key} words changed: run npm run generate:plant-audio`);
    if (entry.audioUrl) {
      assert.ok(fs.existsSync(path.join(process.cwd(), 'public', entry.audioUrl)), `${entry.audioUrl} is missing`);
    }
  }
});
await check('every recording was made from these exact spoken words (text hash)', () => {
  const manifest = readManifest();
  for (const s of allSteps()) {
    const entry = manifest.beats[s.key];
    const hash = createHash('sha256').update(`${manifest.voice}:${toSpoken(s.narration)}`).digest('hex').slice(0, 16);
    assert.equal(entry.textHash, hash, `${s.key} was recorded from other words: run npm run generate:plant-audio`);
  }
});
await check('no recording is left over from a step that no longer exists', () => {
  const manifest = readManifest();
  const live = new Set(allSteps().map((s) => s.key));
  assert.deepEqual(Object.keys(manifest.beats).filter((k) => !live.has(k)), []);
  const dir = path.join(process.cwd(), 'public', 'audio', 'guide-plant');
  const used = new Set(Object.values(manifest.beats).map((e) => e.audioUrl).filter(Boolean));
  const files = fs.existsSync(dir)
    ? fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.wav'))
    : [];
  const orphans = files.map((f) => `/audio/guide-plant/${f.replace(/\\/g, '/')}`).filter((u) => !used.has(u));
  assert.deepEqual(orphans, [], 'delete WAVs no step uses');
});
{
  // Caption-only is allowed (a Gemini quota day must not break the build), but never silently.
  const manifest = readManifest();
  const steps = allSteps();
  const silent = steps.filter((s) => !manifest.beats[s.key]?.audioUrl).map((s) => s.key);
  if (silent.length > 0) {
    console.warn(`  ⚠ ${silent.length} of ${steps.length} walkthrough steps have captions only (${silent.join(', ')}): run npm run generate:plant-audio`);
  }
}

console.log(`\n${passed} walkthrough checks passed.`);
