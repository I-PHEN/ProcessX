/**
 * Every setting of the propylene glycol plant that the app itself puts in front of a student, plus
 * random settings drawn from the whole range the sliders allow. Used by validate:engine.
 */
import autopsyCatalogJson from '../../src/data/plant/autopsy-cases.json';
import { PLANT_WALKTHROUGH } from '../../src/data/plant/director-scripts';
import { BASELINE_PLANT_INPUT as B, PlantInputSchema, type PlantAutopsyCasesCatalog, type PlantInput } from '../../src/lib/plant/schema';
import { perturbedPlantInput, walkthroughStates } from '../../src/lib/plant/walkthroughChecks';
import { PREDICT_BANK } from '../../src/lib/predict/bank';

export interface PgCase {
  name: string;
  input: PlantInput;
}

const v102 = B.v102!;

/** The buttons in src/components/plant/PlantArena.tsx (handleTriggerScenario). */
const SCENARIOS: PgCase[] = [
  { name: 'design point', input: B },
  { name: 'button: fouled cooler floods the column', input: { ...B, e100: { ...B.e100, foulingFactor: 0.0026, mColdKgS: 2.2, tColdInC: 26, pluggedTubePct: 30 } } },
  { name: 'button: reaction quenched', input: { ...B, r100: { ...B.r100, branchPreference: 'extinguished', feedTempC: 16 } } },
  { name: 'button: runaway', input: { ...B, r100: { ...B.r100, feedConcMolM3: 4600, feedTempC: 28, coolantFlowKgS: 0.25 } } },
  { name: 'drum bypassed', input: { ...B, v102: { ...v102, inService: false } } },
  { name: 'drum vacuum lost', input: { ...B, v102: { ...v102, vacuumOn: false } } },
  { name: 'drum missing from an old save', input: { r100: B.r100, e100: B.e100, t101: B.t101 } },
  { name: 'a meddled plant', input: perturbedPlantInput() },
];

/** Small, seedable and good enough to spread samples (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function namedPgCases(): PgCase[] {
  const cases = [...SCENARIOS];
  for (const c of (autopsyCatalogJson as PlantAutopsyCasesCatalog).cases) {
    cases.push({ name: `fault case ${c.id}: broken`, input: c.faultyInput }, { name: `fault case ${c.id}: repaired`, input: c.recoveryInput });
  }
  for (const s of walkthroughStates(PLANT_WALKTHROUGH)) cases.push({ name: `story stop ${s.beatId}`, input: s.input });
  for (const t of PREDICT_BANK) {
    if (t.model !== 'plant') continue;
    for (const v of t.values) cases.push({ name: `daily question ${t.id} at ${v}`, input: t.apply(structuredClone(B), v) as PlantInput });
  }
  return cases.map((c) => ({ ...c, input: PlantInputSchema.parse(c.input) }));
}

export function randomPgCases(count: number, seed = 20261224): PgCase[] {
  const r = rng(seed);
  const between = (lo: number, hi: number) => lo + (hi - lo) * r();
  const whole = (lo: number, hi: number) => Math.floor(between(lo, hi + 1));
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  return Array.from({ length: count }, (_, i) => {
    const stages = whole(8, 18);
    const input: PlantInput = {
      r100: {
        feedFlowM3s: between(0.0015, 0.008), feedConcMolM3: between(1500, 5500), feedTempC: between(10, 45),
        coolantFlowKgS: between(0.05, 12), coolantInletTempC: between(5, 38), agitatorRpm: between(0, 240),
        jacketFouling: between(0, 0.002), bafflesInstalled: r() < 0.8, controlMode: pick(['manual', 'auto_pid']),
        tempSetpointC: between(45, 95), pidKc: between(0.02, 1.8), pidTauISec: between(8, 300),
        branchPreference: pick(['ignited', 'extinguished']),
      },
      e100: {
        mColdKgS: between(1, 15), tColdInC: between(10, 36), foulingFactor: between(0, 0.003), baffleCount: whole(3, 14),
        baffleCutPct: between(15, 45), pluggedTubePct: between(0, 60),
        flowArrangement: pick(['counter-current', 'co-current']), tubePasses: pick([1, 2]),
      },
      t101: {
        boilupKmolH: between(140, 520), distillateFrac: between(0.12, 0.55), stages, feedStage: whole(2, stages - 1),
        topPressureBar: between(0.3, 1.2), columnDiameterM: between(1, 3),
      },
      v102: {
        inService: r() < 0.75, drumPressureBar: between(0.1, 1), vacuumOn: r() < 0.85, levelSetPct: between(10, 95),
        demister: pick(['mesh', 'plugged', 'damaged', 'none']), inletDevice: pick(['vane', 'none']), foamingPct: between(0, 100),
      },
    };
    return { name: `random ${i + 1}`, input: PlantInputSchema.parse(input) };
  });
}
