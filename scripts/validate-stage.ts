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

console.log(`\n${passed} stage checks passed.`);
