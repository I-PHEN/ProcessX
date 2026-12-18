# Guided stage · PR 1: Stage actions — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A director step on the connected plant can pin up to three live-value labels to parts in 3D (`pinLabel`) and show coloured chemical particles flowing through pipes and vessels (`showChemicals`). Gibbs's camera tool can no longer switch the workbench. A new `validate:stage` check proves that every part, readout, chemical stream and control a script uses is real and in range, and that the label and particle caps hold on phones.

**Architecture:** `DirectorBeat` gains two optional fields, `labels?: LabelSpec[]` and `chemicals?: ChemicalFlowSpec`, plus a third generic `V extends StageVocabulary` so each lab can type its own readout keys, part ids and stream ids. Existing scripts compile unchanged because the generic has a default. A pure `resolveBeatStage(beat)` turns a beat into exactly what that step shows (labels capped at 3, one highlighted part, the chemicals), so nothing carries over from one step to the next. Generic pieces live in `src/lib/arena/*` (readout formatter, stage resolution) and `src/lib/three/chemicalParticles.ts` (palette, particle budget, allocation, species picking, fade). Plant-specific registries live in `src/lib/plant/stage*.ts`: readout keys over `PlantResult`, part anchors in plant coordinates built from the existing spatial registries, and chemical tracks built from `PlantResult.streams.*.moleFrac`. The stage draws labels as drei `<Html>` chips (no draw calls) and all particles as **one** `InstancedMesh` with per-instance colour (one draw call while shown, none while hidden).

**Tech Stack:** Next.js 16.1 App Router, React 19, TypeScript, three.js with @react-three/fiber and @react-three/drei, zod 4, bun for checks (`scripts/validate-*.ts`), Playwright for `perf:budget`.

**Design document:** `docs/superpowers/specs/2026-12-17-guided-stage-and-gibbs-design.md` § 2 (2.1 and 2.2), § 6 checks 2 and 5, § 7 build-order item 1.

## Global Constraints

- One step = one idea. A step may combine actions, but all of them serve one sentence of narration.
- Max 3 pinned labels and 1 highlighted part per step (`MAX_STAGE_LABELS = 3`; `targetPartId` is a single id).
- Labels read live solver values through a typed readout key (for example `r100.conversion`) and one shared formatter (`formatReadoutValue`). A label never carries typed text or a typed number.
- When a step ends, its labels clear and its particles fade out; nothing accumulates. A step with no `labels` or `chemicals` shows none. The end of the walkthrough (stop or completion) clears everything.
- Chemical colours, shared by every lab: PO orange `#f97316`, water blue `#38bdf8`, PG green `#22c55e`, methanol purple `#c084fc`, light key yellow `#facc15`, heavy key pink `#ec4899`. The particle mix follows the solver.
- Phones scale the particle count down by screen width and device class: 120 at under 420 px, 140 on other phones and narrow screens, 240 on constrained devices, 480 on desktop. Never more than 480.
- All particles are one instanced mesh with one material: at most 1 extra draw call while shown and 0 while hidden. Labels are DOM chips (0 draw calls). `perf:budget` stays unchanged (measured home 273, plant 232 draw calls; budget file `scripts/perf-budget.json`). Do not rewrite the budget file.
- Existing scripts and labs keep working: the new `DirectorBeat` fields and the new generic are optional or defaulted.
- The workbench opens only when a control changes, never on a camera move. In this PR: Gibbs's `focus_plant_unit` loses its `workbenchTab` parameter, and a plant script may set `workbenchTab` only on a step that also has an `inputPatch`. Clicks the student makes (tank tap, PFD "view tank") are not changed here.
- Bun validators load solver, spatial and three-dependent modules with `await import(...)`, as `scripts/validate-walkthrough.ts` does. A static top-level import of a module that pulls in `three` fails under bun.
- Don't touch the user's uncommitted files in the main checkout (`docs/feedback-sheet.md`, `package.json`, `src/app/api/feedback/route.ts`, `scripts/read-feedback.mjs`, `src/lib/server/feedbackSheet.ts`, `docs/research/`). Work only in the worktree.
- Do not edit `.github/workflows/*`, because the push token lacks the `workflow` scope.
- On Windows, link `node_modules` into the worktree with `cmd /c mklink /J node_modules C:\Users\Michael\flowsheet\node_modules`. Before removing a worktree, delete its `.next` and run `cmd /c rmdir node_modules`.
- `perf:budget` and the browser pass make the laptop lag. Ask the user before running them, and kill any orphaned Playwright or Chromium children afterwards.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Out of scope (later PRs)

- The new "Follow one molecule" story, your-turn and recorded audio (PR 2). This PR adds labels and chemicals only to the existing cooling-water steps so the feature can be seen and checked. Their narration is unchanged, so the audio manifest stays valid.
- Gibbs's Show/Try/Teach tools (`pin_label`, `show_chemicals` as Gibbs tools), persona, brief, status line and model order (PR 3).
- Spec 2.2 in the five labs. `CstrLabArena.tsx:499` and the other labs still switch `workbenchTab` from beats and from their Gibbs focus tools. Fix this with their overviews in PR 4/5.
- Tank-tap and PFD "view tank" opening the Tanks tab. These are student clicks, not camera moves. Revisit them in PR 3 if wanted.
- S-4 and S-5 as pipe paths. They are drawn inside `DistillationColumnModel` with no plant-coordinate path, so the column's chemicals are shown as two in-column tracks (`t101_top` and `t101_bottom`).

## File map

| File | Status | Responsibility |
|---|---|---|
| `src/lib/arena/stageReadouts.ts` | new | `ReadoutUnit`, `ReadoutDef`, the one shared formatter `formatReadoutValue`, `formatReadout` |
| `src/lib/arena/directorTypes.ts` | modify | `StageVocabulary`, `LabelSpec`, `ChemicalFlowSpec`, `MAX_STAGE_LABELS`; `labels?` and `chemicals?` on `DirectorBeat`; third generic |
| `src/lib/arena/stageActions.ts` | new | `BeatStage`, `emptyStage`, `resolveBeatStage` (what one step shows) |
| `src/lib/arena/useDirectorEngine.ts` | modify | Thread the vocabulary generic `V` through options and state |
| `src/lib/three/types.ts` | modify | `StageLabel3D` |
| `src/lib/three/chemicalParticles.ts` | new | Palette, species, `ChemicalTrack`, budget, allocation, seeds, species picking, fade |
| `src/lib/plant/stageReadouts.ts` | new | `PLANT_READOUTS`, `PlantReadoutKey`, `formatPlantReadout`, `buildPlantStageLabels` |
| `src/lib/plant/stageAnchors.ts` | new | `PLANT_UNIT_PLACEMENT`, `PlantPartId`, part anchors in plant coordinates, `plantHighlightFor` |
| `src/lib/plant/stageChemicals.ts` | new | `PLANT_CHEMICAL_TRACKS`, `buildPlantChemicalTracks` |
| `src/lib/plant/stageChecks.ts` | new | Check 2 for plant scripts: `checkPlantStageScript` |
| `src/components/three/StageLabels.tsx` | new | Live-value chips anchored in 3D |
| `src/components/three/ChemicalParticles.tsx` | new | One instanced mesh of coloured particles with fade |
| `src/components/three/ModelStage.tsx` | modify | `stageLabels` and `chemicalTracks` props, rendered beside `ProbePins` |
| `src/components/three/PersistentStageProvider.tsx` | modify | Compare the two new props in `areStagePropsEqual` |
| `src/components/three/models/PlantBay.tsx` | modify | Place units from `PLANT_UNIT_PLACEMENT` (single source for anchors) |
| `src/components/plant/PlantArena.tsx` | modify | Apply beat stage (labels, chemicals, highlight, shell); clear at end; particle budget; drop Gibbs `workbenchTab` |
| `src/data/plant/director-scripts.ts` | modify | `PlantStageVocabulary`; typed beat and script; `PLANT_DIRECTOR_SCRIPTS`; labels and chemicals on the cooling steps |
| `src/lib/plant/gibbs.ts` | modify | `focus_plant_unit` without `workbenchTab`; export the declarations and executor for checks |
| `scripts/validate-stage.ts` | new | Checks 2 and 5 plus unit checks of every piece above |
| `package.json` | modify | `"validate:stage": "bun scripts/validate-stage.ts"` |

---

### Task 0: Worktree

**Files:** none

- [ ] **Step 1: Create the worktree from `main` and link `node_modules`**

```bash
cd C:/Users/Michael/flowsheet
git fetch origin
git worktree add ../flowsheet-stage -b claude/guided-stage-pr1 origin/main
cd ../flowsheet-stage
cmd /c mklink /J node_modules C:\\Users\\Michael\\flowsheet\\node_modules
```

- [ ] **Step 2: Confirm a clean baseline**

Run: `cd C:/Users/Michael/flowsheet-stage && npm run typecheck && npm run validate:walkthrough`
Expected: both pass. Every later command runs in `C:/Users/Michael/flowsheet-stage`.

---

### Task 1: The shared readout formatter and the `validate:stage` script

**Files:**
- Create: `src/lib/arena/stageReadouts.ts`
- Create: `scripts/validate-stage.ts`
- Modify: `package.json` (scripts block, after `"validate:predict"`)

**Interfaces:**
- Produces:
  - `type ReadoutUnit = 'fraction_pct' | 'pct' | 'degC' | 'kW' | 'kg_h' | 's' | 'bar'`
  - `interface ReadoutDef<TResult> { label: string; unit: ReadoutUnit; read: (result: TResult) => number | null }`
  - `formatReadoutValue(value: number | null, unit: ReadoutUnit): string`
  - `interface FormattedReadout { key: string; label: string; text: string }`
  - `formatReadout<TResult, K extends string>(registry: Record<K, ReadoutDef<TResult>>, key: K, result: TResult): FormattedReadout`
  - `scripts/validate-stage.ts` with a `check(name, fn)` helper. Later tasks insert sections **before the final `console.log` line**.

- [ ] **Step 1: Write the failing check**

Create `scripts/validate-stage.ts`:

```ts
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

console.log(`\n${passed} stage checks passed.`);
```

Add to `package.json` scripts, after the `"validate:predict"` line:

```json
    "validate:stage": "bun scripts/validate-stage.ts",
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run validate:stage`
Expected: FAIL with `Cannot find module '../src/lib/arena/stageReadouts'`.

- [ ] **Step 3: Write the formatter**

Create `src/lib/arena/stageReadouts.ts`:

```ts
/**
 * Live readouts for pinned labels. A typed key names a number in a solver result; this one
 * formatter turns it into text. A label never carries typed text, so the story cannot drift from
 * the model.
 */

export type ReadoutUnit = 'fraction_pct' | 'pct' | 'degC' | 'kW' | 'kg_h' | 's' | 'bar';

export interface ReadoutDef<TResult> {
  /** Short name shown on the label, e.g. "Conversion". */
  label: string;
  unit: ReadoutUnit;
  /** Null when what it measures is out of service (V-102 bypassed). */
  read: (result: TResult) => number | null;
}

export interface FormattedReadout {
  key: string;
  label: string;
  text: string;
}

const SUFFIX: Record<ReadoutUnit, string> = {
  fraction_pct: '%',
  pct: '%',
  degC: '°C',
  kW: 'kW',
  kg_h: 'kg/h',
  s: 's',
  bar: 'bar',
};

function threeFigures(v: number): string {
  return Number(v.toPrecision(3)).toLocaleString('en-US', { maximumFractionDigits: 3 });
}

/** The one way a stage number is written: sensible rounding, always with its unit. */
export function formatReadoutValue(value: number | null, unit: ReadoutUnit): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const v = unit === 'fraction_pct' ? value * 100 : value;
  let num: string;
  if (unit === 'fraction_pct' || unit === 'pct') num = Math.abs(v) < 10 ? v.toFixed(1) : v.toFixed(0);
  else if (unit === 'degC') num = v.toFixed(0);
  else num = threeFigures(v);
  return `${num} ${SUFFIX[unit]}`;
}

export function formatReadout<TResult, K extends string>(
  registry: Record<K, ReadoutDef<TResult>>,
  key: K,
  result: TResult,
): FormattedReadout {
  const def = registry[key];
  return { key, label: def.label, text: formatReadoutValue(def.read(result), def.unit) };
}
```

- [ ] **Step 4: Run it to verify it passes**

Run: `npm run validate:stage`
Expected: PASS, `4 stage checks passed.`

- [ ] **Step 5: Commit**

```bash
git add src/lib/arena/stageReadouts.ts scripts/validate-stage.ts package.json
git commit -m "Stage: one formatter for live label values, and the validate:stage check

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: `DirectorBeat` gains `labels` and `chemicals`; one step shows only its own stage

**Files:**
- Modify: `src/lib/arena/directorTypes.ts` (whole `DirectorBeat` and `DirectorScript` block, lines 8–31)
- Create: `src/lib/arena/stageActions.ts`
- Modify: `src/lib/arena/useDirectorEngine.ts` (generic headers and every `DirectorScript<TInput, TResult>` / `DirectorBeat<TInput, TResult>`)
- Test: `scripts/validate-stage.ts`

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces (in `directorTypes.ts`):
  - `interface StageVocabulary { readout: string; part: string; stream: string }`
  - `interface LabelSpec<V extends StageVocabulary = StageVocabulary> { at: V['part']; readout: V['readout'] }`
  - `interface ChemicalFlowSpec<V extends StageVocabulary = StageVocabulary> { streams: Array<V['stream']>; basis?: 'mass' | 'mole' }`
  - `const MAX_STAGE_LABELS = 3`
  - `DirectorBeat<TInput, TResult, V extends StageVocabulary = StageVocabulary>` with `labels?: Array<LabelSpec<V>>` and `chemicals?: ChemicalFlowSpec<V>`
  - `DirectorScript<TInput, TResult, V extends StageVocabulary = StageVocabulary>`
- Produces (in `stageActions.ts`):
  - `interface BeatStage<V extends StageVocabulary = StageVocabulary> { labels: Array<LabelSpec<V>>; chemicals: ChemicalFlowSpec<V> | null; highlightedPartId: V['part'] | null }`
  - `emptyStage<V extends StageVocabulary = StageVocabulary>(): BeatStage<V>`
  - `resolveBeatStage<TInput, TResult, V extends StageVocabulary>(beat: DirectorBeat<TInput, TResult, V> | null): BeatStage<V>`
- Produces (in `useDirectorEngine.ts`): `useDirectorEngine<TInput extends object, TResult, V extends StageVocabulary = StageVocabulary>(options: UseDirectorEngineOptions<TInput, TResult, V>): DirectorEngineState<TInput, TResult, V>`

- [ ] **Step 1: Write the failing check**

In `scripts/validate-stage.ts`, insert before the final `console.log`:

```ts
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run validate:stage`
Expected: FAIL with `Cannot find module '../src/lib/arena/stageActions'`.

- [ ] **Step 3: Extend the types**

In `src/lib/arena/directorTypes.ts`, replace the `DirectorBeat` and `DirectorScript` interfaces (lines 8–31) with:

```ts
/**
 * The names a lab's stage understands: its readout keys, its part ids and its chemical streams.
 * Each lab narrows these to its own unions; the defaults keep untyped scripts compiling.
 */
export interface StageVocabulary {
  readout: string;
  part: string;
  stream: string;
}

/** pinLabel: a tag on a part showing a live solver readout (never typed text). */
export interface LabelSpec<V extends StageVocabulary = StageVocabulary> {
  at: V['part'];
  readout: V['readout'];
}

/** showChemicals: coloured particles by chemical along these streams; the mix follows the solver. */
export interface ChemicalFlowSpec<V extends StageVocabulary = StageVocabulary> {
  streams: Array<V['stream']>;
  /** Share of each chemical by mass (default) or by moles. */
  basis?: 'mass' | 'mole';
}

/** One step = one idea: at most this many labels, and one highlighted part. */
export const MAX_STAGE_LABELS = 3;

export interface DirectorBeat<TInput, TResult, V extends StageVocabulary = StageVocabulary> {
  id: string;
  title: string;
  targetPartId?: string | null;
  cameraPreset?: string;
  viewMode?: DirectorViewMode;
  shellMode?: ShellMode;
  colorMode?: ColorMode3D;
  overlays?: Partial<StageOverlays3D>;
  workbenchTab?: string;
  inputPatch?: Partial<TInput>;
  pinBaselineBeforePatch?: boolean;
  audioKey?: string;
  fallbackDurationSec?: number;
  /** Up to MAX_STAGE_LABELS live-value labels; cleared when the step ends. */
  labels?: Array<LabelSpec<V>>;
  /** Chemical particles for this step; fade away when the step ends. */
  chemicals?: ChemicalFlowSpec<V>;
  buildNarration: (ctx: { result: TResult; prevResult: TResult | null }) => string;
}

export interface DirectorScript<TInput, TResult, V extends StageVocabulary = StageVocabulary> {
  id: string;
  chapterIndex?: number;
  title: string;
  source: 'guide' | 'live_demo';
  beats: Array<DirectorBeat<TInput, TResult, V>>;
}
```

- [ ] **Step 4: Write `resolveBeatStage`**

Create `src/lib/arena/stageActions.ts`:

```ts
/**
 * What one director step puts on stage, and only that. Every step replaces the whole stage, so
 * labels, the highlight and particles never pile up from step to step.
 */
import {
  MAX_STAGE_LABELS,
  type ChemicalFlowSpec,
  type DirectorBeat,
  type LabelSpec,
  type StageVocabulary,
} from './directorTypes';

export interface BeatStage<V extends StageVocabulary = StageVocabulary> {
  labels: Array<LabelSpec<V>>;
  chemicals: ChemicalFlowSpec<V> | null;
  highlightedPartId: V['part'] | null;
}

export function emptyStage<V extends StageVocabulary = StageVocabulary>(): BeatStage<V> {
  return { labels: [], chemicals: null, highlightedPartId: null };
}

export function resolveBeatStage<TInput, TResult, V extends StageVocabulary>(
  beat: DirectorBeat<TInput, TResult, V> | null,
): BeatStage<V> {
  if (!beat) return emptyStage<V>();
  return {
    labels: (beat.labels ?? []).slice(0, MAX_STAGE_LABELS),
    chemicals: beat.chemicals && beat.chemicals.streams.length > 0 ? beat.chemicals : null,
    highlightedPartId: (beat.targetPartId ?? null) as V['part'] | null,
  };
}
```

- [ ] **Step 5: Thread the generic through the engine**

In `src/lib/arena/useDirectorEngine.ts`:

1. Add `StageVocabulary` to the type import from `./directorTypes`.
2. Run this replacement on the file:

```bash
sed -i 's/DirectorScript<TInput, TResult>/DirectorScript<TInput, TResult, V>/g; s/DirectorBeat<TInput, TResult>/DirectorBeat<TInput, TResult, V>/g' src/lib/arena/useDirectorEngine.ts
```

3. Change the three generic headers to:

```ts
export interface UseDirectorEngineOptions<TInput, TResult, V extends StageVocabulary = StageVocabulary> {
```
```ts
export interface DirectorEngineState<TInput, TResult, V extends StageVocabulary = StageVocabulary> {
```
```ts
export function useDirectorEngine<TInput extends object, TResult, V extends StageVocabulary = StageVocabulary>(
  options: UseDirectorEngineOptions<TInput, TResult, V>,
): DirectorEngineState<TInput, TResult, V> {
```

- [ ] **Step 6: Run the checks and the type check**

Run: `npm run validate:stage && npm run typecheck`
Expected: PASS (`7 stage checks passed.`), and no type errors in any lab: the default `V` keeps every existing `useDirectorEngine<X, Y>` call valid.

- [ ] **Step 7: Commit**

```bash
git add src/lib/arena/directorTypes.ts src/lib/arena/stageActions.ts src/lib/arena/useDirectorEngine.ts scripts/validate-stage.ts
git commit -m "Director: labels and chemicals on a step, typed per lab; each step shows only its own stage

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Plant readout keys and part anchors in plant coordinates

**Files:**
- Create: `src/lib/plant/stageAnchors.ts`
- Create: `src/lib/plant/stageReadouts.ts`
- Modify: `src/lib/three/types.ts` (add `StageLabel3D` after `StageOverlays3D`)
- Modify: `src/components/three/models/PlantBay.tsx` (the three unit `<group>` positions, lines ~448, ~466, ~483)
- Test: `scripts/validate-stage.ts`

**Interfaces:**
- Consumes: `ReadoutDef`, `formatReadout`, `FormattedReadout` (Task 1); `MAX_STAGE_LABELS` (Task 2); `buildCstrSpatialTargets`, `buildHeatExchangerSpatialTargets`, `buildDistillationSpatialTargets` (`src/lib/three/spatialRegistry.ts`); `buildFlashSpatialTargets` (`src/lib/three/flashSpatial.ts`); `E100_LIFT` (`src/lib/plant/piping.ts`); `V102_PLANT_ORIGIN` (`src/lib/flash/layout.ts`).
- Produces (`src/lib/three/types.ts`): `interface StageLabel3D { id: string; position: [number, number, number]; title: string; value: string }`
- Produces (`stageAnchors.ts`):
  - `type PlantStageUnit = 'r100' | 'e100' | 't101' | 'v102'`
  - `type PlantPartId = PlantStageUnit | \`${PlantStageUnit}:${string}\``. A bare unit is anchored above its shell; `unit:id` is a spatial-registry part.
  - `const PLANT_UNIT_PLACEMENT: Record<PlantStageUnit, { position: [number, number, number]; yaw: number }>`
  - `const HIGHLIGHTABLE_UNITS: readonly ['r100', 'e100', 't101']`
  - `toPlantFrame(unit: PlantStageUnit, local: readonly [number, number, number]): [number, number, number]`
  - `interface PlantPartAnchor { id: string; unit: PlantStageUnit; position: [number, number, number]; size: [number, number, number] }`
  - `plantStageParts(): ReadonlyMap<string, PlantPartAnchor>`, `isPlantPartId(id: string): id is PlantPartId`, `plantPartAnchor(id: string): PlantPartAnchor | null`
  - `plantHighlightFor(partId: string | null, focused: PlantFocusId): string | null`
- Produces (`stageReadouts.ts`):
  - `const PLANT_READOUTS` (keys below), `type PlantReadoutKey = keyof typeof PLANT_READOUTS`
  - `isPlantReadoutKey(k: string): k is PlantReadoutKey`
  - `formatPlantReadout(key: PlantReadoutKey, result: PlantResult): FormattedReadout`
  - `buildPlantStageLabels(labels: ReadonlyArray<{ at: string; readout: PlantReadoutKey }>, result: PlantResult): StageLabel3D[]`

Readout keys: `r100.conversion`, `r100.tempC`, `r100.heatReleasedKW`, `r100.feedHeatKW`, `r100.jacketHeatKW`, `r100.residenceTimeS`, `e100.hotInC`, `e100.hotOutC`, `v102.vapourPct`, `v102.poToVapourPct`, `t101.pgKgH`, `t101.topPurity`, `t101.flooding`. The baseline values (from `solvePlant(BASELINE_PLANT_INPUT)`) are 0.876, 74.6 °C, 964, 630, 335 kW, 625 s, 74.6 → 52.0 °C, 3.25 %, 27.1 %, 3117 kg/h, 0.913 and 0.706.

- [ ] **Step 1: Write the failing check**

In `scripts/validate-stage.ts`, insert before the final `console.log`:

```ts
const { solvePlant } = await import('../src/lib/plant/solver');
const { BASELINE_PLANT_INPUT } = await import('../src/lib/plant/schema');
const { PLANT_READOUTS, isPlantReadoutKey, formatPlantReadout, buildPlantStageLabels } = await import('../src/lib/plant/stageReadouts');
const { plantStageParts, isPlantPartId, plantPartAnchor, toPlantFrame, plantHighlightFor } = await import('../src/lib/plant/stageAnchors');
const base = solvePlant(BASELINE_PLANT_INPUT);

console.log('\nPlant readouts and anchors');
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run validate:stage`
Expected: FAIL with `Cannot find module '../src/lib/plant/stageReadouts'`.

- [ ] **Step 3: Add `StageLabel3D`**

In `src/lib/three/types.ts`, after `DEFAULT_OVERLAYS_3D`:

```ts
/** A live-value label pinned in 3D by a director step (or, later, by Gibbs). */
export interface StageLabel3D {
  id: string;
  position: [number, number, number];
  title: string;
  value: string;
}
```

- [ ] **Step 4: Write the anchors**

Create `src/lib/plant/stageAnchors.ts`:

```ts
/**
 * Where things are in the connected plant, for labels, highlights and particle tracks. Part
 * anchors come from the same spatial registries the labs use, moved into plant coordinates by
 * PLANT_UNIT_PLACEMENT, which PlantBay also places its models from.
 */
import { V102_PLANT_ORIGIN } from '@/lib/flash/layout';
import { buildFlashSpatialTargets } from '@/lib/three/flashSpatial';
import {
  buildCstrSpatialTargets,
  buildDistillationSpatialTargets,
  buildHeatExchangerSpatialTargets,
  type SpatialTarget,
} from '@/lib/three/spatialRegistry';
import { E100_LIFT } from './piping';
import { BASELINE_PLANT_INPUT, type PlantFocusId } from './schema';

type V3 = [number, number, number];

export type PlantStageUnit = 'r100' | 'e100' | 't101' | 'v102';

/** A unit ("r100", anchored above its shell) or one of its parts ("r100:cooling_jacket"). */
export type PlantPartId = PlantStageUnit | `${PlantStageUnit}:${string}`;

export const PLANT_UNIT_PLACEMENT: Record<PlantStageUnit, { position: V3; yaw: number }> = {
  r100: { position: [-5.4, 0, 0], yaw: 0 },
  e100: { position: [-0.5, E100_LIFT, 0], yaw: -Math.PI / 2 },
  t101: { position: [4.8, 0, 0], yaw: 0 },
  v102: { position: [V102_PLANT_ORIGIN[0], V102_PLANT_ORIGIN[1], V102_PLANT_ORIGIN[2]], yaw: 0 },
};

/** PlantBay passes highlightedPartId only to these models (V-102 here is a neighbour drum). */
export const HIGHLIGHTABLE_UNITS = ['r100', 'e100', 't101'] as const;

const SHELL_PART: Record<PlantStageUnit, string> = {
  r100: 'vessel_shell',
  e100: 'shell',
  t101: 'tower_shell',
  v102: 'shell',
};

/** V-102's drum and internals sit the same in its lab and in the plant; its lab pipework does not. */
const V102_PLANT_PARTS = new Set(['shell', 'inlet_device', 'mesh_pad', 'vortex_breaker']);

export interface PlantPartAnchor {
  id: string;
  unit: PlantStageUnit;
  position: V3;
  size: V3;
}

/** A point in a unit's own frame, in plant coordinates (yaw about +y, as three.js rotates). */
export function toPlantFrame(unit: PlantStageUnit, local: readonly [number, number, number]): V3 {
  const { position, yaw } = PLANT_UNIT_PLACEMENT[unit];
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const [x, y, z] = local;
  return [position[0] + c * x + s * z, position[1] + y, position[2] - s * x + c * z];
}

function unitTargets(): Record<PlantStageUnit, SpatialTarget[]> {
  const col = BASELINE_PLANT_INPUT.t101;
  const hx = BASELINE_PLANT_INPUT.e100;
  return {
    r100: buildCstrSpatialTargets(),
    e100: buildHeatExchangerSpatialTargets({ baffleCount: hx.baffleCount, tubePasses: hx.tubePasses }),
    t101: buildDistillationSpatialTargets({ stages: col.stages, feedStage: col.feedStage }),
    v102: buildFlashSpatialTargets().filter((t) => V102_PLANT_PARTS.has(t.id)),
  };
}

let cache: Map<string, PlantPartAnchor> | null = null;

export function plantStageParts(): ReadonlyMap<string, PlantPartAnchor> {
  if (cache) return cache;
  const map = new Map<string, PlantPartAnchor>();
  for (const [unit, targets] of Object.entries(unitTargets()) as Array<[PlantStageUnit, SpatialTarget[]]>) {
    for (const t of targets) {
      const id = `${unit}:${t.id}`;
      map.set(id, { id, unit, position: toPlantFrame(unit, t.anchor), size: [...t.boundsSize] as V3 });
    }
    const shell = targets.find((t) => t.id === SHELL_PART[unit]);
    if (!shell) throw new Error(`${unit} has no ${SHELL_PART[unit]} in its spatial registry`);
    const above: V3 = [shell.anchor[0], shell.anchor[1] + shell.boundsSize[1] / 2 + 0.2, shell.anchor[2]];
    map.set(unit, { id: unit, unit, position: toPlantFrame(unit, above), size: [...shell.boundsSize] as V3 });
  }
  cache = map;
  return map;
}

export function isPlantPartId(id: string): id is PlantPartId {
  return plantStageParts().has(id);
}

export function plantPartAnchor(id: string): PlantPartAnchor | null {
  return plantStageParts().get(id) ?? null;
}

/** The model-local part id to glow, only while its unit is the one in focus. */
export function plantHighlightFor(partId: string | null, focused: PlantFocusId): string | null {
  if (!partId) return null;
  const [unit, local] = partId.split(':');
  if (!local || unit !== focused) return null;
  return (HIGHLIGHTABLE_UNITS as readonly string[]).includes(unit) ? local : null;
}
```

- [ ] **Step 5: Write the plant readouts**

Create `src/lib/plant/stageReadouts.ts`:

```ts
/**
 * The plant's label vocabulary: each key names one live number in PlantResult. Labels are built
 * from these keys and the shared formatter, never from typed text.
 */
import { MAX_STAGE_LABELS } from '@/lib/arena/directorTypes';
import { formatReadout, type FormattedReadout, type ReadoutDef } from '@/lib/arena/stageReadouts';
import type { StageLabel3D } from '@/lib/three/types';
import type { PlantResult } from './schema';
import { plantPartAnchor } from './stageAnchors';

export const PLANT_READOUTS = {
  'r100.conversion': { label: 'Conversion', unit: 'fraction_pct', read: (r) => r.r100.conversion },
  'r100.tempC': { label: 'Reactor', unit: 'degC', read: (r) => r.r100.tempC },
  'r100.heatReleasedKW': { label: 'Heat released', unit: 'kW', read: (r) => r.r100.qGenKW },
  'r100.feedHeatKW': { label: 'Warms the feed', unit: 'kW', read: (r) => r.r100.qSensibleFeedKW },
  'r100.jacketHeatKW': { label: 'Jacket removes', unit: 'kW', read: (r) => r.r100.qJacketKW },
  'r100.residenceTimeS': { label: 'Residence time', unit: 's', read: (r) => r.r100.residenceTimeSec },
  'e100.hotInC': { label: 'Hot in', unit: 'degC', read: (r) => r.e100.tHotInC },
  'e100.hotOutC': { label: 'Hot out', unit: 'degC', read: (r) => r.e100.tHotOutC },
  'v102.vapourPct': { label: 'Vapour', unit: 'pct', read: (r) => r.v102?.vapourMolPct ?? null },
  'v102.poToVapourPct': { label: 'PO to vapour', unit: 'pct', read: (r) => r.v102?.poRecoveryPct ?? null },
  't101.pgKgH': { label: 'PG product', unit: 'kg_h', read: (r) => r.pgProdKgH },
  't101.topPurity': { label: 'Top purity', unit: 'fraction_pct', read: (r) => r.t101.xD },
  't101.flooding': { label: 'Flooding', unit: 'fraction_pct', read: (r) => r.t101.maxFloodFrac },
} satisfies Record<string, ReadoutDef<PlantResult>>;

export type PlantReadoutKey = keyof typeof PLANT_READOUTS;

export function isPlantReadoutKey(k: string): k is PlantReadoutKey {
  return Object.hasOwn(PLANT_READOUTS, k);
}

export function formatPlantReadout(key: PlantReadoutKey, result: PlantResult): FormattedReadout {
  return formatReadout<PlantResult, PlantReadoutKey>(PLANT_READOUTS, key, result);
}

/** Height between two labels pinned to the same part (m). */
const LABEL_STACK_M = 0.38;

export function buildPlantStageLabels(
  labels: ReadonlyArray<{ at: string; readout: PlantReadoutKey }>,
  result: PlantResult,
): StageLabel3D[] {
  const out: StageLabel3D[] = [];
  const onPart = new Map<string, number>();
  for (const l of labels.slice(0, MAX_STAGE_LABELS)) {
    const anchor = plantPartAnchor(l.at);
    if (!anchor || !isPlantReadoutKey(l.readout)) continue;
    const n = onPart.get(l.at) ?? 0;
    onPart.set(l.at, n + 1);
    const f = formatPlantReadout(l.readout, result);
    out.push({
      id: `${l.at}|${l.readout}`,
      position: [anchor.position[0], anchor.position[1] + n * LABEL_STACK_M, anchor.position[2]],
      title: f.label,
      value: f.text,
    });
  }
  return out;
}
```

- [ ] **Step 6: Place PlantBay's units from the same table**

In `src/components/three/models/PlantBay.tsx`, add `import { PLANT_UNIT_PLACEMENT } from '@/lib/plant/stageAnchors';` and replace the three unit group openings:

```tsx
      <group position={PLANT_UNIT_PLACEMENT.r100.position}>
```
```tsx
      <group position={PLANT_UNIT_PLACEMENT.e100.position} rotation={[0, PLANT_UNIT_PLACEMENT.e100.yaw, 0]}>
```
```tsx
      <group position={PLANT_UNIT_PLACEMENT.t101.position}>
```

(They replace `[-5.4, 0, 0]`, `[-0.5, E100_LIFT, 0]` with `rotation={[0, -Math.PI / 2, 0]}`, and `[4.8, 0, 0]`. The values are identical, so nothing moves. If `E100_LIFT` is no longer used elsewhere in the file, `npm run lint` will say so; it still is, for the E-100 piers.)

- [ ] **Step 7: Run the checks, type check and lint**

Run: `npm run validate:stage && npm run typecheck && npm run lint`
Expected: PASS (`13 stage checks passed.`), no type or lint errors.

- [ ] **Step 8: Commit**

```bash
git add src/lib/plant/stageAnchors.ts src/lib/plant/stageReadouts.ts src/lib/three/types.ts src/components/three/models/PlantBay.tsx scripts/validate-stage.ts
git commit -m "Plant stage: typed readout keys over the solver result and part anchors in plant coordinates

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Chemical particles: palette, budget, mix and plant tracks

**Files:**
- Create: `src/lib/three/chemicalParticles.ts`
- Create: `src/lib/plant/stageChemicals.ts`
- Test: `scripts/validate-stage.ts`

**Interfaces:**
- Consumes: `approach` (`src/lib/three/motion.ts`); `plantPartAnchor` (Task 3); `S1_POINTS`, `S2_POINTS`, `S3_POINTS`, `S3_RISER_POINTS`, `S6_PLANT_SPEC`, `S7_POINTS` (`src/lib/plant/piping.ts`); `PLANT_MW`, `PlantResult`, `PlantStream` (`src/lib/plant/schema.ts`).
- Produces (`chemicalParticles.ts`):
  - `const CHEMICAL_SPECIES = ['po', 'h2o', 'pg', 'meoh', 'light_key', 'heavy_key'] as const`, `type ChemicalSpecies`
  - `const CHEMICAL_COLORS: Record<ChemicalSpecies, string>`, `const CHEMICAL_NAMES: Record<ChemicalSpecies, string>`
  - `type ChemicalMix = Partial<Record<ChemicalSpecies, number>>`
  - `interface ChemicalTrack { id: string; points: ReadonlyArray<readonly [number, number, number]>; from: ChemicalMix; to: ChemicalMix; spread: number; speed: number; count: number }`
  - `const MAX_CHEMICAL_PARTICLES = 480`
  - `chemicalParticleBudget(p: { isMobile: boolean; isConstrained: boolean; viewportWidth: number }): number`
  - `polylineLength(points): number`, `allocateParticles(lengths: number[], budget: number, minEach?: number): number[]`
  - `normaliseMix(m: ChemicalMix): ChemicalMix`, `particleSeed(i: number): number`
  - `pickSpeciesAt(from: ChemicalMix, to: ChemicalMix, u: number, r: number): ChemicalSpecies` (allocation-free; mixes must be normalised)
  - `interface ParticleFade { shownKey: string | null; level: number }`, `stepParticleFade(state: ParticleFade, wantedKey: string | null, dt: number, tau?: number): ParticleFade`
- Produces (`stageChemicals.ts`):
  - `const PLANT_CHEMICAL_TRACKS = ['s1', 's2', 's3', 's6', 's7', 'r100', 'v102_vapour', 'v102_liquid', 't101_top', 't101_bottom'] as const`, `type PlantChemicalTrackId`
  - `isPlantChemicalTrack(id: string): id is PlantChemicalTrackId`
  - `buildPlantChemicalTracks(result: PlantResult, spec: { streams: ReadonlyArray<PlantChemicalTrackId>; basis?: 'mass' | 'mole' }, budget: number): ChemicalTrack[]`

- [ ] **Step 1: Write the failing check**

In `scripts/validate-stage.ts`, insert before the final `console.log`:

```ts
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run validate:stage`
Expected: FAIL with `Cannot find module '../src/lib/three/chemicalParticles'`.

- [ ] **Step 3: Write the generic particle logic**

Create `src/lib/three/chemicalParticles.ts`:

```ts
/**
 * showChemicals, without three.js: the shared chemical colours, how many particles a device gets,
 * how they are shared between tracks, which chemical each one shows and how they fade between
 * steps. ChemicalParticles draws them; each lab builds its own tracks.
 */
import { approach } from './motion';

export const CHEMICAL_SPECIES = ['po', 'h2o', 'pg', 'meoh', 'light_key', 'heavy_key'] as const;
export type ChemicalSpecies = (typeof CHEMICAL_SPECIES)[number];

/** One colour language across labs. */
export const CHEMICAL_COLORS: Record<ChemicalSpecies, string> = {
  po: '#f97316',
  h2o: '#38bdf8',
  pg: '#22c55e',
  meoh: '#c084fc',
  light_key: '#facc15',
  heavy_key: '#ec4899',
};

export const CHEMICAL_NAMES: Record<ChemicalSpecies, string> = {
  po: 'Propylene oxide',
  h2o: 'Water',
  pg: 'Propylene glycol',
  meoh: 'Methanol',
  light_key: 'Light key',
  heavy_key: 'Heavy key',
};

export type ChemicalMix = Partial<Record<ChemicalSpecies, number>>;

export interface ChemicalTrack {
  id: string;
  /** Path in scene coordinates, from where particles enter to where they leave. */
  points: ReadonlyArray<readonly [number, number, number]>;
  /** Normalised mix where particles enter and where they leave; equal on a plain pipe. */
  from: ChemicalMix;
  to: ChemicalMix;
  /** How far particles stray from the path (m). */
  spread: number;
  /** Fraction of the path travelled per second. */
  speed: number;
  count: number;
}

export const MAX_CHEMICAL_PARTICLES = 480;

/** Fewer particles on small screens and weak devices; never more than the cap. */
export function chemicalParticleBudget(p: { isMobile: boolean; isConstrained: boolean; viewportWidth: number }): number {
  if (p.viewportWidth < 420) return 120;
  if (p.isMobile || p.viewportWidth < 768) return 140;
  if (p.isConstrained) return 240;
  return MAX_CHEMICAL_PARTICLES;
}

export function polylineLength(points: ReadonlyArray<readonly [number, number, number]>): number {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay, az] = points[i - 1];
    const [bx, by, bz] = points[i];
    len += Math.hypot(bx - ax, by - ay, bz - az);
  }
  return len;
}

/** Shares the budget by path length, with a few on every track; the sum never exceeds the budget. */
export function allocateParticles(lengths: number[], budget: number, minEach = 6): number[] {
  if (lengths.length === 0) return [];
  const total = lengths.reduce((a, b) => a + b, 0) || 1;
  const floor = Math.min(minEach, Math.floor(budget / lengths.length));
  const spare = Math.max(0, budget - floor * lengths.length);
  return lengths.map((l) => floor + Math.floor((spare * l) / total));
}

export function normaliseMix(m: ChemicalMix): ChemicalMix {
  let total = 0;
  for (const s of CHEMICAL_SPECIES) total += Math.max(0, m[s] ?? 0);
  if (total <= 0) return {};
  const out: ChemicalMix = {};
  for (const s of CHEMICAL_SPECIES) {
    const v = Math.max(0, m[s] ?? 0);
    if (v > 0) out[s] = v / total;
  }
  return out;
}

/** Evenly spread numbers in [0, 1): a few particles already show the mix in the right shares. */
export function particleSeed(i: number): number {
  return (i * 0.6180339887498949) % 1;
}

function smooth(u: number): number {
  const t = Math.max(0, Math.min(1, (u - 0.15) / 0.7));
  return t * t * (3 - 2 * t);
}

/** Which chemical the particle with seed r shows at fraction u along its track (no allocation). */
export function pickSpeciesAt(from: ChemicalMix, to: ChemicalMix, u: number, r: number): ChemicalSpecies {
  const k = smooth(u);
  let acc = 0;
  let last: ChemicalSpecies = 'h2o';
  for (const s of CHEMICAL_SPECIES) {
    const share = (1 - k) * (from[s] ?? 0) + k * (to[s] ?? 0);
    if (share <= 0) continue;
    last = s;
    acc += share;
    if (r < acc) return s;
  }
  return last;
}

export interface ParticleFade {
  /** Tracks being drawn (ids joined), or null. */
  shownKey: string | null;
  /** 0 hidden .. 1 fully shown. */
  level: number;
}

/** Old streams fade out before new ones fade in; a step with none fades them away. */
export function stepParticleFade(state: ParticleFade, wantedKey: string | null, dt: number, tau = 0.18): ParticleFade {
  if (state.shownKey !== wantedKey) {
    if (state.shownKey === null || state.level <= 0.02) return { shownKey: wantedKey, level: 0 };
    return { shownKey: state.shownKey, level: approach(state.level, 0, tau, dt) };
  }
  const level = approach(state.level, state.shownKey === null ? 0 : 1, tau, dt);
  return { shownKey: state.shownKey, level: state.shownKey === null ? 0 : level };
}
```

- [ ] **Step 4: Write the plant tracks**

Create `src/lib/plant/stageChemicals.ts`:

```ts
/**
 * The plant's chemical tracks: its pipes (S-1, S-2, S-3 with its riser, S-6, S-7) and paths
 * inside R-100, V-102 and T-101. Each track takes its mix from the solved streams, so the
 * particles change when the plant does: PO turns into PG along R-100, and PO-rich vapour leaves
 * the top of V-102.
 */
import {
  allocateParticles,
  normaliseMix,
  polylineLength,
  type ChemicalMix,
  type ChemicalTrack,
} from '@/lib/three/chemicalParticles';
import { S1_POINTS, S2_POINTS, S3_POINTS, S3_RISER_POINTS, S6_PLANT_SPEC, S7_POINTS } from './piping';
import { PLANT_MW, type PlantResult, type PlantStream } from './schema';
import { plantPartAnchor } from './stageAnchors';

export const PLANT_CHEMICAL_TRACKS = [
  's1',
  's2',
  's3',
  's6',
  's7',
  'r100',
  'v102_vapour',
  'v102_liquid',
  't101_top',
  't101_bottom',
] as const;
export type PlantChemicalTrackId = (typeof PLANT_CHEMICAL_TRACKS)[number];

export function isPlantChemicalTrack(id: string): id is PlantChemicalTrackId {
  return (PLANT_CHEMICAL_TRACKS as readonly string[]).includes(id);
}

type V3 = [number, number, number];
type StreamKey = keyof PlantResult['streams'];

interface TrackGeometry {
  points: V3[];
  spread: number;
  speed: number;
  from: StreamKey;
  to: StreamKey;
}

function anchorOf(id: string): { position: V3; size: V3 } {
  const a = plantPartAnchor(id);
  if (!a) throw new Error(`no plant anchor ${id}`);
  return a;
}

/** A downward helix inside R-100: the feed comes in at the top and leaves reacted at the bottom. */
function r100Helix(): V3[] {
  const { position: [cx, cy, cz], size } = anchorOf('r100:vessel_shell');
  const radius = size[0] * 0.28;
  const top = cy + size[1] * 0.32;
  const bottom = cy - size[1] * 0.32;
  const steps = 48;
  const pts: V3[] = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps;
    const a = f * Math.PI * 2 * 3;
    pts.push([cx + Math.cos(a) * radius, top + (bottom - top) * f, cz + Math.sin(a) * radius]);
  }
  return pts;
}

function geometry(id: PlantChemicalTrackId): TrackGeometry {
  switch (id) {
    case 's1':
      return { points: S1_POINTS.map((p) => [...p] as V3), spread: 0.02, speed: 0.12, from: 's1', to: 's1' };
    case 's2':
      return { points: S2_POINTS.map((p) => [...p] as V3), spread: 0.02, speed: 0.12, from: 's2', to: 's2' };
    case 's3':
      return {
        points: [...S3_POINTS, ...S3_RISER_POINTS.slice(1)].map((p) => [...p] as V3),
        spread: 0.02,
        speed: 0.12,
        from: 's3',
        to: 's3',
      };
    case 's6':
      return { points: S6_PLANT_SPEC.points.map((p) => [...p] as V3), spread: 0.05, speed: 0.25, from: 's6', to: 's6' };
    case 's7':
      return { points: S7_POINTS.map((p) => [...p] as V3), spread: 0.02, speed: 0.1, from: 's7', to: 's7' };
    case 'r100':
      return { points: r100Helix(), spread: 0.08, speed: 0.06, from: 's1', to: 's2' };
    case 'v102_vapour': {
      const inlet = anchorOf('v102:inlet_device').position;
      const shell = anchorOf('v102:shell');
      const topY = shell.position[1] + shell.size[1] / 2 - 0.15;
      return { points: [inlet, [shell.position[0], topY, shell.position[2]]], spread: 0.3, speed: 0.3, from: 's3', to: 's6' };
    }
    case 'v102_liquid': {
      const inlet = anchorOf('v102:inlet_device').position;
      const shell = anchorOf('v102:shell');
      const bottomY = shell.position[1] - shell.size[1] / 2 + 0.2;
      return { points: [inlet, [shell.position[0], bottomY, shell.position[2]]], spread: 0.3, speed: 0.08, from: 's3', to: 's7' };
    }
    case 't101_top':
    case 't101_bottom': {
      const tower = anchorOf('t101:tower_shell');
      const feedY = anchorOf('t101:feed_nozzle').position[1];
      const [x, , z] = tower.position;
      const endY =
        id === 't101_top'
          ? tower.position[1] + tower.size[1] / 2 - 0.25
          : tower.position[1] - tower.size[1] / 2 + 0.25;
      return {
        points: [[x, feedY, z], [x, endY, z]],
        spread: 0.28,
        speed: id === 't101_top' ? 0.14 : 0.08,
        from: 's7',
        to: id === 't101_top' ? 's4' : 's5',
      };
    }
  }
}

const geometryCache = new Map<PlantChemicalTrackId, TrackGeometry>();
function cachedGeometry(id: PlantChemicalTrackId): TrackGeometry {
  let g = geometryCache.get(id);
  if (!g) {
    g = geometry(id);
    geometryCache.set(id, g);
  }
  return g;
}

function streamMix(s: PlantStream, basis: 'mass' | 'mole'): ChemicalMix {
  const f = s.moleFrac;
  const w = basis === 'mass' ? PLANT_MW : { po: 1, meoh: 1, h2o: 1, pg: 1 };
  return normaliseMix({ po: f.po * w.po, meoh: f.meoh * w.meoh, h2o: f.h2o * w.h2o, pg: f.pg * w.pg });
}

export function buildPlantChemicalTracks(
  result: PlantResult,
  spec: { streams: ReadonlyArray<PlantChemicalTrackId>; basis?: 'mass' | 'mole' },
  budget: number,
): ChemicalTrack[] {
  const basis = spec.basis ?? 'mass';
  const geos = spec.streams.map((id) => ({ id, g: cachedGeometry(id) }));
  const counts = allocateParticles(geos.map(({ g }) => polylineLength(g.points)), budget);
  return geos.map(({ id, g }, i) => {
    const flowing = result.streams[g.to].molarFlowKmolH > 1e-6 && result.streams[g.from].molarFlowKmolH > 1e-6;
    return {
      id,
      points: g.points,
      from: streamMix(result.streams[g.from], basis),
      to: streamMix(result.streams[g.to], basis),
      spread: g.spread,
      speed: g.speed,
      count: flowing ? counts[i] : 0,
    };
  });
}
```

- [ ] **Step 5: Run the checks and the type check**

Run: `npm run validate:stage && npm run typecheck`
Expected: PASS (`20 stage checks passed.`).

- [ ] **Step 6: Commit**

```bash
git add src/lib/three/chemicalParticles.ts src/lib/plant/stageChemicals.ts scripts/validate-stage.ts
git commit -m "Stage: chemical colours, a particle budget per device, and plant tracks whose mix follows the solver

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Draw labels and particles on the stage

**Files:**
- Create: `src/components/three/StageLabels.tsx`
- Create: `src/components/three/ChemicalParticles.tsx`
- Modify: `src/components/three/ModelStage.tsx` (props interface ~line 1317, destructuring ~line 1490, render after `ProbePins` ~line 1884)
- Modify: `src/components/three/PersistentStageProvider.tsx` (`areStagePropsEqual`, ~line 62)
- Test: `scripts/validate-stage.ts`

**Interfaces:**
- Consumes: `StageLabel3D` (Task 3); `ChemicalTrack`, `CHEMICAL_COLORS`, `CHEMICAL_SPECIES`, `MAX_CHEMICAL_PARTICLES`, `particleSeed`, `pickSpeciesAt`, `stepParticleFade`, `ParticleFade` (Task 4); `useSafeDispose` (`src/lib/three/useDispose.ts`).
- Produces:
  - `StageLabels({ labels, dark }: { labels: StageLabel3D[]; dark: boolean })`
  - `ChemicalParticles({ tracks }: { tracks: ChemicalTrack[] | null })`
  - `ModelStageProps.stageLabels?: StageLabel3D[]` and `ModelStageProps.chemicalTracks?: ChemicalTrack[] | null`

- [ ] **Step 1: Write the failing guard**

These are React three components with no unit-testable logic left (the logic is in Task 4). The persistent stage drops prop changes it does not compare, so guard that link. In `scripts/validate-stage.ts`, insert before the final `console.log`:

```ts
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
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run validate:stage`
Expected: FAIL at `the persistent stage passes on new labels and particle tracks`.

- [ ] **Step 3: Write `StageLabels`**

Create `src/components/three/StageLabels.tsx`:

```tsx
'use client';

import { Html } from '@react-three/drei';
import type { StageLabel3D } from '@/lib/three/types';

const ACCENT = '#38BDF8';

/** Live-value chips pinned to parts by a director step. DOM only: no draw calls. */
export function StageLabels({ labels, dark }: { labels: StageLabel3D[]; dark: boolean }) {
  const chipBg = dark ? 'rgba(14, 19, 27, 0.92)' : 'rgba(255, 255, 255, 0.95)';
  const ink = dark ? '#F1F5F9' : '#0F172A';
  return (
    <>
      {labels.map((l) => (
        <Html key={l.id} position={l.position} center zIndexRange={[19, 15]} eps={0.01}>
          <div
            data-testid="stage-label"
            className="pointer-events-none flex flex-col items-center whitespace-nowrap rounded-lg border px-2 py-1 leading-tight tabular-nums shadow-md"
            style={{ backgroundColor: chipBg, borderColor: ACCENT, color: ink }}
          >
            <span className="text-[10px] font-medium opacity-70">{l.title}</span>
            <span className="text-[12.5px] font-semibold">{l.value}</span>
          </div>
        </Html>
      ))}
    </>
  );
}
```

- [ ] **Step 4: Write `ChemicalParticles`**

Create `src/components/three/ChemicalParticles.tsx`:

```tsx
'use client';

/**
 * Every chemical particle on the stage in one instanced mesh: one draw call while shown, none while
 * hidden. Drawn without depth testing, like probe pins, so they read through pipe walls and closed
 * shells as a teaching overlay. The mix follows the tracks it is given; a change of streams fades
 * the old ones out first.
 */

import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import {
  CHEMICAL_COLORS,
  CHEMICAL_SPECIES,
  MAX_CHEMICAL_PARTICLES,
  particleSeed,
  pickSpeciesAt,
  stepParticleFade,
  type ChemicalSpecies,
  type ChemicalTrack,
  type ParticleFade,
} from '@/lib/three/chemicalParticles';
import { useSafeDispose } from '@/lib/three/useDispose';

const NO_RAYCAST = () => null;

export function ChemicalParticles({ tracks }: { tracks: ChemicalTrack[] | null }) {
  const geo = useMemo(() => new THREE.IcosahedronGeometry(0.035, 1), []);
  const mat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, depthWrite: false, toneMapped: false }),
    [],
  );
  useSafeDispose(geo, (g) => g.dispose());
  useSafeDispose(mat, (m) => m.dispose());

  const colors = useMemo(
    () =>
      Object.fromEntries(CHEMICAL_SPECIES.map((s) => [s, new THREE.Color(CHEMICAL_COLORS[s])])) as Record<
        ChemicalSpecies,
        THREE.Color
      >,
    [],
  );
  const curves = useMemo(() => new WeakMap<ChemicalTrack['points'], THREE.CurvePath<THREE.Vector3>>(), []);
  const scratch = useMemo(() => ({ pos: new THREE.Vector3(), dummy: new THREE.Object3D() }), []);

  const meshRef = useRef<THREE.InstancedMesh>(null);
  const wantedRef = useRef<ChemicalTrack[] | null>(tracks);
  const shownRef = useRef<ChemicalTrack[] | null>(null);
  const fadeRef = useRef<ParticleFade>({ shownKey: null, level: 0 });
  const clockRef = useRef(0);

  useEffect(() => {
    wantedRef.current = tracks;
  }, [tracks]);

  const curveFor = (t: ChemicalTrack): THREE.CurvePath<THREE.Vector3> => {
    let c = curves.get(t.points);
    if (!c) {
      c = new THREE.CurvePath<THREE.Vector3>();
      for (let i = 1; i < t.points.length; i++) {
        c.add(new THREE.LineCurve3(new THREE.Vector3(...t.points[i - 1]), new THREE.Vector3(...t.points[i])));
      }
      curves.set(t.points, c);
    }
    return c;
  };

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(delta, 0.05);
    const wanted = wantedRef.current;
    const wantedKey = wanted && wanted.length > 0 ? wanted.map((t) => t.id).join('|') : null;
    const fade = stepParticleFade(fadeRef.current, wantedKey, dt);
    fadeRef.current = fade;
    // Same streams: take the newest mix at once (it follows the solver live).
    if (fade.shownKey === wantedKey) shownRef.current = wanted;
    const shown = fade.shownKey ? shownRef.current : null;
    if (!shown || fade.level <= 0.001) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    clockRef.current = (clockRef.current + dt) % 10_000;
    let n = 0;
    for (const t of shown) {
      if (t.count <= 0 || t.points.length < 2) continue;
      const curve = curveFor(t);
      for (let i = 0; i < t.count && n < MAX_CHEMICAL_PARTICLES; i++, n++) {
        const u = (i / t.count + clockRef.current * t.speed) % 1;
        curve.getPointAt(u, scratch.pos);
        const a = particleSeed(i + 7) * Math.PI * 2;
        const r = t.spread * Math.sqrt(particleSeed(i + 13));
        scratch.dummy.position.set(scratch.pos.x + Math.cos(a) * r, scratch.pos.y + Math.sin(a) * r * 0.5, scratch.pos.z + Math.sin(a) * r);
        scratch.dummy.scale.setScalar(fade.level);
        scratch.dummy.updateMatrix();
        mesh.setMatrixAt(n, scratch.dummy.matrix);
        mesh.setColorAt(n, colors[pickSpeciesAt(t.from, t.to, u, particleSeed(i))]);
      }
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[geo, mat, MAX_CHEMICAL_PARTICLES]}
      frustumCulled={false}
      raycast={NO_RAYCAST}
      renderOrder={13}
      visible={false}
    />
  );
}
```

The mesh starts hidden and is never precompiled (no `userData.precompile`). The default plant page and the home page therefore draw, compile and upload nothing new, and `perf:budget` is unchanged.

- [ ] **Step 5: Wire the stage**

In `src/components/three/ModelStage.tsx`:

1. Imports, next to `import { ProbePins } from './ProbePins';`:

```ts
import { ChemicalParticles } from './ChemicalParticles';
import { StageLabels } from './StageLabels';
import type { ChemicalTrack } from '@/lib/three/chemicalParticles';
```

and add `type StageLabel3D` to the existing import from `@/lib/three/types`.

2. In `interface ModelStageProps`, after `probeVolume?: ProbeVolume;`:

```ts
  /** Live-value labels pinned by a director step. */
  stageLabels?: StageLabel3D[];
  /** Chemical particle tracks for this step; null or omitted shows none. */
  chemicalTracks?: ChemicalTrack[] | null;
```

3. In the destructuring after `probeVolume,`, add `stageLabels,` and `chemicalTracks,`.

4. Directly after the `ProbePins` block:

```tsx
            {!preview && stageLabels && stageLabels.length > 0 && (
              <StageLabels labels={stageLabels} dark={theme.dark} />
            )}
            {!preview && <ChemicalParticles tracks={chemicalTracks ?? null} />}
```

In `src/components/three/PersistentStageProvider.tsx`, inside `areStagePropsEqual`'s big `if`, after `a.probeVolume !== b.probeVolume ||`:

```ts
    a.stageLabels !== b.stageLabels ||
    a.chemicalTracks !== b.chemicalTracks ||
```

- [ ] **Step 6: Run the checks, type check and lint**

Run: `npm run validate:stage && npm run typecheck && npm run lint`
Expected: PASS (`22 stage checks passed.`), no errors.

- [ ] **Step 7: Commit**

```bash
git add src/components/three/StageLabels.tsx src/components/three/ChemicalParticles.tsx src/components/three/ModelStage.tsx src/components/three/PersistentStageProvider.tsx scripts/validate-stage.ts
git commit -m "Stage: live-value labels in 3D and chemical particles in one instanced mesh

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Typed plant scripts and check 2

**Files:**
- Create: `src/lib/plant/stageChecks.ts`
- Modify: `src/data/plant/director-scripts.ts` (types at lines 13–14; `PLANT_WALKTHROUGH` beats; new export `PLANT_DIRECTOR_SCRIPTS`)
- Test: `scripts/validate-stage.ts`

**Interfaces:**
- Consumes: `PlantReadoutKey`, `isPlantReadoutKey` (Task 3); `PlantPartId`, `isPlantPartId`, `HIGHLIGHTABLE_UNITS` (Task 3); `PlantChemicalTrackId`, `isPlantChemicalTrack` (Task 4); `MAX_STAGE_LABELS` (Task 2); `getPlantPresets` (`src/lib/plant/presets.ts`); `PlantInputSchema` (`src/lib/plant/schema.ts`).
- Produces:
  - `interface PlantStageVocabulary { readout: PlantReadoutKey; part: PlantPartId; stream: PlantChemicalTrackId }` (in `director-scripts.ts`)
  - `type PlantDirectorBeat = DirectorBeat<PlantInput, PlantResult, PlantStageVocabulary>`, `type PlantDirectorScript = DirectorScript<PlantInput, PlantResult, PlantStageVocabulary>`
  - `const PLANT_DIRECTOR_SCRIPTS: PlantDirectorScript[]`
  - `checkPlantStageScript(script: PlantDirectorScript, base?: PlantInput): string[]`

- [ ] **Step 1: Write the failing check**

In `scripts/validate-stage.ts`, insert before the final `console.log`:

```ts
const { PLANT_DIRECTOR_SCRIPTS, PLANT_WALKTHROUGH } = await import('../src/data/plant/director-scripts');
const { checkPlantStageScript } = await import('../src/lib/plant/stageChecks');

console.log('\nCheck 2: every name on stage is real, every control in range');
await check('every plant script passes', () => {
  assert.ok(PLANT_DIRECTOR_SCRIPTS.includes(PLANT_WALKTHROUGH));
  for (const s of PLANT_DIRECTOR_SCRIPTS) assert.deepEqual(checkPlantStageScript(s), [], s.id);
});
await check('the cooling story now shows labels and chemicals', () => {
  assert.ok(PLANT_WALKTHROUGH.beats.some((b) => (b.labels ?? []).length > 0));
  assert.ok(PLANT_WALKTHROUGH.beats.some((b) => (b.chemicals?.streams ?? []).length > 0));
  assert.ok(PLANT_WALKTHROUGH.beats.at(-1)!.labels === undefined, 'the last step clears the stage');
});
await check('a broken script is caught, with the step named', () => {
  type AnyBeat = (typeof PLANT_WALKTHROUGH.beats)[number];
  const broken = (patch: Record<string, unknown>) => ({
    ...PLANT_WALKTHROUGH,
    beats: [{ ...PLANT_WALKTHROUGH.beats[0], ...patch } as unknown as AnyBeat],
  });
  const first = (patch: Record<string, unknown>) => checkPlantStageScript(broken(patch)).join('\n');
  assert.match(first({ labels: [{ at: 'r100', readout: 'r100.nope' }] }), /beat_01_overview: unknown readout "r100.nope"/);
  assert.match(first({ labels: [{ at: 'r100:nope', readout: 'r100.tempC' }] }), /unknown part "r100:nope"/);
  assert.match(first({ labels: Array(4).fill({ at: 'r100', readout: 'r100.tempC' }) }), /4 labels \(max 3\)/);
  assert.match(first({ chemicals: { streams: ['s9'] } }), /unknown chemical stream "s9"/);
  assert.match(first({ targetPartId: 'v102:mesh_pad' }), /cannot point at "v102:mesh_pad"/);
  assert.match(first({ cameraPreset: 'nowhere' }), /camera view "nowhere"/);
  assert.match(first({ workbenchTab: 'operate', inputPatch: undefined }), /opens the workbench without changing a control/);
  assert.match(
    first({ inputPatch: { r100: { ...BASELINE_PLANT_INPUT.r100, coolantFlowKgS: 99 } } }),
    /control out of range \(r100\.coolantFlowKgS\)/,
  );
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run validate:stage`
Expected: FAIL. Either `PLANT_DIRECTOR_SCRIPTS` is undefined or `Cannot find module '../src/lib/plant/stageChecks'`.

- [ ] **Step 3: Type the plant scripts and add stage actions to the cooling story**

In `src/data/plant/director-scripts.ts`, replace the two type lines (13–14) with:

```ts
import type { PlantPartId } from '@/lib/plant/stageAnchors';
import type { PlantChemicalTrackId } from '@/lib/plant/stageChemicals';
import type { PlantReadoutKey } from '@/lib/plant/stageReadouts';

/** What a plant script may put on stage; check 2 (validate:stage) proves each name exists. */
export interface PlantStageVocabulary {
  readout: PlantReadoutKey;
  part: PlantPartId;
  stream: PlantChemicalTrackId;
}

export type PlantDirectorBeat = DirectorBeat<PlantInput, PlantResult, PlantStageVocabulary>;
export type PlantDirectorScript = DirectorScript<PlantInput, PlantResult, PlantStageVocabulary>;
```

(Keep the import statements at the top of the file together with the existing ones.)

Add these fields to the existing beats. **Do not change any `buildNarration`**, because the recorded audio is matched on its words.

- `beat_01_overview`: `labels: [{ at: 't101', readout: 't101.pgKgH' }], chemicals: { streams: ['s1', 'r100', 's2', 's3', 'v102_liquid', 's7', 't101_bottom'] },`
- `beat_02_r100`: `targetPartId: 'r100:cooling_jacket', labels: [{ at: 'r100', readout: 'r100.tempC' }, { at: 'r100:cooling_jacket', readout: 'r100.jacketHeatKW' }], chemicals: { streams: ['r100'] },`
- `beat_03_e100`: `labels: [{ at: 'e100', readout: 'e100.hotOutC' }], chemicals: { streams: ['s2', 's3'] },`
- `beat_04_v102`: `labels: [{ at: 'v102', readout: 'v102.vapourPct' }], chemicals: { streams: ['s3', 'v102_vapour', 'v102_liquid', 's6'] },`
- `beat_05_t101`: `labels: [{ at: 't101', readout: 't101.topPurity' }], chemicals: { streams: ['s7', 't101_top', 't101_bottom'] },`
- `beat_06_fix`: no stage fields. The stage clears as the plant comes back.

After `PLANT_WALKTHROUGH`, add:

```ts
/** Every plant script, for check 2 (validate:stage). PR 2 adds the new story here. */
export const PLANT_DIRECTOR_SCRIPTS: PlantDirectorScript[] = [PLANT_WALKTHROUGH];
```

- [ ] **Step 4: Write check 2**

Create `src/lib/plant/stageChecks.ts`:

```ts
/**
 * Check 2 for the plant: every camera view, part, readout and chemical stream a script names
 * exists, every control it sets is inside its range, and the workbench is only opened by a step
 * that changes a control. Returns the problems found; empty means the script is sound.
 */
import { MAX_STAGE_LABELS } from '@/lib/arena/directorTypes';
import type { PlantDirectorScript } from '@/data/plant/director-scripts';
import { getPlantPresets } from './presets';
import { BASELINE_PLANT_INPUT, PlantInputSchema, type PlantInput } from './schema';
import { HIGHLIGHTABLE_UNITS, isPlantPartId } from './stageAnchors';
import { isPlantChemicalTrack } from './stageChemicals';
import { isPlantReadoutKey } from './stageReadouts';

export function checkPlantStageScript(script: PlantDirectorScript, base: PlantInput = BASELINE_PLANT_INPUT): string[] {
  const problems: string[] = [];
  const views = new Set(getPlantPresets().map((p) => p.id));
  let input: PlantInput = structuredClone(base);
  for (const beat of script.beats) {
    const at = `${script.id}/${beat.id}`;
    if (beat.cameraPreset && !views.has(beat.cameraPreset)) {
      problems.push(`${at}: camera view "${beat.cameraPreset}" does not exist`);
    }
    if (beat.targetPartId) {
      const [unit, local] = beat.targetPartId.split(':');
      if (!local || !isPlantPartId(beat.targetPartId) || !(HIGHLIGHTABLE_UNITS as readonly string[]).includes(unit)) {
        problems.push(`${at}: cannot point at "${beat.targetPartId}"`);
      }
    }
    const labels = beat.labels ?? [];
    if (labels.length > MAX_STAGE_LABELS) problems.push(`${at}: ${labels.length} labels (max ${MAX_STAGE_LABELS})`);
    for (const l of labels) {
      if (!isPlantPartId(l.at)) problems.push(`${at}: label on unknown part "${l.at}"`);
      if (!isPlantReadoutKey(l.readout)) problems.push(`${at}: unknown readout "${l.readout}"`);
    }
    for (const s of beat.chemicals?.streams ?? []) {
      if (!isPlantChemicalTrack(s)) problems.push(`${at}: unknown chemical stream "${s}"`);
    }
    if (beat.workbenchTab && !beat.inputPatch) {
      problems.push(`${at}: opens the workbench without changing a control`);
    }
    if (beat.inputPatch) {
      input = { ...input, ...beat.inputPatch };
      const parsed = PlantInputSchema.safeParse(input);
      if (!parsed.success) {
        problems.push(`${at}: control out of range (${parsed.error.issues.map((i) => i.path.join('.')).join(', ')})`);
      }
    }
  }
  return problems;
}
```

The slider ranges in `PlantWorkbench.tsx` match `PlantInputSchema` for every control a script sets today (for example coolant 0.05–12 kg/s and E-100 cooling water 1–15 kg/s). The schema is the single source the solver enforces, so the check uses it.

- [ ] **Step 5: Run the checks, the walkthrough check and the type check**

Run: `npm run validate:stage && npm run validate:walkthrough && npm run typecheck`
Expected: PASS (`25 stage checks passed.`). The walkthrough check passes with no "words changed" failure because no narration changed.

- [ ] **Step 6: Commit**

```bash
git add src/lib/plant/stageChecks.ts src/data/plant/director-scripts.ts scripts/validate-stage.ts
git commit -m "Plant scripts: typed stage vocabulary, labels and chemicals on the cooling story, and check 2

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: PlantArena applies each step's stage; Gibbs's camera no longer opens the workbench

**Files:**
- Modify: `src/components/plant/PlantArena.tsx` (imports; state near line 182; `useDirectorEngine` call lines 499–513; `endWalkthrough` lines 515–523; `handleExecuteGibbsAction` lines 634–647; `PersistentStageViewport` props lines 747–766)
- Modify: `src/lib/plant/gibbs.ts` (action type lines 111–119; declaration lines 304–319; executor lines 437–470; export `PLANT_FUNCTION_DECLARATIONS`, `PlantToolState`, `executePlantToolCall`)
- Test: `scripts/validate-stage.ts`

**Interfaces:**
- Consumes: `resolveBeatStage`, `emptyStage`, `BeatStage` (Task 2); `buildPlantStageLabels` (Task 3); `plantHighlightFor` (Task 3); `chemicalParticleBudget` (Task 4); `buildPlantChemicalTracks` (Task 4); `PlantStageVocabulary` (Task 6); `stageLabels`, `chemicalTracks` stage props (Task 5).
- Produces:
  - `PlantGibbsClientAction` of kind `focus_plant_unit` without `workbenchTab`
  - `export const PLANT_FUNCTION_DECLARATIONS`, `export interface PlantToolState`, `export function executePlantToolCall(...)` (exported for checks only)

- [ ] **Step 1: Write the failing check**

In `scripts/validate-stage.ts`, insert before the final `console.log`:

```ts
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
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm run validate:stage`
Expected: FAIL, because `gibbs.PLANT_FUNCTION_DECLARATIONS` is undefined (not exported yet).

- [ ] **Step 3: Take the workbench switch off Gibbs's camera tool**

In `src/lib/plant/gibbs.ts`:

1. In `PlantGibbsClientAction`, delete the line `workbenchTab?: 'operate' | 'tanks' | 'streams' | 'autopsy' | 'sources';` from the `focus_plant_unit` member.
2. Change `const PLANT_FUNCTION_DECLARATIONS = [` to `export const PLANT_FUNCTION_DECLARATIONS = [`. Replace the `focus_plant_unit` declaration with:

```ts
  {
    name: 'focus_plant_unit',
    description:
      'Fly the 3D camera to R-100, E-100, T-101 or the whole plant, optionally opening it up in cutaway or glass. Never changes the side panel.',
    parameters: {
      type: 'OBJECT',
      properties: {
        narration: { type: 'STRING' },
        focusedUnit: { type: 'STRING', description: 'overview, r100, e100, or t101' },
        shellMode: { type: 'STRING', description: 'assembled, cutaway, or glass' },
      },
      required: ['narration', 'focusedUnit'],
    },
  },
```

3. Change `interface PlantToolState` to `export interface PlantToolState` and `function executePlantToolCall(` to `export function executePlantToolCall(`.
4. In the `focus_plant_unit` branch of the executor, delete the whole `const tab = ...` expression and the `workbenchTab: tab,` line in the emitted action.

In `src/components/plant/PlantArena.tsx`, in `handleExecuteGibbsAction`, delete:

```ts
        if (action.workbenchTab) setWorkbenchTab(action.workbenchTab);
```

- [ ] **Step 4: Apply each step's stage on the plant**

In `src/components/plant/PlantArena.tsx`:

1. Imports:

```ts
import { emptyStage, resolveBeatStage, type BeatStage } from '@/lib/arena/stageActions';
import { chemicalParticleBudget } from '@/lib/three/chemicalParticles';
import { plantHighlightFor } from '@/lib/plant/stageAnchors';
import { buildPlantChemicalTracks } from '@/lib/plant/stageChemicals';
import { buildPlantStageLabels } from '@/lib/plant/stageReadouts';
```

Also extend the existing `@/data/plant/director-scripts` import with `type PlantStageVocabulary`.

2. At module scope (above `export function PlantArena()`):

```ts
function subscribeResize(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}
```

3. After the `overlays` state (line ~182):

```ts
  /** What the current walkthrough step shows: its labels, chemicals and highlighted part. */
  const [beatStage, setBeatStage] = useState<BeatStage<PlantStageVocabulary>>(() => emptyStage());
  const viewportWidth = useSyncExternalStore(subscribeResize, () => window.innerWidth, () => 1440);
```

4. Replace the `useDirectorEngine` call's head and `onApplyBeat` / `onComplete`:

```ts
  const director = useDirectorEngine<PlantInput, PlantResult, PlantStageVocabulary>({
    manifest: plantGuideManifest,
    solve: solvePlant,
    getCurrentInput: () => inputRef.current,
    onApplyBeat: ({ beat, resolvedInput }) => {
      setInput(resolvedInput);
      if (beat.colorMode) setColorMode(beat.colorMode);
      if (beat.cameraPreset) handleSelectPreset(beat.cameraPreset);
      // After the camera: a view change opens a closed shell, the step's own shell wins.
      if (beat.shellMode) setShellMode(beat.shellMode);
      setBeatStage(resolveBeatStage(beat));
    },
    muted: voiceMuted,
    onComplete: () => {
      track('walkthrough_complete', { plant: 'pg' });
      setBeatStage(emptyStage());
      setYourTurnOpen(true);
    },
  });
```

5. In `endWalkthrough`, after `director.stop();`, add `setBeatStage(emptyStage());`.

6. After `plant3dState` (line ~394), derive what the stage draws:

```ts
  const particleBudget = chemicalParticleBudget({ isMobile, isConstrained: lowPower, viewportWidth });
  const chemicalTracks = useMemo(
    () => (beatStage.chemicals ? buildPlantChemicalTracks(result, beatStage.chemicals, particleBudget) : null),
    [beatStage.chemicals, result, particleBudget],
  );
  const stageLabels = useMemo(() => buildPlantStageLabels(beatStage.labels, result), [beatStage.labels, result]);
  const highlightedPartId = plantHighlightFor(beatStage.highlightedPartId, focusedUnit);
```

7. On `<PersistentStageViewport ...>`, add:

```tsx
            highlightedPartId={highlightedPartId}
            stageLabels={stageLabels}
            chemicalTracks={chemicalTracks}
```

No drawer change is made anywhere in this flow. Camera moves (beats and Gibbs focus) never touch `drawerOverride` or `workbenchTab`.

- [ ] **Step 5: Run the checks, type check, lint and the Gibbs checks**

Run: `npm run validate:stage && npm run typecheck && npm run lint && npm run validate:walkthrough && npm run validate:plant`
Expected: all PASS (`28 stage checks passed.`).

- [ ] **Step 6: Commit**

```bash
git add src/components/plant/PlantArena.tsx src/lib/plant/gibbs.ts scripts/validate-stage.ts
git commit -m "Plant: each walkthrough step shows its own labels, chemicals and highlight; Gibbs's camera no longer switches the workbench

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Full verification, perf budget, the 375 px browser pass, and the PR

**Files:** none changed (fix-ups only if a check fails)

- [ ] **Step 1: Run every check**

```bash
npm run typecheck && npm run lint
for s in stage walkthrough plant cstr column exchanger flash pump camera batcher guides missions front-door; do npm run validate:$s || break; done
npm run test:poison
```

Expected: every command passes. If `test:poison` needs network access it cannot get, record that in the PR body and continue.

- [ ] **Step 2: Perf budget (ask the user first: heavy job)**

Ask: "Ready to run perf:budget (Playwright, about 3 minutes, makes the laptop lag)?" After a yes:

Start `npm run dev` (port 3001) with `run_in_background`, wait until `http://localhost:3001/plant` answers, then:

```bash
npm run perf:budget
```

Expected: PASS against `scripts/perf-budget.json`, with `home` and `plant` draw calls at their previous values (about 273 and 232). Do **not** run `--write`. Stop the server and kill any leftover `chromium` or `node` children (`tasklist | grep -i chrom`).

- [ ] **Step 3: Browser pass at 375 px (check 5 and the hands-on pass)**

Start the dev server through the preview tool (`npm run dev`, port 3001). Open `http://localhost:3001/plant?perf=1` in the Browser pane, set the viewport to 375 × 812 (mobile preset), and reload.

1. Read the perf HUD before starting: `document.querySelector('[data-testid="perf-hud"]').dataset.perf` and note `peakCalls`.
2. Press "▶ Start with Gibbs" and mute the voice so the steps advance on the silent clock.
3. On each step:
   - Count labels: `document.querySelectorAll('[data-testid="stage-label"]').length` is ≤ 3 and matches the script (1, 2, 1, 1, 1, 0).
   - Confirm in a screenshot that the camera lands on the right unit, the labels sit on the right parts (R-100 temperature above the reactor, jacket heat on the jacket, E-100 hot-out above the cooler, V-102 vapour above the drum, T-101 purity above the column), and particles are visible: orange and blue entering R-100, green appearing along it, orange-rich vapour rising in V-102.
   - Read `peakCalls` again. It is at most 3 above the reading from item 1.
4. On step 6 ("Put the cooling back"), confirm that no labels remain and the particles fade away within about a second.
5. Ask Gibbs "show me the reactor" while a step plays. The walkthrough pauses, the camera may move, and the workbench sheet stays closed. Resume, and the walkthrough continues from where it stopped.
6. Reset the viewport to desktop and repeat steps 2–3 once at 1440 px to confirm the label positions.

Fix any mismatch, rerun Step 1 and commit the fix as its own commit.

- [ ] **Step 4: Push and open the PR (do not merge)**

```bash
git push -u origin claude/guided-stage-pr1
gh pr create --base main --head claude/guided-stage-pr1 --title "Guided stage PR 1: pinned live labels, chemical particles, camera no longer opens the workbench" --body "$(cat <<'EOF'
Build-order item 1 of docs/superpowers/specs/2026-12-17-guided-stage-and-gibbs-design.md (section 2, checks 2 and 5).

- DirectorBeat gains optional `labels` (max 3, live solver readouts through typed keys and one formatter) and `chemicals` (particles coloured by chemical, mix from the solver). A third generic types each lab's readout keys, part ids and streams; existing scripts are unchanged.
- Plant: readout keys over PlantResult, part anchors in plant coordinates from the spatial registries, chemical tracks for S-1, S-2, S-3, S-6, S-7 and inside R-100, V-102 and T-101.
- All particles are one instanced mesh (one draw call while shown, none while hidden); labels are DOM chips. perf:budget unchanged.
- Each step shows only its own stage; the end of the story clears it.
- Gibbs's focus_plant_unit no longer has a workbenchTab parameter; plant scripts may open the workbench only on a step that changes a control.
- The existing cooling-water steps show labels and chemicals now (narration unchanged, audio still matches). The new story comes in PR 2.
- New check: `npm run validate:stage` (check 2: names and ranges; check 5: label and particle caps).

Verified: typecheck, lint, every validator, perf:budget, browser pass at 375 px and 1440 px.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

Report the PR URL. Do not merge.

---

## Self-review

**Spec coverage**
- § 2.1 `pinLabel`: Tasks 1, 3, 5, 6 and 7 (typed keys, one formatter, anchors, chips, applied per step).
- § 2.1 `showChemicals`: Tasks 4, 5, 6 and 7. The mix follows the solver; PO turns into PG along R-100; S-6 and the V-102 vapour track carry the PO-rich vapour.
- Palette entries for methanol and light/heavy keys: Task 4.
- § 2.1 rules:
  - one idea per step: Global Constraints;
  - 3 labels and 1 highlight: Tasks 2 and 6;
  - clearing at step end: Tasks 2 and 7;
  - live readouts with one formatter: Tasks 1 and 3;
  - phones and perf: Tasks 4, 5 and 8.
- `DirectorBeat` optional `labels` and `chemicals`, usable by any lab: Task 2 (generic `StageVocabulary`).
- § 2.2 decoupling: Task 7 for Gibbs on the plant and Task 6 for scripts. Labs and student clicks are deferred and listed under Out of scope.
- Check 2: Task 6. Check 5: Tasks 4 and 8. Hands-on pass at 375 px: Task 8. PR: Task 8.

**Placeholder scan:** none. Every code step has full code.

**Type consistency**
- The Task 5 guard expects these names, used throughout: `StageLabel3D`, `ChemicalTrack`, `stageLabels`, `chemicalTracks`, `PlantStageVocabulary`, `resolveBeatStage`, `emptyStage`, `plantHighlightFor`, `buildPlantStageLabels` and `buildPlantChemicalTracks`.
- `checkPlantStageScript` takes `PlantDirectorScript` from Task 6.
- `executePlantToolCall` and `PLANT_FUNCTION_DECLARATIONS` are exported in Task 7 before the check uses them.
