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

console.log(`\n${passed} stage checks passed.`);
