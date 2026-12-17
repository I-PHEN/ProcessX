# Phase 3 · Piece 3: Daily Predict — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Three predictions a day, the same for everyone, on a weekly topic: the student predicts what one change will do, sees the truth computed by the real simulator, and learns why, with a shareable result and a count of who played today.

**Architecture:** A bank of 24 question templates (6 per topic, 4 variants each) sits on top of the existing plant and pump solvers. A pure, seeded schedule picks each day's three questions from the week's topic. Truth and scoring are computed by the solver on the client for the reveal and again on the server when a signed-in student's result is saved, so the client is never trusted. A `/predict` page runs predict → reveal → why for each question, then shows the result. Home's Today card switches from the shift of the day to Daily Predict.

**Tech Stack:** Next.js 16.1 App Router, React 19, TypeScript, Postgres via `pg`, zod, bun for checks. Solvers: `solvePlant` (`src/lib/plant/solver.ts`, about 0.2 ms) and `solvePump` (`src/lib/pump/solver.ts`).

**Design document:** `docs/superpowers/specs/2026-12-16-phase-3-comeback-loop-design.md` § 6.

## Global Constraints

- Every true answer is computed by a solver, never typed. The server recomputes it before storing anything.
- Same three questions for everyone on a UTC day (`YYYY-MM-DD`); one topic per week, in this order, repeating: heat transfer → reactors → separations → fluid flow. Weeks start on Mondays; week 0 starts on 2026-01-05.
- Each question: one clear change, one quantity to predict by dragging the end of a line on a small graph, then a confidence tap (guess / fairly / very).
- Reveal leads with the graph (guess against truth), then the equation with the driving term highlighted, then two or three sentences of why. Each question also links to the unit in 3D.
- Result: three squares (green close, yellow near, red off) with no answers in them, accuracy, "Share my result" (WhatsApp-friendly text), and "N students played today".
- Guests can play; results stay on the device. Finishing counts as a win (`recordWin('predict')`), which brings piece 2's sign-in ask.
- Count `predict_complete` with `{ day, score }`.
- Calm, serious tone. No confetti, coins or streak flames.
- Phones first: works at 375 px; the graph handle works by touch, mouse and keyboard.
- Home must stay light: the Today card must not import the solvers.
- Keep every existing check green and `perf:budget` unchanged.
- Do not edit `.github/workflows/*`.
- On Windows link `node_modules` into a worktree with `cmd /c mklink /J node_modules C:\Users\Michael\flowsheet\node_modules`; before removing a worktree delete its `.next` and run `cmd /c rmdir node_modules`.
- Local test database: `cd C:/tmp/pgtest && node node_modules/@electric-sql/pglite-socket/dist/scripts/server.js -p 5433 -m 20`; `TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable'`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Out of scope (follow-ups)

- "See it in 3D" opens the unit; replaying the exact change inside the 3D unit is a follow-up.
- The optional Gibbs follow-up question after each answer.
- Showing a school name when ten or more players share an email domain.

## File map

| File | Status | Responsibility |
|---|---|---|
| `src/lib/predict/types.ts` | new | Template, question, band and record types |
| `src/lib/predict/bank.ts` | new | The 24 templates. Imports schema types and constants only, never solvers |
| `src/lib/predict/schedule.ts` | new | Topics, weekly topic, the day's three questions, template lookup |
| `src/lib/predict/scoring.ts` | new | Bands, accuracy, share text |
| `src/lib/predict/solve.ts` | new | Runs a question through its solver; grades a submission |
| `src/lib/predict/store.ts` | new | Device storage for today's record |
| `scripts/validate-predict.ts` | new | `npm run validate:predict` |
| `db/migrations/0005_predict.sql` | new | `px_predict_result` |
| `src/app/api/predict/route.ts` | new | `POST` save (recomputed), `GET` players today |
| `src/components/predict/PredictGraph.tsx` | new | Drag-the-line graph and the reveal |
| `src/components/predict/EquationLine.tsx` | new | Equation with one highlighted term |
| `src/components/predict/PredictResult.tsx` | new | Squares, accuracy, share, players |
| `src/components/predict/PredictFlow.tsx` | new | The three-question flow |
| `src/components/predict/PredictPageClient.tsx` | new | Loads the flow on the client only |
| `src/app/predict/page.tsx` | new | `/predict` |
| `src/components/home/TodayCard.tsx` | modify | Daily Predict instead of the shift |
| `src/components/cover/YourPlantCard.tsx` | modify | "Today's prediction · 3 min" link for returning guests |
| `package.json` | modify | `validate:predict` |

---

### Task 1: The question bank and its truth check

**Files:**
- Create: `src/lib/predict/types.ts`, `src/lib/predict/bank.ts`, `src/lib/predict/solve.ts`, `scripts/validate-predict.ts`
- Modify: `package.json` (add `"validate:predict": "bun scripts/validate-predict.ts",` after `validate:front-door`)

**Interfaces:**
- Produces (`types.ts`): `Topic`, `Band`, `Confidence`, `PredictTemplate`, `PredictQuestion`, `SolvedQuestion`, `PredictAnswer`, `PredictRecord` (exact shapes below).
- Produces (`bank.ts`): `PREDICT_BANK: readonly PredictTemplate[]` (24 entries, 6 per topic).
- Produces (`solve.ts`): `solveQuestion(q: PredictQuestion): SolvedQuestion`, `templateById(id: string): PredictTemplate` (throws on an unknown id).

- [ ] **Step 1: Types**

Create `src/lib/predict/types.ts`:

```ts
/** Daily Predict: three predictions a day, answered by the real solvers. */
import type { PlantInput, PlantResult } from '@/lib/plant/schema';
import type { PumpInput, PumpResult } from '@/lib/pump/schema';

export type Topic = 'heat-transfer' | 'reactors' | 'separations' | 'fluid-flow';
export type Band = 'green' | 'yellow' | 'red';
export type Confidence = 'guess' | 'fairly' | 'very';

interface TemplateBase {
  id: string;
  topic: Topic;
  /** Four variants of the change; each must give a clear answer (checked by validate:predict). */
  values: readonly [number, number, number, number];
  /** The change, as one sentence: "The cooling water flow to E-100 doubles." */
  change: (v: number) => string;
  /** What to predict: "Where does the product leaving E-100 go?" */
  question: string;
  /** Axis label and unit of the predicted quantity. */
  measureLabel: string;
  unit: string;
  decimals: number;
  /** The graph's value range; both the start and every answer lie inside it. */
  range: readonly [number, number];
  /** Within `green` of the truth is close; within `yellow` is near; else off. Same unit as the measure. */
  bands: { green: number; yellow: number };
  equation: { text: string; highlight: string };
  /** Two or three sentences, built from the real numbers. */
  why: (before: number, after: number, v: number) => string;
  /** Where to see the unit in 3D. */
  unitHref: string;
}

export type PredictTemplate =
  | (TemplateBase & { model: 'plant'; apply: (input: PlantInput, v: number) => PlantInput; measure: (r: PlantResult) => number })
  | (TemplateBase & { model: 'pump'; apply: (input: PumpInput, v: number) => PumpInput; measure: (r: PumpResult) => number });

/** One of today's three. `value` is one of the template's four variants. */
export interface PredictQuestion {
  index: 0 | 1 | 2;
  templateId: string;
  value: number;
}

export interface SolvedQuestion extends PredictQuestion {
  template: PredictTemplate;
  before: number;
  after: number;
}

export interface PredictAnswer {
  index: 0 | 1 | 2;
  guess: number;
  confidence: Confidence;
}

/** What this device keeps for a day. */
export interface PredictRecord {
  day: string;
  answers: PredictAnswer[];
  bands: Band[];
  completedAt: number | null;
  uploaded: boolean;
}
```

- [ ] **Step 2: Write the failing check**

Create `scripts/validate-predict.ts`:

```ts
/**
 * Daily Predict: every question in the bank is answered by the real solvers with a clear change,
 * the schedule is the same for everyone and never repeats within a week, and grading is honest.
 *
 *   bun scripts/validate-predict.ts
 *   TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable bun scripts/validate-predict.ts
 */
import assert from 'node:assert/strict';
import { PREDICT_BANK } from '../src/lib/predict/bank';
import { solveQuestion } from '../src/lib/predict/solve';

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

console.log(`\n${passed} daily predict checks passed.`);
```

Add `"validate:predict": "bun scripts/validate-predict.ts",` to `package.json` after `validate:front-door`.

- [ ] **Step 3: Run to see it fail**

Run: `npm run validate:predict`
Expected: FAIL, `Cannot find module '../src/lib/predict/bank'`.

- [ ] **Step 4: The bank**

Create `src/lib/predict/bank.ts`. The numbers in the comments were measured with the solvers on 2026-12-17; the check above keeps them honest.

```ts
/**
 * The Daily Predict bank: 24 questions over the real plant and pump solvers, six per topic, four
 * variants each. Only types and constants are imported here (no solver code), so Home can list
 * today's questions without loading a solver.
 */
import { BASELINE_V102_INPUT, type PlantInput } from '@/lib/plant/schema';
import type { PumpInput } from '@/lib/pump/schema';
import type { PredictTemplate } from './types';

const pct = (v: number) => `${Math.round(Math.abs(v - 1) * 100)} %`;
/** "doubles", "drops to half", "rises by 20 %", "falls by 10 %". */
const scale = (v: number) => (v === 2 ? 'doubles' : v === 0.5 ? 'drops to half' : v > 1 ? `rises by ${pct(v)}` : `falls by ${pct(v)}`);
/** "rises by 4 °C", "falls by 15 points". */
const shift = (v: number, unit: string) => `${v > 0 ? 'rises' : 'falls'} by ${Math.abs(v)} ${unit}`;
const n = (x: number, d: number) => x.toFixed(d);

const e100 = (i: PlantInput, patch: Partial<PlantInput['e100']>): PlantInput => ({ ...i, e100: { ...i.e100, ...patch } });
const r100 = (i: PlantInput, patch: Partial<PlantInput['r100']>): PlantInput => ({ ...i, r100: { ...i.r100, ...patch } });
const t101 = (i: PlantInput, patch: Partial<PlantInput['t101']>): PlantInput => ({ ...i, t101: { ...i.t101, ...patch } });
const v102 = (i: PlantInput, patch: Partial<NonNullable<PlantInput['v102']>>): PlantInput => ({
  ...i,
  v102: { ...(i.v102 ?? BASELINE_V102_INPUT), ...patch },
});
const pump = (i: PumpInput, patch: Partial<PumpInput>): PumpInput => ({ ...i, ...patch });

const HT = { topic: 'heat-transfer', model: 'plant', unitHref: '/plant' } as const;
const RX = { topic: 'reactors', model: 'plant', unitHref: '/plant' } as const;
const SEP = { topic: 'separations', model: 'plant', unitHref: '/plant' } as const;
const FL = { topic: 'fluid-flow', model: 'pump', unitHref: '/lab/pump' } as const;

export const PREDICT_BANK: readonly PredictTemplate[] = [
  // ── Heat transfer ────────────────────────────────────────────────────────────────────────
  {
    ...HT,
    id: 'hx_cw_flow', // S-3 52.0 °C → 57.9 / 54.3 / 49.2 / 47.6
    values: [0.5, 0.75, 1.5, 2],
    change: (v) => `The cooling water flow to E-100 ${scale(v)}.`,
    question: 'Where does the product leaving E-100 go?',
    measureLabel: 'Product out of E-100', unit: '°C', decimals: 1,
    range: [40, 65], bands: { green: 1, yellow: 2.5 },
    equation: { text: 'Q = U · A · ΔTlm', highlight: 'ΔTlm' },
    apply: (i, v) => e100(i, { mColdKgS: i.e100.mColdKgS * v }),
    measure: (r) => r.e100.tHotOutC,
    why: (b, a) =>
      a > b
        ? `Less water warms up more as it passes, so the gap to the product (ΔTlm) shrinks and less heat leaves: ${n(b, 1)} → ${n(a, 1)} °C.`
        : `More water stays colder, which widens ΔTlm, so more heat leaves the product: ${n(b, 1)} → ${n(a, 1)} °C. Each extra kilogram of water helps a little less.`,
  },
  {
    ...HT,
    id: 'hx_cw_temp', // 52.0 → 50.2 / 51.1 / 53.4 / 54.8
    values: [-6, -3, 4, 8],
    change: (v) => `The cooling water reaching E-100 ${shift(v, '°C')}.`,
    question: 'Where does the product leaving E-100 go?',
    measureLabel: 'Product out of E-100', unit: '°C', decimals: 1,
    range: [45, 60], bands: { green: 0.4, yellow: 1 },
    equation: { text: 'Q = U · A · ΔTlm', highlight: 'ΔTlm' },
    apply: (i, v) => e100(i, { tColdInC: i.e100.tColdInC + v }),
    measure: (r) => r.e100.tHotOutC,
    why: (b, a) =>
      `The temperature gap between product and water (ΔTlm) drives the heat. ${a > b ? 'Warmer water narrows it' : 'Colder water widens it'}, so the product leaves at ${n(a, 1)} °C instead of ${n(b, 1)} °C. The product moves by less than the water did.`,
  },
  {
    ...HT,
    id: 'hx_fouling', // duty 263 kW → 279 / 248 / 223 / 203
    values: [0, 2, 4, 6],
    change: (v) => (v === 0 ? 'E-100 is cleaned: the fouling layer is gone.' : `The fouling layer inside E-100 grows to ${v}× today's.`),
    question: 'What happens to the heat E-100 removes?',
    measureLabel: 'Heat removed by E-100', unit: 'kW', decimals: 0,
    range: [150, 300], bands: { green: 6, yellow: 15 },
    equation: { text: '1/U = 1/hᵢ + R_f + 1/hₒ', highlight: 'R_f' },
    apply: (i, v) => e100(i, { foulingFactor: i.e100.foulingFactor * v }),
    measure: (r) => r.e100.dutyKW,
    why: (b, a) =>
      `Fouling adds a resistance R_f in series with both films, so U ${a < b ? 'falls' : 'rises'} and the duty goes from ${n(b, 0)} to ${n(a, 0)} kW. A thin layer of scale costs real heat.`,
  },
  {
    ...HT,
    id: 'hx_plugged', // 52.0 → 52.9 / 54.0 / 55.1 / 56.6
    values: [10, 20, 30, 40],
    change: (v) => `${v} % of E-100's tubes are plugged.`,
    question: 'Where does the product leaving E-100 go?',
    measureLabel: 'Product out of E-100', unit: '°C', decimals: 1,
    range: [48, 60], bands: { green: 0.4, yellow: 1 },
    equation: { text: 'Q = U · A · ΔTlm', highlight: 'A' },
    apply: (i, v) => e100(i, { pluggedTubePct: v }),
    measure: (r) => r.e100.tHotOutC,
    why: (b, a) =>
      `Plugged tubes take away area A, so less heat crosses and the product leaves warmer: ${n(b, 1)} → ${n(a, 1)} °C. The open tubes carry more water each, which wins a little of it back.`,
  },
  {
    ...HT,
    id: 'r_jacket_flow', // R-100 74.6 → 83.4 / 78.4 / 71.4 / 68.4
    values: [0.5, 0.75, 1.25, 1.5],
    change: (v) => `The coolant flow through R-100's jacket ${scale(v)}.`,
    question: 'Where does the reactor temperature go?',
    measureLabel: 'R-100 temperature', unit: '°C', decimals: 1,
    range: [60, 90], bands: { green: 1, yellow: 2.5 },
    equation: { text: 'Q_removed = U · A · (T − T_c)', highlight: '(T − T_c)' },
    apply: (i, v) => r100(i, { coolantFlowKgS: i.r100.coolantFlowKgS * v }),
    measure: (r) => r.r100.tempC,
    why: (b, a) =>
      a > b
        ? `Less coolant warms up more in the jacket, so it removes less heat; a hotter reaction makes more heat, and the reactor settles higher: ${n(b, 1)} → ${n(a, 1)} °C.`
        : `More coolant stays colder and removes more heat, so the reactor settles lower: ${n(b, 1)} → ${n(a, 1)} °C. The reaction slows as it cools, which limits the drop.`,
  },
  {
    ...HT,
    id: 'r_jacket_temp', // 74.6 → 71.3 / 73.0 / 76.0 / 77.4
    values: [-6, -3, 3, 6],
    change: (v) => `The coolant entering R-100's jacket ${shift(v, '°C')}.`,
    question: 'Where does the reactor temperature go?',
    measureLabel: 'R-100 temperature', unit: '°C', decimals: 1,
    range: [65, 85], bands: { green: 0.6, yellow: 1.5 },
    equation: { text: 'Q_removed = U · A · (T − T_c)', highlight: 'T_c' },
    apply: (i, v) => r100(i, { coolantInletTempC: i.r100.coolantInletTempC + v }),
    measure: (r) => r.r100.tempC,
    why: (b, a) =>
      `The jacket removes heat in proportion to T − T_c. ${a > b ? 'Warmer coolant' : 'Colder coolant'} moves the balance point, and the reactor settles at ${n(a, 1)} °C instead of ${n(b, 1)} °C, by about half the coolant's change.`,
  },
  // ── Reactors ─────────────────────────────────────────────────────────────────────────────
  {
    ...RX,
    id: 'r_feed_flow_conv', // conversion 87.6 % → 83.6 / 86.4 / 88.7 / 89.4
    values: [0.75, 0.9, 1.15, 1.3],
    change: (v) => `The feed flow into R-100 ${scale(v)}.`,
    question: 'What happens to the conversion in R-100?',
    measureLabel: 'R-100 conversion', unit: '%', decimals: 1,
    range: [75, 95], bands: { green: 0.5, yellow: 1.5 },
    equation: { text: 'X = Da / (1 + Da),  Da = k · τ,  τ = V / Q', highlight: 'τ = V / Q' },
    apply: (i, v) => r100(i, { feedFlowM3s: i.r100.feedFlowM3s * v }),
    measure: (r) => r.r100.conversion * 100,
    why: (b, a) =>
      a < b
        ? `Less feed means a longer residence time τ = V/Q, but it also brings less reacting heat, so the reactor runs cooler and k drops. Here the cooling wins: ${n(b, 1)} → ${n(a, 1)} %.`
        : `More feed shortens τ = V/Q, but it carries more reacting heat, so the reactor runs hotter and k rises faster than τ falls: ${n(b, 1)} → ${n(a, 1)} %.`,
  },
  {
    ...RX,
    id: 'r_feed_conc_T', // 74.6 → 21.4 / 22.0 / 84.0 / 91.8 (extinction below)
    values: [0.8, 0.9, 1.1, 1.2],
    change: (v) => `The propylene oxide in the feed ${scale(v)}.`,
    question: 'Where does the reactor temperature go?',
    measureLabel: 'R-100 temperature', unit: '°C', decimals: 1,
    range: [0, 100], bands: { green: 3, yellow: 8 },
    equation: { text: 'Q_gen = (−ΔH) · r · V', highlight: 'r' },
    apply: (i, v) => r100(i, { feedConcMolM3: i.r100.feedConcMolM3 * v }),
    measure: (r) => r.r100.tempC,
    why: (b, a) =>
      a < b - 20
        ? `A weaker feed releases too little heat to keep the reaction going, so the reactor drops off its hot steady state and goes out: ${n(b, 1)} → ${n(a, 1)} °C. Exothermic reactors can have two steady states.`
        : `A richer feed releases more heat per litre, and a hotter reaction runs faster still: ${n(b, 1)} → ${n(a, 1)} °C.`,
  },
  {
    ...RX,
    id: 'r_feed_temp_conv', // 87.6 % → 2.5 / 4.1 / 91.5 / 93.8 (extinction below)
    values: [-10, -5, 5, 10],
    change: (v) => `The feed entering R-100 ${shift(v, '°C')}.`,
    question: 'What happens to the conversion in R-100?',
    measureLabel: 'R-100 conversion', unit: '%', decimals: 1,
    range: [0, 100], bands: { green: 1.5, yellow: 5 },
    equation: { text: 'k = A · e^(−Ea/RT)', highlight: 'e^(−Ea/RT)' },
    apply: (i, v) => r100(i, { feedTempC: i.r100.feedTempC + v }),
    measure: (r) => r.r100.conversion * 100,
    why: (b, a) =>
      a < b - 20
        ? `A colder feed pulls the reactor below the point where the reaction can sustain itself, so it goes out and conversion collapses: ${n(b, 1)} → ${n(a, 1)} %.`
        : `A warmer feed lifts the reactor temperature, and k grows exponentially with temperature: ${n(b, 1)} → ${n(a, 1)} %.`,
  },
  {
    ...RX,
    id: 'r_rpm_T', // 74.6 → 78.2 / 76.1 / 73.5 / 72.8
    values: [0.5, 0.75, 1.25, 1.5],
    change: (v) => `R-100's agitator speed ${scale(v)}.`,
    question: 'Where does the reactor temperature go?',
    measureLabel: 'R-100 temperature', unit: '°C', decimals: 1,
    range: [68, 82], bands: { green: 0.4, yellow: 1 },
    equation: { text: 'hᵢ ∝ N^(2/3)', highlight: 'N^(2/3)' },
    apply: (i, v) => r100(i, { agitatorRpm: i.r100.agitatorRpm * v }),
    measure: (r) => r.r100.tempC,
    why: (b, a) =>
      `Stirring sets the inside film coefficient, which grows with speed to the two-thirds power. ${a < b ? 'Faster stirring moves more heat into the jacket' : 'Slower stirring moves less heat into the jacket'}: ${n(b, 1)} → ${n(a, 1)} °C.`,
  },
  {
    ...RX,
    id: 'r_fouling_T', // 74.6 → 76.8 / 80.3 / 83.1 / 85.4
    values: [2, 4, 6, 8],
    change: (v) => `Scale on R-100's jacket wall grows to ${v}× today's.`,
    question: 'Where does the reactor temperature go?',
    measureLabel: 'R-100 temperature', unit: '°C', decimals: 1,
    range: [72, 90], bands: { green: 0.8, yellow: 2 },
    equation: { text: '1/U = 1/hᵢ + R_f + 1/h_j', highlight: 'R_f' },
    apply: (i, v) => r100(i, { jacketFouling: i.r100.jacketFouling * v }),
    measure: (r) => r.r100.tempC,
    why: (b, a) =>
      `Scale adds resistance R_f between the reaction and the coolant, so less heat leaves and the reactor runs hotter: ${n(b, 1)} → ${n(a, 1)} °C. This is how a reactor drifts toward its limit over months.`,
  },
  {
    ...RX,
    id: 'r_feed_flow_T', // 74.6 → 66.6 / 71.8 / 77.9 / 80.6
    values: [0.75, 0.9, 1.15, 1.3],
    change: (v) => `The feed flow into R-100 ${scale(v)}.`,
    question: 'Where does the reactor temperature go?',
    measureLabel: 'R-100 temperature', unit: '°C', decimals: 1,
    range: [60, 88], bands: { green: 1, yellow: 2.5 },
    equation: { text: 'Q_gen = (−ΔH) · F_A0 · X', highlight: 'F_A0' },
    apply: (i, v) => r100(i, { feedFlowM3s: i.r100.feedFlowM3s * v }),
    measure: (r) => r.r100.tempC,
    why: (b, a) =>
      `The heat released is set by how much reactant arrives, F_A0. ${a > b ? 'More feed releases more heat than the jacket can take at the old temperature' : 'Less feed releases less heat'}, so the reactor settles at ${n(a, 1)} °C instead of ${n(b, 1)} °C.`,
  },
  // ── Separations ──────────────────────────────────────────────────────────────────────────
  {
    ...SEP,
    id: 'v_pressure_vap', // vapour 3.25 mol % → 4.43 / 2.29 / 1.47 / 0.10
    values: [0.75, 1.25, 1.5, 2],
    change: (v) => `The pressure in the V-102 flash drum ${scale(v)}.`,
    question: 'How much of the feed flashes to vapour?',
    measureLabel: 'V-102 vapour', unit: 'mol %', decimals: 2,
    range: [0, 8], bands: { green: 0.3, yellow: 0.8 },
    equation: { text: 'K = P^sat / P', highlight: '/ P' },
    apply: (i, v) => v102(i, { drumPressureBar: (i.v102 ?? BASELINE_V102_INPUT).drumPressureBar * v }),
    measure: (r) => r.v102?.vapourMolPct ?? 0,
    why: (b, a) =>
      `Each component's K is its vapour pressure over the drum pressure. ${a > b ? 'Lower pressure raises every K, so more liquid flashes' : 'Higher pressure lowers every K, so less liquid flashes'}: ${n(b, 2)} → ${n(a, 2)} mol %.`,
  },
  {
    ...SEP,
    id: 't_boilup_flood', // flood 70.6 % → 63.2 / 66.6 / 75.7 / 80.9
    values: [0.8, 0.9, 1.1, 1.2],
    change: (v) => `The reboiler boil-up in T-101 ${scale(v)}.`,
    question: 'How close does T-101 get to flooding?',
    measureLabel: 'T-101 flooding', unit: '%', decimals: 1,
    range: [55, 90], bands: { green: 1.2, yellow: 3 },
    equation: { text: '% flood = u_vapour / u_flood', highlight: 'u_vapour' },
    apply: (i, v) => t101(i, { boilupKmolH: i.t101.boilupKmolH * v }),
    measure: (r) => r.t101.maxFloodFrac * 100,
    why: (b, a) =>
      `Boil-up sets how fast vapour rises through the trays. ${a > b ? 'More vapour pushes the column closer to the flood point' : 'Less vapour moves it away from flooding'}: ${n(b, 1)} → ${n(a, 1)} %.`,
  },
  {
    ...SEP,
    id: 't_ptop_flood', // 70.6 → 69.1 / 67.7 / 66.5 / 65.4
    values: [1.1, 1.2, 1.3, 1.4],
    change: (v) => `T-101's top pressure ${scale(v)}.`,
    question: 'How close does T-101 get to flooding?',
    measureLabel: 'T-101 flooding', unit: '%', decimals: 1,
    range: [55, 80], bands: { green: 0.5, yellow: 1.5 },
    equation: { text: '% flood = u_vapour / u_flood,  u_vapour = V̇ / (ρ_V · A)', highlight: 'ρ_V' },
    apply: (i, v) => t101(i, { topPressureBar: i.t101.topPressureBar * v }),
    measure: (r) => r.t101.maxFloodFrac * 100,
    why: (b, a) =>
      `Higher pressure makes the vapour denser, so the same moles move slower through the trays and the column runs further from flooding: ${n(b, 1)} → ${n(a, 1)} %. Vacuum columns flood sooner for the same reason.`,
  },
  {
    ...SEP,
    id: 't_dfrac_xd', // xD 91.3 % → 99.9 / 99.0 / 84.6 / 79.5
    values: [0.85, 0.92, 1.08, 1.15],
    change: (v) => `The share of T-101's feed taken off the top ${scale(v)}.`,
    question: 'What happens to the purity of the top product?',
    measureLabel: 'T-101 top purity', unit: '%', decimals: 1,
    range: [75, 100], bands: { green: 1, yellow: 3 },
    equation: { text: 'F · z_F = D · x_D + B · x_B', highlight: 'D · x_D' },
    apply: (i, v) => t101(i, { distillateFrac: i.t101.distillateFrac * v }),
    measure: (r) => r.t101.xD * 100,
    why: (b, a) =>
      a < b
        ? `There is only so much light component in the feed. Take more off the top and heavier material has to fill the difference, so purity falls: ${n(b, 1)} → ${n(a, 1)} %.`
        : `Take less off the top and only the lightest material makes it up, so purity rises: ${n(b, 1)} → ${n(a, 1)} %. The price is light component lost to the bottom.`,
  },
  {
    ...SEP,
    id: 't_dia_flood', // 70.6 → 85.3 / 77.4 / 64.5 / 59.6
    values: [0.9, 0.95, 1.05, 1.1],
    change: (v) => `T-101 is rebuilt with a diameter ${v > 1 ? `${pct(v)} larger` : `${pct(v)} smaller`}.`,
    question: 'How close does T-101 get to flooding?',
    measureLabel: 'T-101 flooding', unit: '%', decimals: 1,
    range: [55, 90], bands: { green: 1.2, yellow: 3 },
    equation: { text: 'u_vapour = V̇ / (ρ_V · A),  A = π D² / 4', highlight: 'A = π D² / 4' },
    apply: (i, v) => t101(i, { columnDiameterM: i.t101.columnDiameterM * v }),
    measure: (r) => r.t101.maxFloodFrac * 100,
    why: (b, a) =>
      `Area goes with the diameter squared, so a small change in diameter moves the vapour speed a lot: ${n(b, 1)} → ${n(a, 1)} %. That is why flooding decides a column's diameter.`,
  },
  {
    ...SEP,
    id: 't_feedflow_flood', // 70.6 → 68.5 / 69.4 / 74.0 / 76.8
    values: [0.8, 0.9, 1.15, 1.25],
    change: (v) => `The feed into R-100, at the start of the plant, ${scale(v)}.`,
    question: 'How close does T-101, at the end of the plant, get to flooding?',
    measureLabel: 'T-101 flooding', unit: '%', decimals: 1,
    range: [60, 85], bands: { green: 0.5, yellow: 1.5 },
    equation: { text: '% flood = u_vapour / u_flood', highlight: 'u_flood' },
    apply: (i, v) => r100(i, { feedFlowM3s: i.r100.feedFlowM3s * v }),
    measure: (r) => r.t101.maxFloodFrac * 100,
    why: (b, a) =>
      `The change travels down the plant: ${a > b ? 'more' : 'less'} liquid reaches T-101, and a heavier liquid load lowers the vapour speed the trays can take before flooding: ${n(b, 1)} → ${n(a, 1)} %.`,
  },
  // ── Fluid flow ───────────────────────────────────────────────────────────────────────────
  {
    ...FL,
    id: 'p_valve_flow', // 14.6 m³/h → 4.6 / 8.8 / 20.9 / 25.5
    values: [-30, -15, 15, 30],
    change: (v) => `The discharge valve after P-100 opening ${shift(v, 'points')}.`,
    question: 'Where does the flow go?',
    measureLabel: 'P-100 flow', unit: 'm³/h', decimals: 1,
    range: [0, 30], bands: { green: 1, yellow: 2.5 },
    equation: { text: 'H_system = H_static + K · Q²', highlight: 'K' },
    apply: (i, v) => pump(i, { valveOpeningPct: i.valveOpeningPct + v }),
    measure: (r) => r.flowM3h,
    why: (b, a) =>
      `The valve sets K, the steepness of the system curve. The pump runs where its curve crosses the system's, so ${a > b ? 'opening it lets the flow rise' : 'closing it pushes the flow down'}: ${n(b, 1)} → ${n(a, 1)} m³/h.`,
  },
  {
    ...FL,
    id: 'p_speed_head', // 53.3 m → 35.1 / 43.7 / 63.9 / 75.6
    values: [0.8, 0.9, 1.1, 1.2],
    change: (v) => `P-100's speed ${scale(v)}.`,
    question: 'What happens to the head the pump delivers?',
    measureLabel: 'P-100 head', unit: 'm', decimals: 1,
    range: [25, 85], bands: { green: 2, yellow: 5 },
    equation: { text: 'H₂ / H₁ = (N₂ / N₁)²', highlight: '(N₂ / N₁)²' },
    apply: (i, v) => pump(i, { speedRpm: i.speedRpm * v }),
    measure: (r) => r.headM,
    why: (b, a) =>
      `By the affinity laws head goes with speed squared, so a ${a > b ? 'faster' : 'slower'} pump changes head much more than speed: ${n(b, 1)} → ${n(a, 1)} m.`,
  },
  {
    ...FL,
    id: 'p_speed_flow', // 14.6 → 9.6 / 12.2 / 16.8 / 19.0
    values: [0.8, 0.9, 1.1, 1.2],
    change: (v) => `P-100's speed ${scale(v)}.`,
    question: 'Where does the flow go?',
    measureLabel: 'P-100 flow', unit: 'm³/h', decimals: 1,
    range: [5, 25], bands: { green: 0.8, yellow: 2 },
    equation: { text: 'Q₂ / Q₁ = N₂ / N₁ (pump alone)', highlight: 'N₂ / N₁' },
    apply: (i, v) => pump(i, { speedRpm: i.speedRpm * v }),
    measure: (r) => r.flowM3h,
    why: (b, a) =>
      `On its own a pump's flow follows its speed, but here it must also lift liquid against a fixed static head, so the flow moves by more than the speed did: ${n(b, 1)} → ${n(a, 1)} m³/h.`,
  },
  {
    ...FL,
    id: 'p_impeller_flow', // 14.6 → 11.0 / 12.2 / 13.4 / 15.7
    values: [0.85, 0.9, 0.95, 1.05],
    change: (v) => `P-100's impeller is trimmed to a diameter ${v > 1 ? `${pct(v)} larger` : `${pct(v)} smaller`}.`,
    question: 'Where does the flow go?',
    measureLabel: 'P-100 flow', unit: 'm³/h', decimals: 1,
    range: [5, 20], bands: { green: 0.5, yellow: 1.2 },
    equation: { text: 'H ∝ D²,  Q ∝ D', highlight: 'H ∝ D²' },
    apply: (i, v) => pump(i, { impellerDiaMm: i.impellerDiaMm * v }),
    measure: (r) => r.flowM3h,
    why: (b, a) =>
      `A ${a > b ? 'larger' : 'smaller'} impeller ${a > b ? 'raises' : 'lowers'} the head with the diameter squared, which shifts where the pump meets the system curve: ${n(b, 1)} → ${n(a, 1)} m³/h.`,
  },
  {
    ...FL,
    id: 'p_lift_flow', // 14.6 → 15.7 / 15.2 / 13.8 / 12.9
    values: [-6, -3, 4, 8],
    change: (v) => `The height P-100 must lift the liquid ${shift(v, 'm')}.`,
    question: 'Where does the flow go?',
    measureLabel: 'P-100 flow', unit: 'm³/h', decimals: 1,
    range: [10, 18], bands: { green: 0.25, yellow: 0.6 },
    equation: { text: 'H_system = H_static + K · Q²', highlight: 'H_static' },
    apply: (i, v) => pump(i, { staticLiftM: i.staticLiftM + v }),
    measure: (r) => r.flowM3h,
    why: (b, a) =>
      `Static lift moves the whole system curve ${a < b ? 'up' : 'down'}, so it meets the pump curve at a ${a < b ? 'lower' : 'higher'} flow: ${n(b, 1)} → ${n(a, 1)} m³/h.`,
  },
  {
    ...FL,
    id: 'p_temp_npsh', // margin 10.8 m → 9.9 / 9.1 / 8.0 / 6.4
    values: [30, 40, 50, 60],
    change: (v) => `The liquid P-100 pumps ${shift(v, '°C')}.`,
    question: 'How much margin is left against cavitation?',
    measureLabel: 'NPSH margin', unit: 'm', decimals: 1,
    range: [0, 14], bands: { green: 0.4, yellow: 1 },
    equation: { text: 'NPSHa = (P_s − P_v) / ρg + z − h_f', highlight: 'P_v' },
    apply: (i, v) => pump(i, { liquidTempC: i.liquidTempC + v }),
    measure: (r) => r.npshMarginM,
    why: (b, a) =>
      `A hotter liquid has a higher vapour pressure P_v, which eats into the suction head, and the loss grows faster the hotter it gets: ${n(b, 1)} → ${n(a, 1)} m.`,
  },
];
```

Each template in this block lists its fields in a compact form (several on one line); keep that layout, it is deliberate.

- [ ] **Step 5: Solve and look up**

Create `src/lib/predict/solve.ts`:

```ts
/** Runs a Daily Predict question through its solver. Server and client both use this. */
import { BASELINE_PLANT_INPUT } from '@/lib/plant/schema';
import { solvePlant } from '@/lib/plant/solver';
import { BASELINE_PUMP_INPUT } from '@/lib/pump/schema';
import { solvePump } from '@/lib/pump/solver';
import { PREDICT_BANK } from './bank';
import type { PredictQuestion, PredictTemplate, SolvedQuestion } from './types';

const BY_ID = new Map(PREDICT_BANK.map((t) => [t.id, t]));

export function templateById(id: string): PredictTemplate {
  const t = BY_ID.get(id);
  if (!t) throw new Error(`Unknown Daily Predict template: ${id}`);
  return t;
}

/** Every question starts from the plant (or pump) as designed, so the answer is the same for everyone. */
export function solveQuestion(q: PredictQuestion): SolvedQuestion {
  const template = templateById(q.templateId);
  if (template.model === 'plant') {
    const base = structuredClone(BASELINE_PLANT_INPUT);
    const before = template.measure(solvePlant(base));
    const after = template.measure(solvePlant(template.apply(structuredClone(BASELINE_PLANT_INPUT), q.value)));
    return { ...q, template, before, after };
  }
  const base = structuredClone(BASELINE_PUMP_INPUT);
  const before = template.measure(solvePump(base));
  const after = template.measure(solvePump(template.apply(structuredClone(BASELINE_PUMP_INPUT), q.value)));
  return { ...q, template, before, after };
}
```

- [ ] **Step 6: Run to see it pass**

Run: `npm run validate:predict`
Expected: `3 daily predict checks passed.` If a variant fails, the message names the template and value: fix the band or range for that template (never the solver), and note it in the report.

- [ ] **Step 7: Typecheck, lint, commit**

```bash
npx tsc --noEmit -p . && npx eslint src/lib/predict scripts/validate-predict.ts
git add src/lib/predict scripts/validate-predict.ts package.json
git commit -m "Daily Predict: 24 questions answered by the real solvers"
```

---

### Task 2: The schedule, scoring and share text

**Files:**
- Create: `src/lib/predict/schedule.ts`, `src/lib/predict/scoring.ts`
- Modify: `scripts/validate-predict.ts`

**Interfaces:**
- Consumes: `PREDICT_BANK`, types (Task 1).
- Produces (`schedule.ts`): `TOPICS: readonly Topic[]` (order above), `TOPIC_LABELS: Record<Topic, string>` (`'Heat transfer'`, `'Reactors'`, `'Separations'`, `'Fluid flow'`), `WEEK_EPOCH = '2026-01-05'`, `weekIndex(dayKey: string): number`, `weekTopic(dayKey: string): Topic`, `dailyQuestions(dayKey: string): PredictQuestion[]` (always 3, indexes 0..2).
- Produces (`scoring.ts`): `scoreGuess(bands: { green: number; yellow: number }, guess: number, truth: number): Band`, `accuracyPct(bands: Band[]): number` (green 1, yellow 0.5, red 0; rounded mean × 100), `squares(bands: Band[]): string` (🟩🟨🟥), `shareText(dayKey: string, bands: Band[], url: string): string`.

- [ ] **Step 1: Write the failing checks**

Append to `scripts/validate-predict.ts` before the final `console.log` (keep the imports at the top of the file):

```ts
import { dailyQuestions, TOPICS, weekIndex, weekTopic } from '../src/lib/predict/schedule';
import { accuracyPct, scoreGuess, shareText, squares } from '../src/lib/predict/scoring';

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
```

- [ ] **Step 2: Run to see it fail**

Run: `npm run validate:predict`
Expected: FAIL, `Cannot find module '../src/lib/predict/schedule'`.

- [ ] **Step 3: The schedule**

Create `src/lib/predict/schedule.ts`:

```ts
/**
 * Which three questions everyone gets today. One topic per week, in a fixed rotation; within a
 * week every (template, variant) pair is used at most once and a day never repeats a template.
 * Pure and seeded, so the server and every device agree.
 */
import { PREDICT_BANK } from './bank';
import type { PredictQuestion, Topic } from './types';

export const TOPICS: readonly Topic[] = ['heat-transfer', 'reactors', 'separations', 'fluid-flow'];
export const TOPIC_LABELS: Record<Topic, string> = {
  'heat-transfer': 'Heat transfer',
  reactors: 'Reactors',
  separations: 'Separations',
  'fluid-flow': 'Fluid flow',
};
/** A Monday. */
export const WEEK_EPOCH = '2026-01-05';

const DAY_MS = 86_400_000;
const dayNumber = (dayKey: string) => Math.floor((Date.parse(`${dayKey}T00:00:00Z`) - Date.parse(`${WEEK_EPOCH}T00:00:00Z`)) / DAY_MS);

export function weekIndex(dayKey: string): number {
  return Math.floor(dayNumber(dayKey) / 7);
}

export function weekTopic(dayKey: string): Topic {
  const w = weekIndex(dayKey);
  return TOPICS[((w % TOPICS.length) + TOPICS.length) % TOPICS.length];
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Slot p = 3·day + k (k = 0, 1, 2) uses template order[p mod 6] with variant valueOrder[⌊p / 6⌋].
 * Three consecutive slots are three different templates, and no (template, variant) pair repeats
 * in the 21 slots of a week.
 */
export function dailyQuestions(dayKey: string): PredictQuestion[] {
  const topic = weekTopic(dayKey);
  const w = weekIndex(dayKey);
  const templates = PREDICT_BANK.filter((t) => t.topic === topic);
  const rand = mulberry32(hash(`${topic}:${w}`));
  const order = shuffled(templates, rand);
  const valueOrder = shuffled([0, 1, 2, 3], rand);
  const d = ((dayNumber(dayKey) % 7) + 7) % 7;
  return ([0, 1, 2] as const).map((k) => {
    const p = 3 * d + k;
    const t = order[p % order.length];
    return { index: k, templateId: t.id, value: t.values[valueOrder[Math.floor(p / order.length)]] };
  });
}
```

- [ ] **Step 4: Scoring**

Create `src/lib/predict/scoring.ts`:

```ts
/** How close a guess was, and the result a student can share without giving the answers away. */
import type { Band } from './types';

export function scoreGuess(bands: { green: number; yellow: number }, guess: number, truth: number): Band {
  const off = Math.abs(guess - truth);
  // A tiny tolerance so a guess exactly on a band edge is never lost to floating point.
  if (off <= bands.green + 1e-9) return 'green';
  if (off <= bands.yellow + 1e-9) return 'yellow';
  return 'red';
}

const POINTS: Record<Band, number> = { green: 1, yellow: 0.5, red: 0 };

export function accuracyPct(bands: Band[]): number {
  if (bands.length === 0) return 0;
  return Math.round((bands.reduce((s, b) => s + POINTS[b], 0) / bands.length) * 100);
}

const SQUARE: Record<Band, string> = { green: '🟩', yellow: '🟨', red: '🟥' };

export function squares(bands: Band[]): string {
  return bands.map((b) => SQUARE[b]).join('');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function shareText(dayKey: string, bands: Band[], url: string): string {
  const [, m, d] = dayKey.split('-').map(Number);
  return `ProcessX Daily Predict · ${d} ${MONTHS[m - 1]}\n${squares(bands)}\n${url}`;
}
```

- [ ] **Step 5: Run to see it pass**

Run: `npm run validate:predict`
Expected: `8 daily predict checks passed.`

- [ ] **Step 6: Typecheck, lint, commit**

```bash
npx tsc --noEmit -p . && npx eslint src/lib/predict scripts/validate-predict.ts
git add src/lib/predict scripts/validate-predict.ts
git commit -m "Daily Predict: the same three questions for everyone, a topic a week"
```

---

### Task 3: Saving results and counting players

**Files:**
- Create: `db/migrations/0005_predict.sql`, `src/app/api/predict/route.ts`, `src/lib/predict/store.ts`
- Modify: `src/lib/predict/solve.ts` (add `gradeSubmission`), `scripts/validate-predict.ts`

**Interfaces:**
- Consumes: `dailyQuestions` (Task 2), `scoreGuess` (Task 2), `solveQuestion` (Task 1); `requireAccount`, `json` (`src/lib/server/accountRoute.ts`); `getPool` (`src/lib/server/db.ts`); `readJsonWithLimit` (`src/lib/server/validation.ts`).
- Produces:
  - `gradeSubmission(day: string, answers: PredictAnswer[], nowMs: number): { ok: true; rows: Array<{ index: 0 | 1 | 2; templateId: string; value: number; guess: number; truth: number; band: Band; confidence: Confidence }> } | { ok: false; error: string }` in `solve.ts`. Accepts only today or yesterday (UTC), exactly 3 answers with indexes 0, 1, 2, finite guesses.
  - `POST /api/predict` (signed in) body `{ day, answers }` → `{ bands: Band[] }`; `GET /api/predict` → `{ day: string; players: number | null }`.
  - `src/lib/predict/store.ts`: `readRecord(day: string): PredictRecord | null`, `writeRecord(r: PredictRecord): void` (keeps the last 30 days; never throws).

- [ ] **Step 1: Write the failing checks**

Append to `scripts/validate-predict.ts` before the final `console.log`:

```ts
import { gradeSubmission } from '../src/lib/predict/solve';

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
    for (const vid of [a, a, b]) {
      await admin.query("insert into px_event (vid, name, props) values ($1, 'predict_complete', $2::jsonb)", [vid, JSON.stringify({ day, score: 50 })]);
    }
    await admin.query("insert into px_event (vid, name, props) values ($1, 'predict_complete', $2::jsonb)", [randomUUID(), JSON.stringify({ day: '2000-01-01', score: 0 })]);
    const res = await route.GET();
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { day, players: 2 });
  });
  await admin.end();
  await closePool();
}
```

- [ ] **Step 2: Run to see it fail**

Run: `npm run validate:predict`
Expected: FAIL, `gradeSubmission` is not exported.

- [ ] **Step 3: Grading**

Append to `src/lib/predict/solve.ts`:

```ts
import { dailyQuestions } from './schedule';
import { scoreGuess } from './scoring';
import type { Band, Confidence, PredictAnswer } from './types';

const DAY_MS = 86_400_000;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export type GradedRow = {
  index: 0 | 1 | 2;
  templateId: string;
  value: number;
  guess: number;
  truth: number;
  band: Band;
  confidence: Confidence;
};

/**
 * The server's own grading: the questions and their answers are recomputed from the day, so a
 * device can only report its guesses. Today or yesterday (UTC) only, three answers, real numbers.
 */
export function gradeSubmission(
  day: string,
  answers: PredictAnswer[],
  nowMs: number,
): { ok: true; rows: GradedRow[] } | { ok: false; error: string } {
  if (day !== dayOf(nowMs) && day !== dayOf(nowMs - DAY_MS)) return { ok: false, error: 'That day is closed.' };
  if (answers.length !== 3) return { ok: false, error: 'Three answers are needed.' };
  const byIndex = new Map(answers.map((a) => [a.index, a]));
  if (byIndex.size !== 3 || ![0, 1, 2].every((i) => byIndex.has(i as 0 | 1 | 2))) return { ok: false, error: 'Answers 1 to 3 are needed.' };
  if (answers.some((a) => !Number.isFinite(a.guess))) return { ok: false, error: 'Guesses must be numbers.' };
  const rows = dailyQuestions(day).map((q) => {
    const s = solveQuestion(q);
    const a = byIndex.get(q.index)!;
    return {
      index: q.index,
      templateId: q.templateId,
      value: q.value,
      guess: a.guess,
      truth: s.after,
      band: scoreGuess(s.template.bands, a.guess, s.after),
      confidence: a.confidence,
    };
  });
  return { ok: true, rows };
}
```

Move these new imports to the top of the file with the others.

- [ ] **Step 4: The table and the route**

Create `db/migrations/0005_predict.sql`:

```sql
-- Phase 3: Daily Predict results for signed-in students, graded by the server.
create table if not exists px_predict_result (
  user_id text not null references "user" ("id") on delete cascade,
  day date not null,
  q_index smallint not null check (q_index between 0 and 2),
  template_id text not null check (char_length(template_id) between 1 and 40),
  value real not null,
  guess real not null,
  truth real not null,
  band text not null check (band in ('green', 'yellow', 'red')),
  confidence text not null check (confidence in ('guess', 'fairly', 'very')),
  created_at timestamptz not null default now(),
  primary key (user_id, day, q_index)
);
create index if not exists px_predict_result_day_idx on px_predict_result (day);
```

Create `src/app/api/predict/route.ts`:

```ts
/**
 * Daily Predict. POST: a signed-in student's three guesses for a day; the server recomputes the
 * questions and answers, grades them and stores the result (a second submission for the same day
 * keeps the first). GET: how many visitors finished today's three.
 */
import { z } from 'zod';
import { gradeSubmission } from '@/lib/predict/solve';
import { json, requireAccount } from '@/lib/server/accountRoute';
import { getPool } from '@/lib/server/db';
import { readJsonWithLimit } from '@/lib/server/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BodySchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  answers: z
    .array(
      z.object({
        index: z.union([z.literal(0), z.literal(1), z.literal(2)]),
        guess: z.number().finite(),
        confidence: z.enum(['guess', 'fairly', 'very']),
      }),
    )
    .length(3),
});

export async function POST(req: Request) {
  const ctx = await requireAccount(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonWithLimit(req, 2_000);
  if (!body.ok) return json({ error: body.error }, body.status);
  const parsed = BodySchema.safeParse(body.data);
  if (!parsed.success) return json({ error: 'Those answers do not look right.' }, 400);
  const graded = gradeSubmission(parsed.data.day, parsed.data.answers, Date.now());
  if (!graded.ok) return json({ error: graded.error }, 400);
  for (const r of graded.rows) {
    await ctx.db.query(
      `insert into px_predict_result (user_id, day, q_index, template_id, value, guess, truth, band, confidence)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (user_id, day, q_index) do nothing`,
      [ctx.user.id, parsed.data.day, r.index, r.templateId, r.value, r.guess, r.truth, r.band, r.confidence],
    );
  }
  const { rows } = await ctx.db.query<{ band: string }>(
    'select band from px_predict_result where user_id = $1 and day = $2 order by q_index',
    [ctx.user.id, parsed.data.day],
  );
  return json({ bands: rows.map((r) => r.band) });
}

export async function GET() {
  const day = new Date().toISOString().slice(0, 10);
  const db = getPool();
  if (!db) return json({ day, players: null });
  try {
    const { rows } = await db.query<{ n: number }>(
      "select count(distinct vid)::int as n from px_event where name = 'predict_complete' and props->>'day' = $1",
      [day],
    );
    return json({ day, players: rows[0]?.n ?? 0 });
  } catch {
    return json({ day, players: null });
  }
}
```

- [ ] **Step 5: Device storage**

Create `src/lib/predict/store.ts`:

```ts
/** Today's Daily Predict on this device (and the last 30 days). Never throws. */
import type { PredictRecord } from './types';

const KEY = 'processx.predict.v1';

function readAll(): Record<string, PredictRecord> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Record<string, PredictRecord>) : {};
  } catch {
    return {};
  }
}

export function readRecord(day: string): PredictRecord | null {
  return readAll()[day] ?? null;
}

export function writeRecord(r: PredictRecord): void {
  const all = { ...readAll(), [r.day]: r };
  const keep = Object.keys(all).sort().slice(-30);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep.map((k) => [k, all[k]]))));
  } catch {
    // storage full or blocked: today still plays, it just is not remembered
  }
}
```

- [ ] **Step 6: Run to see it pass**

Run: `npm run validate:predict`, then start the test database and run `TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:predict`, then `TEST_DATABASE_URL=… npm run validate:accounts` and `TEST_DATABASE_URL=… npm run validate:events`.
Expected: `10 daily predict checks passed.`, then `12 daily predict checks passed.`; accounts and events still pass with the new migration.

- [ ] **Step 7: Typecheck, lint, commit**

```bash
npx tsc --noEmit -p . && npx eslint src/lib/predict src/app/api/predict scripts/validate-predict.ts
git add db/migrations/0005_predict.sql src/app/api/predict src/lib/predict scripts/validate-predict.ts
git commit -m "Daily Predict: results graded and stored by the server; players counted"
```

---

### Task 4: The Daily Predict page

**Files:**
- Create: `src/components/predict/PredictGraph.tsx`, `src/components/predict/EquationLine.tsx`, `src/components/predict/PredictResult.tsx`, `src/components/predict/PredictFlow.tsx`, `src/components/predict/PredictPageClient.tsx`, `src/app/predict/page.tsx`

**Interfaces:**
- Consumes: `dailyQuestions`, `weekTopic`, `TOPIC_LABELS` (Task 2); `solveQuestion` (Task 1); `scoreGuess`, `accuracyPct`, `squares`, `shareText` (Task 2); `readRecord`, `writeRecord` (Task 3); `recordWin` (`src/lib/capture/firstWin.ts`); `track` (`src/lib/analytics/track.ts`); `accountHint` (`src/lib/account/state.ts`); `todayKey` (`src/lib/frontDoor/memory.ts`).
- Produces: `/predict`.

- [ ] **Step 1: The equation line**

Create `src/components/predict/EquationLine.tsx`:

```tsx
import { C } from '@/lib/design/tokens';

/** An equation with the one term that drove the change picked out. */
export function EquationLine({ text, highlight }: { text: string; highlight: string }) {
  const at = text.indexOf(highlight);
  const [pre, post] = at < 0 ? [text, ''] : [text.slice(0, at), text.slice(at + highlight.length)];
  return (
    <p className="rounded-xl px-3 py-2.5 text-center font-mono text-[14px]" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      {pre}
      {at >= 0 && (
        <mark className="rounded px-1" style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}>
          {highlight}
        </mark>
      )}
      {post}
    </p>
  );
}
```

- [ ] **Step 2: The graph**

Create `src/components/predict/PredictGraph.tsx`. The x axis is "now" on the left and "after the change" on the right; the student drags the right end of the line up or down. In reveal mode the true line draws in over the guess.

```tsx
'use client';

import { useCallback, useRef } from 'react';
import { C } from '@/lib/design/tokens';

const W = 320;
const H = 190;
const PAD = { left: 44, right: 16, top: 16, bottom: 28 };
const X0 = PAD.left;
const X1 = W - PAD.right;

export function PredictGraph({
  range,
  decimals,
  unit,
  label,
  before,
  guess,
  onGuess,
  truth,
}: {
  range: readonly [number, number];
  decimals: number;
  unit: string;
  label: string;
  before: number;
  guess: number;
  /** Absent in reveal mode. */
  onGuess?: (v: number) => void;
  /** Present in reveal mode. */
  truth?: number;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [lo, hi] = range;
  const y = (v: number) => PAD.top + ((hi - v) / (hi - lo)) * (H - PAD.top - PAD.bottom);
  const step = 10 ** -decimals;
  const clamp = (v: number) => Math.min(hi, Math.max(lo, Math.round(v / step) * step));
  const fmt = (v: number) => `${v.toFixed(decimals)} ${unit}`;

  const fromPointer = useCallback(
    (clientY: number) => {
      const box = svgRef.current?.getBoundingClientRect();
      if (!box || !onGuess) return;
      const sy = ((clientY - box.top) / box.height) * H;
      const v = hi - ((sy - PAD.top) / (H - PAD.top - PAD.bottom)) * (hi - lo);
      onGuess(clamp(v));
    },
    // clamp depends only on lo, hi and step
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onGuess, lo, hi, step],
  );

  const interactive = Boolean(onGuess) && truth === undefined;

  return (
    <figure className="mt-3">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full touch-none select-none"
        role="img"
        aria-label={`${label}: now ${fmt(before)}${truth !== undefined ? `, your guess ${fmt(guess)}, real answer ${fmt(truth)}` : ''}`}
        onPointerDown={(e) => {
          if (!interactive) return;
          (e.target as Element).setPointerCapture?.(e.pointerId);
          fromPointer(e.clientY);
        }}
        onPointerMove={(e) => {
          if (interactive && e.buttons) fromPointer(e.clientY);
        }}
      >
        <line x1={X0} x2={X1} y1={H - PAD.bottom} y2={H - PAD.bottom} stroke={C.glassBorder} />
        <line x1={X0} x2={X0} y1={PAD.top} y2={H - PAD.bottom} stroke={C.glassBorder} />
        <text x={X0 - 6} y={y(hi) + 4} textAnchor="end" fontSize="10" fill={C.textMuted}>{hi.toFixed(decimals > 1 ? 1 : decimals)}</text>
        <text x={X0 - 6} y={y(lo) + 4} textAnchor="end" fontSize="10" fill={C.textMuted}>{lo.toFixed(decimals > 1 ? 1 : decimals)}</text>
        <text x={X0} y={H - 8} fontSize="10" fill={C.textMuted}>now</text>
        <text x={X1} y={H - 8} textAnchor="end" fontSize="10" fill={C.textMuted}>after the change</text>

        <circle cx={X0} cy={y(before)} r="4" fill={C.textPrimary} />
        <text x={X0 + 8} y={y(before) - 8} fontSize="11" fill={C.textSecondary}>{fmt(before)}</text>

        <line x1={X0} y1={y(before)} x2={X1} y2={y(guess)} stroke={C.accentPrimary} strokeWidth="2.5" strokeDasharray="6 5" />
        <circle cx={X1} cy={y(guess)} r={interactive ? 9 : 6} fill={C.accentPrimary} />
        <text x={X1 - 10} y={y(guess) + (truth !== undefined && truth > guess ? 18 : -10)} textAnchor="end" fontSize="11" fontWeight="700" fill={C.accentPrimary}>
          {truth !== undefined ? `you ${fmt(guess)}` : fmt(guess)}
        </text>

        {truth !== undefined && (
          <>
            <line
              x1={X0}
              y1={y(before)}
              x2={X1}
              y2={y(truth)}
              stroke={C.textPrimary}
              strokeWidth="3"
              pathLength={1}
              strokeDasharray="1"
              strokeDashoffset="1"
              className="px-predict-draw"
            />
            <circle cx={X1} cy={y(truth)} r="5" fill={C.textPrimary} />
            <text x={X1 - 10} y={y(truth) + (truth > guess ? -10 : 18)} textAnchor="end" fontSize="11" fontWeight="700" fill={C.textPrimary}>
              real {fmt(truth)}
            </text>
          </>
        )}
      </svg>
      {interactive && (
        <label className="mt-1 block text-[12px]" style={{ color: C.textSecondary }}>
          <span className="sr-only">{label}, your guess</span>
          <input
            type="range"
            min={lo}
            max={hi}
            step={step}
            value={guess}
            onChange={(e) => onGuess?.(clamp(Number(e.target.value)))}
            className="w-full"
            aria-valuetext={fmt(guess)}
          />
          Drag the end of the line, or use this slider.
        </label>
      )}
      <style>{`.px-predict-draw{animation:px-predict-draw 900ms ease-out forwards}@keyframes px-predict-draw{to{stroke-dashoffset:0}}@media (prefers-reduced-motion: reduce){.px-predict-draw{animation:none;stroke-dashoffset:0}}`}</style>
    </figure>
  );
}
```

- [ ] **Step 3: The result**

Create `src/components/predict/PredictResult.tsx`:

```tsx
'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { C } from '@/lib/design/tokens';
import { accountHint } from '@/lib/account/state';
import { accuracyPct, shareText, squares } from '@/lib/predict/scoring';
import type { Band } from '@/lib/predict/types';

/** Three squares, an accuracy, a share button that gives nothing away, and who else played. */
export function PredictResult({ day, bands }: { day: string; bands: Band[] }) {
  const [players, setPlayers] = useState<number | null>(null);
  const [shared, setShared] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/predict', { credentials: 'same-origin' })
      .then((r) => (r.ok ? (r.json() as Promise<{ players: number | null }>) : null))
      .then((b) => {
        if (!cancelled && b && typeof b.players === 'number') setPlayers(b.players);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const share = async () => {
    const text = shareText(day, bands, `${window.location.origin}/predict`);
    try {
      if (navigator.share) {
        await navigator.share({ text });
        setShared(true);
        return;
      }
    } catch {
      // the share sheet was closed: fall through to WhatsApp
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    setShared(true);
  };

  const home = accountHint() ? '/home' : '/';

  return (
    <section aria-labelledby="result-title" className="rounded-3xl p-5" style={{ backgroundColor: C.bgElevated }}>
      <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
        Today&rsquo;s result
      </div>
      <h2 id="result-title" className="mt-2 text-[34px] leading-none" aria-label={`${bands.join(', ')}`}>
        {squares(bands)}
      </h2>
      <p className="mt-3 text-[14px]" style={{ color: C.textSecondary }}>
        Accuracy today: <b style={{ color: C.textPrimary }}>{accuracyPct(bands)} %</b>
      </p>
      {players !== null && players > 0 && (
        <p className="mt-1 text-[13px]" style={{ color: C.textMuted }}>
          {players === 1 ? '1 student played today' : `${players} students played today`}
        </p>
      )}
      <button
        type="button"
        onClick={() => void share()}
        className="focus-ring mt-4 w-full rounded-full py-3 text-sm font-extrabold"
        style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
      >
        {shared ? 'Shared' : 'Share my result'}
      </button>
      <Link href={home} className="focus-ring mt-3 block text-center text-[13px] underline underline-offset-4" style={{ color: C.textSecondary }}>
        Done for today · see you tomorrow
      </Link>
    </section>
  );
}
```

- [ ] **Step 4: The flow**

Create `src/components/predict/PredictFlow.tsx`:

```tsx
'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { EquationLine } from '@/components/predict/EquationLine';
import { PredictGraph } from '@/components/predict/PredictGraph';
import { PredictResult } from '@/components/predict/PredictResult';
import { accountHint } from '@/lib/account/state';
import { track } from '@/lib/analytics/track';
import { recordWin } from '@/lib/capture/firstWin';
import { C } from '@/lib/design/tokens';
import { todayKey } from '@/lib/frontDoor/memory';
import { dailyQuestions, TOPIC_LABELS, weekTopic } from '@/lib/predict/schedule';
import { accuracyPct, scoreGuess } from '@/lib/predict/scoring';
import { solveQuestion } from '@/lib/predict/solve';
import { readRecord, writeRecord } from '@/lib/predict/store';
import type { Band, Confidence, PredictAnswer, PredictRecord } from '@/lib/predict/types';

const CONFIDENCE: Array<{ id: Confidence; label: string }> = [
  { id: 'guess', label: 'A guess' },
  { id: 'fairly', label: 'Fairly sure' },
  { id: 'very', label: 'Very sure' },
];

async function upload(record: PredictRecord): Promise<void> {
  if (!accountHint() || record.uploaded || record.answers.length !== 3) return;
  const res = await fetch('/api/predict', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ day: record.day, answers: record.answers }),
  }).catch(() => null);
  if (res?.ok) writeRecord({ ...record, uploaded: true });
}

/**
 * Today's three: predict (drag the line, say how sure), reveal (the real answer draws in, the
 * equation lights the term that drove it, why in a few sentences), then the result.
 */
export function PredictFlow({ day: dayProp }: { day?: string }) {
  const day = dayProp ?? todayKey();
  const solved = useMemo(() => dailyQuestions(day).map(solveQuestion), [day]);
  const [record, setRecord] = useState<PredictRecord>(
    () => readRecord(day) ?? { day, answers: [], bands: [], completedAt: null, uploaded: false },
  );
  const [step, setStep] = useState(() => Math.min(record.answers.length, 2));
  const [revealed, setRevealed] = useState(false);
  const [guess, setGuess] = useState(() => solved[Math.min(record.answers.length, 2)].before);
  const [confidence, setConfidence] = useState<Confidence | null>(null);
  const finishedRef = useRef(record.completedAt !== null);

  // A result finished while signed out reaches the account once the student signs in.
  useEffect(() => {
    if (record.completedAt !== null) void upload(record);
  }, [record]);

  if (record.completedAt !== null) {
    return <PredictResult day={day} bands={record.bands} />;
  }

  const q = solved[step];
  const t = q.template;
  const band: Band | null = revealed ? scoreGuess(t.bands, guess, q.after) : null;

  const lockIn = () => {
    if (!confidence) return;
    const answer: PredictAnswer = { index: q.index, guess, confidence };
    const next: PredictRecord = {
      ...record,
      answers: [...record.answers.filter((a) => a.index !== q.index), answer],
      bands: [...record.bands.slice(0, step), scoreGuess(t.bands, guess, q.after)],
    };
    writeRecord(next);
    setRecord(next);
    setRevealed(true);
  };

  const nextQuestion = () => {
    if (step < 2) {
      setStep(step + 1);
      setGuess(solved[step + 1].before);
      setConfidence(null);
      setRevealed(false);
      return;
    }
    const done: PredictRecord = { ...record, completedAt: Date.now() };
    writeRecord(done);
    setRecord(done);
    if (!finishedRef.current) {
      finishedRef.current = true;
      track('predict_complete', { day, score: accuracyPct(done.bands) });
      recordWin('predict');
    }
  };

  return (
    <article className="rounded-3xl p-5" style={{ backgroundColor: C.bgElevated }} aria-labelledby="predict-q">
      <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
        <span>Daily Predict · {TOPIC_LABELS[weekTopic(day)]}</span>
        <span style={{ color: C.textMuted }}>{step + 1} of 3</span>
      </div>
      <h1 id="predict-q" className="mt-2 text-[18px] font-bold leading-snug">{t.change(q.value)}</h1>
      <p className="mt-1 text-[14px]" style={{ color: C.textSecondary }}>{t.question}</p>

      <PredictGraph
        range={t.range}
        decimals={t.decimals}
        unit={t.unit}
        label={t.measureLabel}
        before={q.before}
        guess={guess}
        onGuess={revealed ? undefined : setGuess}
        truth={revealed ? q.after : undefined}
      />

      {!revealed ? (
        <>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="How sure are you?">
            {CONFIDENCE.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={confidence === c.id}
                onClick={() => setConfidence(c.id)}
                className="focus-ring rounded-full border px-3 py-1.5 text-[12.5px] font-semibold"
                style={{ borderColor: confidence === c.id ? C.accentPrimary : C.glassBorder, color: confidence === c.id ? C.accentPrimary : C.textSecondary }}
              >
                {c.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={!confidence}
            onClick={lockIn}
            className="focus-ring mt-4 w-full rounded-full py-3 text-sm font-extrabold disabled:opacity-40"
            style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
          >
            Lock in my guess
          </button>
        </>
      ) : (
        <div aria-live="polite">
          <p className="mt-3 text-[13px] font-bold" style={{ color: band === 'green' ? C.statusSuccess : band === 'yellow' ? C.statusWarning : C.statusError }}>
            {band === 'green' ? 'Close' : band === 'yellow' ? 'Near' : 'Off'} · real answer {q.after.toFixed(t.decimals)} {t.unit}
          </p>
          <div className="mt-3">
            <EquationLine text={t.equation.text} highlight={t.equation.highlight} />
          </div>
          <p className="mt-3 text-[13.5px] leading-relaxed" style={{ color: C.textSecondary }}>{t.why(q.before, q.after, q.value)}</p>
          <Link href={t.unitHref} className="focus-ring mt-2 inline-block text-[13px] underline underline-offset-4" style={{ color: C.textSecondary }}>
            See it in 3D
          </Link>
          <button
            type="button"
            onClick={nextQuestion}
            className="focus-ring mt-4 w-full rounded-full py-3 text-sm font-extrabold"
            style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
          >
            {step < 2 ? 'Next prediction' : 'See my result'}
          </button>
        </div>
      )}
    </article>
  );
}

export function PredictPageShell() {
  const home = typeof window !== 'undefined' && accountHint() ? '/home' : '/';
  return (
    <div className="min-h-dvh pb-[calc(2rem+env(safe-area-inset-bottom))]" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      <header className="mx-auto flex max-w-md items-center px-5 pt-4">
        <Link href={home} aria-label="Back" className="px-icon-btn focus-ring">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>
      </header>
      <main className="mx-auto max-w-md px-5 pt-3">
        <PredictFlow />
      </main>
    </div>
  );
}
```

`PredictFlow` reads device storage and today's date, so it must not render on the server. Next only allows `ssr: false` inside a Client Component, so create `src/components/predict/PredictPageClient.tsx`:

```tsx
'use client';

import dynamic from 'next/dynamic';

const PredictPageShell = dynamic(() => import('@/components/predict/PredictFlow').then((m) => m.PredictPageShell), {
  ssr: false,
});

export function PredictPageClient() {
  return <PredictPageShell />;
}
```

and `src/app/predict/page.tsx`:

```tsx
import type { Metadata } from 'next';
import { PredictPageClient } from '@/components/predict/PredictPageClient';

export const metadata: Metadata = {
  title: 'Daily Predict — ProcessX',
  description: 'Three predictions a day about a real chemical plant. See how close you get.',
};

export default function PredictPage() {
  return <PredictPageClient />;
}
```

Confirm `C.statusSuccess`, `C.statusWarning` and `C.statusError` exist in `src/lib/design/tokens.ts` (they do, in the token list).

- [ ] **Step 5: Typecheck, lint, checks**

Run: `npx tsc --noEmit -p . && npx eslint src/components/predict src/app/predict && npm run validate:predict`
Expected: all pass.

- [ ] **Step 6: Try it in the browser**

`npm run dev` and open `/predict` at 375 px and desktop width:
- The header shows "Daily Predict · <this week's topic>" and "1 of 3"; the change and the question read well.
- Dragging the right end of the dashed line moves the guess, as does the slider and the keyboard on the slider.
- "Lock in my guess" is disabled until a confidence is picked; after it, the real line draws in, the band shows, the equation highlights its term, the why reads well, "See it in 3D" goes to the unit.
- After the third, the result shows three squares, the accuracy, "Share my result" (on desktop it opens WhatsApp Web with the text and no answers).
- Reload: the result is still there. A guest finishing triggers the sign-in sheet (piece 2).

- [ ] **Step 7: Commit**

```bash
git add src/components/predict src/app/predict
git commit -m "Daily Predict: predict, reveal and why, three times, then the result"
```

---

### Task 5: Daily Predict on Home and on the cover

**Files:**
- Modify: `src/components/home/TodayCard.tsx`
- Modify: `src/components/cover/YourPlantCard.tsx`

**Interfaces:**
- Consumes: `dailyQuestions`, `weekTopic`, `TOPIC_LABELS` (Task 2; `schedule.ts` imports only the bank, which imports no solver); `templateById` must NOT be used here because `solve.ts` imports the solvers. Look templates up with `PREDICT_BANK.find(...)` from `bank.ts`. `readRecord` (Task 3), `squares` (Task 2).

- [ ] **Step 1: Home's Today card**

Replace the body of `src/components/home/TodayCard.tsx` with:

```tsx
'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { C } from '@/lib/design/tokens';
import { PREDICT_BANK } from '@/lib/predict/bank';
import { dailyQuestions, TOPIC_LABELS, weekTopic } from '@/lib/predict/schedule';
import { squares } from '@/lib/predict/scoring';
import { readRecord } from '@/lib/predict/store';
import { utcDayKey } from '@/lib/plant/shift';

const noopSubscribe = () => () => undefined;

/** Today's one thing: Daily Predict. No solver loads here; the page it opens does that. */
export function TodayCard() {
  const day = useSyncExternalStore(noopSubscribe, () => utcDayKey(Date.now()), () => null);
  const done = useSyncExternalStore(noopSubscribe, () => (day ? readRecord(day)?.completedAt != null : false), () => false);
  const bands = useSyncExternalStore(noopSubscribe, () => (day ? (readRecord(day)?.bands ?? []).join(',') : ''), () => '');
  if (!day) return <div className="h-[188px] rounded-3xl" style={{ backgroundColor: C.bgElevated }} aria-hidden="true" />;
  const first = dailyQuestions(day)[0];
  const template = PREDICT_BANK.find((t) => t.id === first.templateId)!;
  return (
    <section className="rounded-3xl p-5" style={{ backgroundColor: C.bgElevated }} aria-labelledby="today-title">
      <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
        Today · {TOPIC_LABELS[weekTopic(day)]} · 3 min
      </div>
      {done ? (
        <>
          <h2 id="today-title" className="mt-1.5 text-[19px] font-bold leading-snug">Done for today</h2>
          <p className="mt-2 text-[28px] leading-none">{squares(bands.split(',') as Parameters<typeof squares>[0])}</p>
          <Link href="/predict" className="focus-ring mt-4 block text-[13px] underline underline-offset-4" style={{ color: C.textSecondary }}>
            See today&rsquo;s answers again
          </Link>
        </>
      ) : (
        <>
          <h2 id="today-title" className="mt-1.5 text-[19px] font-bold leading-snug">{template.change(first.value)}</h2>
          <p className="mt-1.5 text-[13.5px] leading-relaxed" style={{ color: C.textSecondary }}>
            {template.question}
          </p>
          <Link
            href="/predict"
            className="focus-ring mt-4 block rounded-full py-3 text-center text-sm font-extrabold"
            style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
          >
            Predict
          </Link>
        </>
      )}
      <Link href="/plant?open=shift" className="focus-ring mt-3 block text-center text-[12.5px]" style={{ color: C.textMuted }}>
        Or run today&rsquo;s shift
      </Link>
    </section>
  );
}
```

When a finished day is reopened, `PredictFlow` shows the result straight away (it reads the stored record).

- [ ] **Step 2: The cover link for returning guests**

In `src/components/cover/YourPlantCard.tsx`, inside the fragment and after the guest sign-in button, add (shown to every returning visitor, signed in or not):

```tsx
      <Link
        href="/predict"
        className="focus-ring mt-2 block text-[13px] font-semibold"
        style={{ color: C.accentPrimary }}
      >
        Today&rsquo;s prediction · 3 min →
      </Link>
```

- [ ] **Step 3: Typecheck, lint, checks, bundle check**

Run: `npx tsc --noEmit -p . && npx eslint src/components/home src/components/cover && npm run validate:predict && npm run validate:front-door`
Then `npx next build` and confirm in the build output that `/home` did not grow by more than about 20 kB (the bank is data plus small functions; no solver). If it grew by much more, a solver import has leaked into `bank.ts` or `schedule.ts`: remove it.

- [ ] **Step 4: Commit**

```bash
git add src/components/home/TodayCard.tsx src/components/cover/YourPlantCard.tsx
git commit -m "Home's Today card is Daily Predict; the cover links returning visitors to it"
```

---

### Task 6: Full check, walk-through, PR

- [ ] **Step 1: Everything green**

With the test database up:

```bash
npx tsc --noEmit -p . && npx eslint .
for s in validate:column validate:exchanger validate:cstr validate:plant validate:pump validate:piping validate:tanks validate:flash validate:missions validate:guides validate:living validate:env validate:walkthrough validate:events validate:front-door validate:predict test:poison; do npm run -s $s || exit 1; done
TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:accounts
TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:events
TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:predict
npx next build && npm run validate:camera && npm run validate:batcher
```

Then `npx next start -p 3001` in the background and `npm run perf:budget` (home 273, plant 232 as on main).

- [ ] **Step 2: Walk-through**

With accounts on (dev server with `DATABASE_URL`, `BETTER_AUTH_SECRET`, `EMAIL_DEV_LOG=1`, signed in with the emailed link), at 375 px and desktop:
1. Home's Today card shows this week's topic and today's first change; "Predict" opens `/predict`.
2. Play all three; the result shows squares, accuracy and "N students played today".
3. `px_predict_result` has three rows for the user with server-computed truths; a second submission does not change them.
4. Home now shows "Done for today" with the squares; `/predict` shows the result.
5. As a guest in a fresh profile: finishing opens the sign-in sheet; after signing in, the result uploads.
6. No console errors.

- [ ] **Step 3: PR**

```bash
git push -u origin HEAD
gh pr create --title "Phase 3 piece 3: Daily Predict" --body "$(cat <<'EOF'
## What this adds
- **Daily Predict** at `/predict`: three predictions a day, the same for everyone, on a weekly topic (heat transfer → reactors → separations → fluid flow). Drag the end of a line to predict, say how sure you are, then the real answer draws in, the equation lights up the term that drove it, and a few sentences explain why.
- **24 questions** over the real plant and pump solvers, four variants each; nothing is typed by hand. Some are deliberate surprises (a slightly weaker or colder feed makes R-100 go out).
- **Result**: three squares, accuracy, "Share my result" with no answers in it, "N students played today".
- **Saved and graded by the server** for signed-in students (`px_predict_result`, migration 0005): the server recomputes the questions and answers, so a device can only report guesses.
- **Home's Today card** is now Daily Predict (with the shift one tap below); returning visitors get "Today's prediction · 3 min" on the cover. Finishing counts as a win, so guests are asked to sign in.

## Checks
- `validate:predict` (12 with a test DB): every variant solves, stays on its graph and changes clearly; the schedule is on-topic, never repeats a template in a day or a question in a week, and is the same everywhere; bands, accuracy and the share text; server grading; the route.
- All existing checks, `next build`, camera, batcher, `perf:budget` unchanged.

## Not in this PR
- Replaying the change inside the 3D unit, the Gibbs follow-up question, and school names in the player count.
- `validate:predict` in `.github/workflows/ci.yml` (the push token has no `workflow` scope).

Design: `docs/superpowers/specs/2026-12-16-phase-3-comeback-loop-design.md` § 6. Plan: `docs/superpowers/plans/2026-12-17-phase-3-piece-3-daily-predict.md`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

Do not merge without the user's OK.
