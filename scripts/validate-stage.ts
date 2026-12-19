/**
 * The guided stage: labels read live solver values through typed keys and one formatter; every
 * part, readout, chemical stream and control a script uses is real and in range; the label and
 * particle caps hold on phones.
 *
 *   bun scripts/validate-stage.ts
 */
import assert from 'node:assert/strict';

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

const { formatReadoutValue, formatReadout } = await import('../src/lib/arena/stageReadouts');

console.log('One formatter for every label');
await check('percentages: whole numbers from 10 up, one decimal below', () => {
  assert.equal(formatReadoutValue(0.8756, 'fraction_pct'), '88 %');
  assert.equal(formatReadoutValue(3.2525, 'pct'), '3.3 %');
  assert.equal(formatReadoutValue(27.12, 'pct'), '27 %');
});
await check('temperatures to the degree, power, flow and time to three figures', () => {
  assert.equal(formatReadoutValue(74.57, 'degC'), '75 °C');
  assert.equal(formatReadoutValue(963.78, 'kW'), '964 kW');
  assert.equal(formatReadoutValue(3117.4, 'kg_h'), '3,120 kg/h');
  assert.equal(formatReadoutValue(624.99, 's'), '625 s');
  assert.equal(formatReadoutValue(0.15, 'bar'), '0.15 bar');
});
await check('temperature differences in kelvin, to the degree', () => {
  assert.equal(formatReadoutValue(95.36, 'K'), '95 K');
});
await check('a missing or broken value shows a dash, never NaN', () => {
  assert.equal(formatReadoutValue(null, 'kW'), '—');
  assert.equal(formatReadoutValue(Number.NaN, 'degC'), '—');
  assert.equal(formatReadoutValue(Number.POSITIVE_INFINITY, 'pct'), '—');
});
await check('a registry entry formats through its own label and unit', () => {
  const reg = { 'x.t': { label: 'Reactor', unit: 'degC' as const, read: (r: { t: number }) => r.t } };
  assert.deepEqual(formatReadout(reg, 'x.t', { t: 52.02 }), { key: 'x.t', label: 'Reactor', text: '52 °C' });
});

const { resolveBeatStage, emptyStage } = await import('../src/lib/arena/stageActions');
const { MAX_STAGE_LABELS } = await import('../src/lib/arena/directorTypes');

console.log('\nOne step shows only its own stage');
await check('at most three labels a step, extra ones dropped', () => {
  assert.equal(MAX_STAGE_LABELS, 3);
  const beat = {
    id: 'b', title: 'B', buildNarration: () => '',
    labels: [1, 2, 3, 4].map((i) => ({ at: 'r100', readout: `k${i}` })),
  };
  assert.equal(resolveBeatStage(beat).labels.length, 3);
});
await check('a step without stage actions clears what the step before showed', () => {
  const shown = resolveBeatStage({
    id: 'a', title: 'A', buildNarration: () => '', targetPartId: 'r100:cooling_jacket',
    labels: [{ at: 'r100', readout: 'r100.tempC' }], chemicals: { streams: ['s1'] },
  });
  assert.equal(shown.highlightedPartId, 'r100:cooling_jacket');
  assert.deepEqual(resolveBeatStage({ id: 'b', title: 'B', buildNarration: () => '' }), emptyStage());
  assert.deepEqual(resolveBeatStage(null), emptyStage());
});
await check('an empty chemicals list shows no particles', () => {
  assert.equal(resolveBeatStage({ id: 'c', title: 'C', buildNarration: () => '', chemicals: { streams: [] } }).chemicals, null);
});

const { solvePlant } = await import('../src/lib/plant/solver');
const { BASELINE_PLANT_INPUT } = await import('../src/lib/plant/schema');
const { PLANT_READOUTS, isPlantReadoutKey, formatPlantReadout, buildPlantStageLabels } = await import('../src/lib/plant/stageReadouts');
const { plantStageParts, isPlantPartId, plantPartAnchor, toPlantFrame, plantHighlightFor, PLANT_UNIT_PLACEMENT } = await import('../src/lib/plant/stageAnchors');
const { E100_LIFT } = await import('../src/lib/plant/piping');
const base = solvePlant(BASELINE_PLANT_INPUT);

console.log('\nPlant readouts and anchors');
await check('PlantBay placement table equals the values it used to hard-code', () => {
  assert.deepEqual(PLANT_UNIT_PLACEMENT.r100.position, [-5.4, 0, 0]);
  assert.deepEqual(PLANT_UNIT_PLACEMENT.e100.position, [-0.5, E100_LIFT, 0]);
  assert.equal(PLANT_UNIT_PLACEMENT.e100.yaw, -Math.PI / 2);
  assert.deepEqual(PLANT_UNIT_PLACEMENT.t101.position, [4.8, 0, 0]);
  assert.equal(PLANT_UNIT_PLACEMENT.r100.yaw, 0);
  assert.equal(PLANT_UNIT_PLACEMENT.t101.yaw, 0);
});
await check('every plant readout reads a real number at the design point', () => {
  for (const [key, def] of Object.entries(PLANT_READOUTS)) {
    const v = def.read(base);
    assert.ok(v !== null && Number.isFinite(v), `${key} reads ${v}`);
  }
  assert.ok(isPlantReadoutKey('r100.conversion'));
  assert.ok(!isPlantReadoutKey('r100.nope'));
});
await check('labels show the live value, formatted once', () => {
  assert.equal(formatPlantReadout('r100.conversion', base).text, '88 %');
  assert.equal(formatPlantReadout('e100.hotOutC', base).text, '52 °C');
  const hot = solvePlant({ ...BASELINE_PLANT_INPUT, r100: { ...BASELINE_PLANT_INPUT.r100, coolantFlowKgS: BASELINE_PLANT_INPUT.r100.coolantFlowKgS * 0.5 } });
  assert.notEqual(formatPlantReadout('r100.tempC', hot).text, formatPlantReadout('r100.tempC', base).text);
});
await check('E-100 is turned a quarter: its local +x points along plant +z', () => {
  const [x, y, z] = toPlantFrame('e100', [1, 0, 0]);
  assert.ok(Math.abs(x + 0.5) < 1e-9 && Math.abs(y - 0.25) < 1e-9 && Math.abs(z - 1) < 1e-9, `${x},${y},${z}`);
});
await check('every part anchor sits inside the plant bay', () => {
  assert.ok(plantStageParts().size > 40, `only ${plantStageParts().size} parts`);
  for (const a of plantStageParts().values()) {
    const [x, y, z] = a.position;
    assert.ok(Math.abs(x) <= 14 && y >= 0 && y <= 7 && Math.abs(z) <= 4, `${a.id} at ${a.position.join(',')}`);
  }
  for (const id of ['r100', 'e100', 't101', 'v102', 'r100:cooling_jacket', 't101:feed_nozzle', 'v102:mesh_pad']) {
    assert.ok(isPlantPartId(id), id);
  }
  assert.ok(!isPlantPartId('v102:p101'), 'V-102 lab pipework is not in the plant');
  assert.ok(!isPlantPartId('r100:nope'));
  assert.ok(plantPartAnchor('r100')!.position[1] > plantPartAnchor('r100:vessel_shell')!.position[1]);
});
await check('a part glows only while its unit is in focus', () => {
  assert.equal(plantHighlightFor('r100:cooling_jacket', 'r100'), 'cooling_jacket');
  assert.equal(plantHighlightFor('r100:cooling_jacket', 'overview'), null);
  assert.equal(plantHighlightFor('r100', 'r100'), null);
  assert.equal(plantHighlightFor(null, 'r100'), null);
});
await check('at most three labels, stacked when they share a part', () => {
  const labels = buildPlantStageLabels(
    [
      { at: 'r100', readout: 'r100.tempC' },
      { at: 'r100', readout: 'r100.conversion' },
      { at: 'e100', readout: 'e100.hotOutC' },
      { at: 't101', readout: 't101.pgKgH' },
    ],
    base,
  );
  assert.equal(labels.length, 3);
  assert.notEqual(labels[0].position[1], labels[1].position[1]);
  assert.deepEqual(labels.map((l) => l.title), ['Reactor', 'Conversion', 'Hot out']);
});

const cp = await import('../src/lib/three/chemicalParticles');
const { buildPlantChemicalTracks, isPlantChemicalTrack, PLANT_CHEMICAL_TRACKS } = await import('../src/lib/plant/stageChemicals');

console.log('\nChemical particles');
await check('one colour language: PO orange, water blue, PG green, and entries for methanol and the keys', () => {
  assert.equal(cp.CHEMICAL_COLORS.po, '#f97316');
  assert.equal(cp.CHEMICAL_COLORS.h2o, '#38bdf8');
  assert.equal(cp.CHEMICAL_COLORS.pg, '#22c55e');
  for (const s of cp.CHEMICAL_SPECIES) assert.match(cp.CHEMICAL_COLORS[s], /^#[0-9a-f]{6}$/);
  assert.equal(new Set(Object.values(cp.CHEMICAL_COLORS)).size, cp.CHEMICAL_SPECIES.length);
});
await check('check 5: phones get fewer particles, nobody gets more than the cap', () => {
  const phone = cp.chemicalParticleBudget({ isMobile: true, isConstrained: true, viewportWidth: 375 });
  const tablet = cp.chemicalParticleBudget({ isMobile: true, isConstrained: true, viewportWidth: 768 });
  const laptop = cp.chemicalParticleBudget({ isMobile: false, isConstrained: true, viewportWidth: 1280 });
  const desktop = cp.chemicalParticleBudget({ isMobile: false, isConstrained: false, viewportWidth: 1440 });
  assert.equal(phone, 120);
  assert.ok(phone < tablet && tablet < laptop && laptop < desktop, `${phone} ${tablet} ${laptop} ${desktop}`);
  assert.equal(desktop, cp.MAX_CHEMICAL_PARTICLES);
  assert.ok(cp.MAX_CHEMICAL_PARTICLES <= 480);
});
await check('particles are shared out by path length and never exceed the budget', () => {
  const counts = cp.allocateParticles([1, 3, 0.2], 120);
  assert.ok(counts.reduce((a, b) => a + b, 0) <= 120);
  assert.ok(counts[1] > counts[0] && counts.every((c) => c >= 6));
  assert.deepEqual(cp.allocateParticles([], 120), []);
  assert.ok(cp.allocateParticles(Array(30).fill(1), 120).reduce((a, b) => a + b, 0) <= 120);
});
await check('the colours shown match the mix, even with few particles', () => {
  const mix = cp.normaliseMix({ po: 2, h2o: 5, pg: 3 });
  const n = 200;
  const counts: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const s = cp.pickSpeciesAt(mix, mix, 0, cp.particleSeed(i));
    counts[s] = (counts[s] ?? 0) + 1;
  }
  assert.ok(Math.abs(counts.po / n - 0.2) < 0.02 && Math.abs(counts.pg / n - 0.3) < 0.02, JSON.stringify(counts));
});
await check('along a reacting track the mix turns from the inlet into the outlet', () => {
  const from = cp.normaliseMix({ po: 1 });
  const to = cp.normaliseMix({ pg: 1 });
  assert.equal(cp.pickSpeciesAt(from, to, 0, 0.5), 'po');
  assert.equal(cp.pickSpeciesAt(from, to, 1, 0.5), 'pg');
});
await check('particles fade out before the streams change, then fade the new ones in', () => {
  let f: { shownKey: string | null; level: number } = { shownKey: null, level: 0 };
  const run = (key: string | null, sec: number) => {
    for (let t = 0; t < sec; t += 1 / 60) f = cp.stepParticleFade(f, key, 1 / 60);
  };
  run('a', 1);
  assert.equal(f.shownKey, 'a');
  assert.ok(f.level > 0.95);
  f = cp.stepParticleFade(f, 'b', 1 / 60);
  assert.equal(f.shownKey, 'a', 'old streams stay until faded');
  run('b', 1.5);
  assert.equal(f.shownKey, 'b');
  assert.ok(f.level > 0.9);
  run(null, 1.5);
  assert.deepEqual(f, { shownKey: null, level: 0 });
});
await check('plant tracks follow the solver: PO in R-100 turns into PG', () => {
  assert.ok(isPlantChemicalTrack('r100') && !isPlantChemicalTrack('s4'));
  const tracks = buildPlantChemicalTracks(base, { streams: ['s1', 'r100', 's6'] }, 120);
  assert.deepEqual(tracks.map((t) => t.id), ['s1', 'r100', 's6']);
  assert.ok(tracks.reduce((a, t) => a + t.count, 0) <= 120);
  const r = tracks[1];
  assert.ok((r.from.po ?? 0) > (r.to.po ?? 0), 'less PO leaves than enters');
  assert.ok((r.to.pg ?? 0) > 0 && (r.from.pg ?? 0) === 0, 'PG appears in the reactor');
  const mole = buildPlantChemicalTracks(base, { streams: ['s1'], basis: 'mole' }, 120)[0];
  assert.ok((tracks[0].from.po ?? 0) > (mole.from.po ?? 0), 'by mass, PO shows more than by moles');
  for (const id of PLANT_CHEMICAL_TRACKS) {
    const [t] = buildPlantChemicalTracks(base, { streams: [id] }, 120);
    assert.ok(t.points.length >= 2 && cp.polylineLength(t.points) > 0.3, `${id} has no path`);
    for (const p of t.points) assert.ok(p.every(Number.isFinite), `${id} has a broken point`);
  }
});

const fs = await import('node:fs');

console.log('\nThe stage receives labels and particles');
await check('the persistent stage passes on new labels and particle tracks', () => {
  const provider = fs.readFileSync('src/components/three/PersistentStageProvider.tsx', 'utf8');
  assert.match(provider, /a\.stageLabels !== b\.stageLabels/);
  assert.match(provider, /a\.chemicalTracks !== b\.chemicalTracks/);
  const stage = fs.readFileSync('src/components/three/ModelStage.tsx', 'utf8');
  assert.match(stage, /<StageLabels /);
  assert.match(stage, /<ChemicalParticles /);
});
await check('all particles are one instanced mesh with one material (at most one draw call)', () => {
  const src = fs.readFileSync('src/components/three/ChemicalParticles.tsx', 'utf8');
  assert.equal(src.match(/<instancedMesh/g)?.length, 1);
  assert.doesNotMatch(src, /<mesh[\s>]/);
  assert.match(src, /MAX_CHEMICAL_PARTICLES/);
});

const { PLANT_DIRECTOR_SCRIPTS, PLANT_WALKTHROUGH } = await import('../src/data/plant/director-scripts');
const { checkPlantStageScript } = await import('../src/lib/plant/stageChecks');

console.log('\nCheck 2: every name on stage is real, every control in range');
await check('every plant script passes', () => {
  assert.ok(PLANT_DIRECTOR_SCRIPTS.includes(PLANT_WALKTHROUGH));
  assert.equal(PLANT_DIRECTOR_SCRIPTS.length, 2, 'the story and the your-turn follow-up');
  for (const s of PLANT_DIRECTOR_SCRIPTS) assert.deepEqual(checkPlantStageScript(s), [], s.id);
});
await check('every stop of the story shows labels or chemicals, never more than three labels', () => {
  for (const b of PLANT_WALKTHROUGH.beats) {
    assert.ok((b.labels ?? []).length > 0 || (b.chemicals?.streams ?? []).length > 0, `${b.id} shows nothing`);
    assert.ok((b.labels ?? []).length <= 3, b.id);
  }
});
await check('a broken script is caught, with the step named', () => {
  type AnyBeat = (typeof PLANT_WALKTHROUGH.beats)[number];
  const broken = (patch: Record<string, unknown>) => ({
    ...PLANT_WALKTHROUGH,
    beats: [{ ...PLANT_WALKTHROUGH.beats[0], ...patch } as unknown as AnyBeat],
  });
  const first = (patch: Record<string, unknown>) => checkPlantStageScript(broken(patch)).join('\n');
  assert.match(first({ labels: [{ at: 'r100', readout: 'r100.nope' }] }), /stop_01_job: unknown readout "r100.nope"/);
  assert.match(first({ labels: [{ at: 'r100:nope', readout: 'r100.tempC' }] }), /unknown part "r100:nope"/);
  assert.match(first({ labels: Array(4).fill({ at: 'r100', readout: 'r100.tempC' }) }), /4 labels \(max 3\)/);
  assert.match(first({ chemicals: { streams: ['s9'] } }), /unknown chemical stream "s9"/);
  assert.match(first({ targetPartId: 'v102:mesh_pad' }), /cannot point at "v102:mesh_pad"/);
  assert.match(first({ cameraPreset: 'nowhere' }), /camera view "nowhere"/);
  assert.match(first({ workbenchTab: 'operate', inputPatch: undefined }), /opens the workbench without changing a control/);
  assert.match(first({ workbenchTab: 'nowhere', inputPatch: {} }), /opens unknown workbench tab "nowhere"/);
  assert.match(
    first({ inputPatch: { r100: { ...BASELINE_PLANT_INPUT.r100, coolantFlowKgS: 99 } } }),
    /control out of range \(r100\.coolantFlowKgS\)/,
  );
});

const gibbs = await import('../src/lib/plant/gibbs');

console.log('\nThe workbench is not tied to the camera');
await check("Gibbs's camera tool has no workbench switch", () => {
  const focus = gibbs.PLANT_FUNCTION_DECLARATIONS.find((d) => d.name === 'focus_plant_unit')!;
  assert.ok(focus, 'focus_plant_unit is declared');
  assert.ok(!('workbenchTab' in focus.parameters.properties));
  assert.doesNotMatch(focus.description, /workbench/i);
});
await check('a focus call that still asks for a tab flies the camera and nothing else', () => {
  const ctx = gibbs.PlantGibbsUiContextSchema.parse({
    mode: 'lab', workbenchTab: 'tanks', focusedUnit: 'overview', drawerOpen: false,
    input: BASELINE_PLANT_INPUT, baselineInput: null, viewingBaseline: false, shellMode: 'cutaway',
    colorMode: 'temperature', overlays: { flowPath: false, heatPath: false, isolate: false, explode: 0 },
    activePresetId: 'overview',
  });
  const events: Array<{ type: string; action?: Record<string, unknown> }> = [];
  gibbs.executePlantToolCall(
    'focus_plant_unit',
    { narration: 'Looking at the reactor.', focusedUnit: 'r100', workbenchTab: 'operate' },
    { ctx, workingInput: structuredClone(BASELINE_PLANT_INPUT), touchedUnits: [], touchedTopics: [] },
    (ev) => events.push(ev as never),
  );
  const action = events.find((e) => e.type === 'action')!.action!;
  assert.equal(action.kind, 'focus_plant_unit');
  assert.equal(action.focusedUnit, 'r100');
  assert.ok(!('workbenchTab' in action));
});
await check('the plant page clears the stage when the story ends and never opens the drawer on focus', () => {
  const src = fs.readFileSync('src/components/plant/PlantArena.tsx', 'utf8');
  assert.match(src, /setBeatStage\(resolveBeatStage\(beat\)\)/);
  assert.ok((src.match(/setBeatStage\(emptyStage\(\)\)/g) ?? []).length >= 2, 'cleared on stop and on completion');
  assert.doesNotMatch(src, /action\.workbenchTab/);
  // A step that changes a control shows it: the tab switches; only desktop opens the drawer.
  assert.match(src, /if \(beat\.workbenchTab && beat\.inputPatch\) \{\s*setWorkbenchTab\(beat\.workbenchTab as PlantWorkbenchTab\);\s*if \(!isMobile\) setDrawerOverride\(true\);/);
});

console.log(`\n${passed} stage checks passed.`);
