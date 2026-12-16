# Phase 3 · Piece 1: Start with Gibbs on the plant — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A first-time visitor to `/plant` gets one button, "Start with Gibbs · 3 min", which plays a recorded, interruptible walkthrough of one cooling-water story through the whole plant, then a "your turn" prediction that becomes their first win. Every visit is counted in our own database so the day-7 return rate can be measured.

**Architecture:** Reuse the existing Director engine (`src/lib/arena/useDirectorEngine.ts`) that already runs recorded guide scripts in the unit labs. Add a plant script whose every number comes from `solvePlant`, a pure checker that fails the build if the story stops being true, recorded audio through the existing generator, and the plant page wiring (invite sheet, caption overlay, Ask Gibbs pause and resume, your-turn sheet). Visit counting is a small first-party events table, an API route, and a client `track()` helper.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, three.js stage (unchanged), Postgres via `pg`, zod, bun for checks, Gemini TTS via `scripts/generate-guide-audio.ts`.

**Design document:** `docs/superpowers/specs/2026-12-16-phase-3-comeback-loop-design.md` (§ 4).

## Global Constraints

- Every narrated number and every "your turn" answer is computed by `solvePlant`; nothing is typed by hand.
- The walkthrough must never be saved into the student's living plant (`livingInputRef` in `PlantArena.tsx`); the student's own settings come back when it ends.
- No outside trackers. Events store a random visitor id, an optional user id, the event name, time and a small props object. No IP address, no user agent.
- Tone: calm and serious, not game-like. No coins, confetti or cartoon rewards.
- Phones matter as much as laptops: captions on by default, bottom sheets sized for 375 px wide screens.
- Keep `npm run perf:budget` green (home ≤ 290 draw calls, plant unchanged), and every existing check.
- GitHub CI is off (billing). Run every check locally before the PR.
- On Windows, link `node_modules` into a worktree with `cmd /c mklink /J node_modules C:\Users\Michael\flowsheet\node_modules`. Before removing a worktree, delete its `.next` folder and remove the junction with `cmd /c rmdir node_modules` first, or the shared `node_modules` gets emptied.
- Local test database: `cd C:/tmp/pgtest && node node_modules/@electric-sql/pglite-socket/dist/scripts/server.js -p 5433 -m 20`, then `TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable'`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## File map

| File | Status | Responsibility |
|---|---|---|
| `src/lib/arena/directorResume.ts` | new | Pure rule: after Ask Gibbs, resume recorded audio from where it stopped, or carry on silently |
| `src/lib/audio/gibbsVoice.ts` | modify | `playStaticUrl` can start part-way into a clip |
| `src/lib/arena/useDirectorEngine.ts` | modify | Resume after barge-in restarts the clip at the saved offset |
| `src/data/plant/director-scripts.ts` | new | The plant walkthrough script and the your-turn question |
| `src/lib/plant/walkthroughChecks.ts` | new | Pure checker: the story is still true in the solver |
| `scripts/validate-walkthrough.ts` | new | `npm run validate:walkthrough` |
| `src/lib/plant/gibbs.ts` | modify | Gibbs knows which walkthrough step the student paused on |
| `scripts/generate-guide-audio.ts` | modify | `--equipment=plant` records the plant script |
| `src/data/plant/guide-audio-manifest.json` | new (generated) | Recorded audio index and captions |
| `public/audio/guide-plant/**.wav` | new (generated) | Recorded voice |
| `src/lib/plant/walkthroughSeen.ts` | new | "Already offered on this device" flag per plant |
| `src/components/plant/PlantWalkthroughInvite.tsx` | new | The arrive sheet with the one button |
| `src/components/plant/YourTurnSheet.tsx` | new | The your-turn prediction and the result |
| `src/lib/capture/firstWin.ts` | new | Records the first win and announces it (piece 2 listens) |
| `src/components/plant/PlantArena.tsx` | modify | Wires all of the above into the plant page |
| `db/migrations/0004_events.sql` | new | `px_event` table |
| `src/lib/analytics/events.ts` | new | Event names and request schema shared by client and server |
| `src/app/api/events/route.ts` | new | `POST /api/events` |
| `src/lib/analytics/track.ts` | new | Client `track()`, visitor id, first-open and return-visit |
| `src/components/app/VisitTracker.tsx` | new | Fires first-open / return-visit once per page load |
| `src/app/providers.tsx` | modify | Mounts `VisitTracker` |
| `scripts/validate-events.ts` | new | `npm run validate:events` (database part needs `TEST_DATABASE_URL`) |
| `scripts/stats-day7.mjs` | new | `npm run stats:day7` prints the day-7 return rate |
| `scripts/poison-test.ts` | modify | A broken story must turn the walkthrough check red |
| `package.json`, `.github/workflows/*.yml` | modify | New scripts and CI steps |

---

### Task 1: Ask Gibbs pauses, then the voice picks up where it stopped

Today a barge-in calls `gibbsVoice.stop()` and resume continues the rest of that step silently. After this task the recorded clip restarts half a second before where it stopped.

**Files:**
- Create: `src/lib/arena/directorResume.ts`
- Modify: `src/lib/audio/gibbsVoice.ts` (QueueItem `static` variant near line 36, `playStaticUrl` near line 207, `pumpQueue` near line 356)
- Modify: `src/lib/arena/useDirectorEngine.ts` (refs near line 107, `launchBeat` near line 210, `pause` near line 358, `resume` near line 391)
- Create: `scripts/validate-walkthrough.ts`
- Modify: `package.json` (add `"validate:walkthrough": "bun scripts/validate-walkthrough.ts"`)

**Interfaces:**
- Produces: `planDirectorResume(args: { muted: boolean; source: 'guide' | 'live_demo'; audioUrl: string | null | undefined; elapsedSec: number; durationSec: number }): ResumePlan` where `ResumePlan = { kind: 'audio'; url: string; startAtSec: number } | { kind: 'silent' }`.
- Produces: `gibbsVoice.playStaticUrl(url: string, cb?: SpeakCallbacks, startAtSec = 0): void`.

- [ ] **Step 1: Write the failing check**

Create `scripts/validate-walkthrough.ts`:

```ts
/**
 * The plant walkthrough ("Start with Gibbs"): its story must stay true in the solver, its recorded
 * audio must match its words, and Ask Gibbs must resume the voice where it stopped.
 *
 *   bun scripts/validate-walkthrough.ts
 */
import assert from 'node:assert/strict';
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

console.log(`\n${passed} walkthrough checks passed.`);
```

Add to `package.json` scripts, after `validate:living`:

```json
"validate:walkthrough": "bun scripts/validate-walkthrough.ts",
```

- [ ] **Step 2: Run it to see it fail**

Run: `npm run validate:walkthrough`
Expected: FAIL, `Cannot find module '../src/lib/arena/directorResume'`.

- [ ] **Step 3: Write the rule**

Create `src/lib/arena/directorResume.ts`:

```ts
/**
 * After a student pauses a recorded walkthrough to ask Gibbs something, where does the voice pick
 * up? Half a second before it stopped, so the first word back is heard whole. Muted playback, live
 * demos (spoken on the fly), steps without a recording, and the last moments of a clip carry on
 * with captions only.
 */
export type ResumePlan = { kind: 'audio'; url: string; startAtSec: number } | { kind: 'silent' };

const BACKUP_SEC = 0.5;
const TOO_CLOSE_TO_END_SEC = 0.3;

export function planDirectorResume(args: {
  muted: boolean;
  source: 'guide' | 'live_demo';
  audioUrl: string | null | undefined;
  elapsedSec: number;
  durationSec: number;
}): ResumePlan {
  if (args.muted || args.source !== 'guide' || !args.audioUrl) return { kind: 'silent' };
  if (args.elapsedSec >= args.durationSec - TOO_CLOSE_TO_END_SEC) return { kind: 'silent' };
  const startAtSec = Math.max(0, Math.round((args.elapsedSec - BACKUP_SEC) * 1000) / 1000);
  return { kind: 'audio', url: args.audioUrl, startAtSec };
}
```

- [ ] **Step 4: Run it to see it pass**

Run: `npm run validate:walkthrough`
Expected: `3 walkthrough checks passed.`

- [ ] **Step 5: Let static clips start part-way**

In `src/lib/audio/gibbsVoice.ts`, add `startAtSec` to the static queue item:

```ts
  | {
      kind: 'static';
      url: string;
      segmentId: string;
      startAtSec: number;
      cb?: SpeakCallbacks;
    }
```

Change `playStaticUrl`:

```ts
  /** Play a prerecorded static WAV URL directly (0 API calls, 0 quota), optionally part-way in. */
  playStaticUrl(url: string, cb?: SpeakCallbacks, startAtSec = 0): void {
    if (this.muted || !url.trim()) {
      cb?.onAudioUnavailable?.(this.muted ? 'muted' : 'empty_url');
      return;
    }
    this.stop();
    this.queue.push({
      kind: 'static',
      url,
      segmentId: cb?.segmentId ?? url,
      startAtSec: Math.max(0, startAtSec),
      cb,
    });
    void this.pumpQueue();
  }
```

In `pumpQueue`, right after `audio.preload = 'auto';`:

```ts
    // Resuming after Ask Gibbs: start where the student stopped. Setting this before load sets the
    // default start position, which every current browser honours.
    if (next.kind === 'static' && next.startAtSec > 0) audio.currentTime = next.startAtSec;
```

- [ ] **Step 6: Make the engine resume the clip**

In `src/lib/arena/useDirectorEngine.ts`:

1. Add the import: `import { planDirectorResume } from './directorResume';`
2. Next to the other refs (after `prevResultRef`), add:

```ts
  const pausedByBargeInRef = useRef(false);
  const activeAudioUrlRef = useRef<string | null>(null);
  const activeSourceRef = useRef<'guide' | 'live_demo'>('guide');
  const onAudioEndRef = useRef<() => void>(() => {});
  const onAudioUnavailableRef = useRef<() => void>(() => {});
```

3. In `launchBeat`, after `const switchToSilentFallback = () => { ... };`, add:

```ts
      activeAudioUrlRef.current = nextScript.source === 'guide' ? manifestEntry?.audioUrl ?? null : null;
      activeSourceRef.current = nextScript.source;
      onAudioEndRef.current = scheduleAdvance;
      onAudioUnavailableRef.current = switchToSilentFallback;
      pausedByBargeInRef.current = false;
```

4. In `pause`, next to `setPausedByBargeIn(byBargeIn);`, add `pausedByBargeInRef.current = byBargeIn;`.
5. In `resume`, replace

```ts
    if (!mutedRef.current && usingAudioRef.current && gibbsVoice.isPaused()) {
      void gibbsVoice.resume();
    }
```

with

```ts
    if (!mutedRef.current && usingAudioRef.current && gibbsVoice.isPaused()) {
      void gibbsVoice.resume();
    } else if (pausedByBargeInRef.current) {
      // Ask Gibbs stopped the clip outright; start it again just before where it stopped.
      const plan = planDirectorResume({
        muted: mutedRef.current,
        source: activeSourceRef.current,
        audioUrl: activeAudioUrlRef.current,
        elapsedSec: accumulatedElapsedSecRef.current,
        durationSec: durationSecRef.current,
      });
      if (plan.kind === 'audio' && activeSegmentIdRef.current) {
        accumulatedElapsedSecRef.current = plan.startAtSec;
        usingAudioRef.current = true;
        setHasAudio(true);
        gibbsVoice.playStaticUrl(
          plan.url,
          {
            segmentId: activeSegmentIdRef.current,
            onEnd: () => onAudioEndRef.current(),
            onAudioUnavailable: () => onAudioUnavailableRef.current(),
          },
          plan.startAtSec,
        );
      }
    }
    pausedByBargeInRef.current = false;
```

- [ ] **Step 7: Typecheck, lint, and re-run the unit-lab checks**

Run: `npx tsc --noEmit -p . && npx eslint src/lib/arena src/lib/audio scripts/validate-walkthrough.ts && npm run validate:walkthrough && npm run validate:cstr && npm run validate:exchanger && npm run validate:column`
Expected: all pass (the unit labs use the same engine).

- [ ] **Step 8: Commit**

```bash
git add src/lib/arena/directorResume.ts src/lib/audio/gibbsVoice.ts src/lib/arena/useDirectorEngine.ts scripts/validate-walkthrough.ts package.json
git commit -m "Resume Gibbs's recorded voice where Ask Gibbs stopped it"
```

---

### Task 2: The plant story and its truth check

**Files:**
- Create: `src/data/plant/director-scripts.ts`
- Create: `src/lib/plant/walkthroughChecks.ts`
- Modify: `scripts/validate-walkthrough.ts`
- Modify: `scripts/poison-test.ts`

**Interfaces:**
- Consumes: `DirectorBeat`, `DirectorScript` from `src/lib/arena/directorTypes.ts`; `solvePlant` from `src/lib/plant/solver.ts`; `BASELINE_PLANT_INPUT`, `PLANT_SPEC`, `PlantInput`, `PlantResult` from `src/lib/plant/schema.ts`.
- Produces:
  - `PLANT_WALKTHROUGH: DirectorScript<PlantInput, PlantResult>` (id `plant_cooling_story`, 6 beats with ids `beat_01_overview` … `beat_06_fix`, `audioKey` = `plant_cooling_story/<beat id>`).
  - `PLANT_YOUR_TURN: YourTurnQuestion` with `type YourTurnQuestion = { id: string; prompt: string; detail: (r: PlantResult) => string; apply: (input: PlantInput) => PlantInput; measure: (r: PlantResult) => number; format: (v: number) => string; sameBand: number; why: (before: number, after: number) => string }`.
  - `type YourTurnChoice = 'up' | 'same' | 'down'`; `answerYourTurn(q: YourTurnQuestion, before: PlantResult, after: PlantResult): YourTurnChoice`.
  - `walkthroughStates(script, base?): Array<{ beatId: string; input: PlantInput; result: PlantResult; prev: PlantResult | null; narration: string }>` (same running-input rule as the engine and the audio generator: shallow merge of `inputPatch`).
  - `checkPlantWalkthrough(script = PLANT_WALKTHROUGH, question = PLANT_YOUR_TURN): string[]` (empty = good).

- [ ] **Step 1: Write the failing checks**

Append to `scripts/validate-walkthrough.ts`, before the final `console.log`:

```ts
const { PLANT_WALKTHROUGH, PLANT_YOUR_TURN, answerYourTurn } = await import('../src/data/plant/director-scripts');
const { checkPlantWalkthrough, walkthroughStates } = await import('../src/lib/plant/walkthroughChecks');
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
  const last = walkthroughStates(PLANT_WALKTHROUGH).at(-1)!;
  assert.deepEqual(last.input, BASELINE_PLANT_INPUT);
});
await check('your turn has one clear answer, computed by the solver', () => {
  const before = solvePlant(BASELINE_PLANT_INPUT);
  const after = solvePlant(PLANT_YOUR_TURN.apply(structuredClone(BASELINE_PLANT_INPUT)));
  assert.equal(answerYourTurn(PLANT_YOUR_TURN, before, after), 'up');
  const delta = PLANT_YOUR_TURN.measure(after) - PLANT_YOUR_TURN.measure(before);
  assert.ok(Math.abs(delta) >= 2 * PLANT_YOUR_TURN.sameBand, `change ${delta} is too close to "about the same"`);
});
```

- [ ] **Step 2: Run to see it fail**

Run: `npm run validate:walkthrough`
Expected: FAIL, `Cannot find module '../src/data/plant/director-scripts'`.

- [ ] **Step 3: Write the script**

Create `src/data/plant/director-scripts.ts`:

```ts
/**
 * "Start with Gibbs" on the connected plant: one story through every unit. The cooling-water header
 * that feeds both the R-100 jacket and E-100 drops to half; Gibbs follows the effect downstream,
 * then puts it back. Every number is read from the solver at that step, never typed.
 *
 * Running input follows the engine and the audio generator: start from the student's input, shallow
 * merge each beat's inputPatch. Beat 1 therefore resets every unit to the baseline, so the story is
 * the same for everyone whatever they changed before.
 */
import type { DirectorBeat, DirectorScript } from '@/lib/arena/directorTypes';
import { BASELINE_PLANT_INPUT as B, PLANT_SPEC, type PlantInput, type PlantResult } from '@/lib/plant/schema';
import { solvePlant } from '@/lib/plant/solver';

export type PlantDirectorBeat = DirectorBeat<PlantInput, PlantResult>;
export type PlantDirectorScript = DirectorScript<PlantInput, PlantResult>;

/** The shared cooling-water header at a fraction of its normal flow. */
function header(fraction: number): Partial<PlantInput> {
  return {
    r100: { ...B.r100, coolantFlowKgS: B.r100.coolantFlowKgS * fraction },
    e100: { ...B.e100, mColdKgS: B.e100.mColdKgS * fraction },
  };
}

let baseResult: PlantResult | null = null;
/** The plant as designed, solved once. */
export function baselineResult(): PlantResult {
  baseResult ??= solvePlant(B);
  return baseResult;
}

const f1 = (v: number) => v.toFixed(1);
const pct = (v: number) => (v * 100).toFixed(1);

export const PLANT_WALKTHROUGH: PlantDirectorScript = {
  id: 'plant_cooling_story',
  title: 'When the cooling water fails',
  source: 'guide',
  beats: [
    {
      id: 'beat_01_overview',
      title: 'One plant, one cooling header',
      audioKey: 'plant_cooling_story/beat_01_overview',
      cameraPreset: 'overview',
      colorMode: 'temperature',
      inputPatch: { r100: { ...B.r100 }, e100: { ...B.e100 }, t101: { ...B.t101 }, v102: B.v102 ? { ...B.v102 } : undefined },
      buildNarration: ({ result }) =>
        `This plant turns propylene oxide and water into ${result.pgProdKgH.toFixed(0)} kilograms an hour of propylene glycol. One cooling water header feeds two units: the reactor jacket and the product cooler. Watch what happens when it weakens.`,
    },
    {
      id: 'beat_02_r100',
      title: 'R-100 runs hotter',
      audioKey: 'plant_cooling_story/beat_02_r100',
      cameraPreset: 'r100',
      colorMode: 'temperature',
      inputPatch: header(0.5),
      buildNarration: ({ result }) =>
        `I've cut the header to half. Less heat leaves R-100's jacket, so the reactor climbs from ${f1(baselineResult().r100.tempC)} to ${f1(result.r100.tempC)} degrees, past its ${PLANT_SPEC.r100MaxTempC} degree limit. A hotter reaction runs faster and makes even more heat.`,
    },
    {
      id: 'beat_03_e100',
      title: 'E-100 cannot keep up',
      audioKey: 'plant_cooling_story/beat_03_e100',
      cameraPreset: 'e100',
      colorMode: 'temperature',
      buildNarration: ({ result }) =>
        `E-100 now gets a hotter feed and half the cooling water. Its outlet rises from ${f1(baselineResult().e100.tHotOutC)} to ${f1(result.e100.tHotOutC)} degrees, above the ${PLANT_SPEC.e100MaxOutletTempC} degree target.`,
    },
    {
      id: 'beat_04_v102',
      title: 'V-102 flashes more',
      audioKey: 'plant_cooling_story/beat_04_v102',
      cameraPreset: 'v102',
      colorMode: 'temperature',
      buildNarration: ({ result }) =>
        `A hotter liquid reaching the vacuum drum flashes more. Vapour goes from ${f1(baselineResult().v102.vapourMolPct)} to ${f1(result.v102.vapourMolPct)} mole percent, carrying light material away from the column.`,
    },
    {
      id: 'beat_05_t101',
      title: 'T-101 goes off spec',
      audioKey: 'plant_cooling_story/beat_05_t101',
      cameraPreset: 't101',
      colorMode: 'temperature',
      buildNarration: ({ result }) =>
        `The column feels it last. Its top product purity falls from ${pct(baselineResult().t101.xD)} to ${pct(result.t101.xD)} percent, below the ${pct(PLANT_SPEC.t101MinXd)} percent specification. One weak header, four units off target.`,
    },
    {
      id: 'beat_06_fix',
      title: 'Put the cooling back',
      audioKey: 'plant_cooling_story/beat_06_fix',
      cameraPreset: 'overview',
      colorMode: 'temperature',
      inputPatch: header(1),
      buildNarration: ({ result }) =>
        `I've restored the header. R-100 settles back to ${f1(result.r100.tempC)} degrees and the column's top product returns to ${pct(result.t101.xD)} percent. In a connected plant, a change in one place travels downstream. Now it's your turn.`,
    },
  ],
};

export type YourTurnChoice = 'up' | 'same' | 'down';

export interface YourTurnQuestion {
  id: string;
  prompt: string;
  detail: (r: PlantResult) => string;
  apply: (input: PlantInput) => PlantInput;
  measure: (r: PlantResult) => number;
  format: (v: number) => string;
  /** Changes smaller than this count as "about the same". */
  sameBand: number;
  why: (before: number, after: number) => string;
}

export const PLANT_YOUR_TURN: YourTurnQuestion = {
  id: 'feed_up_flooding',
  prompt: 'The feed to R-100 goes up by a quarter. What happens to the column’s flooding?',
  detail: (r) => `T-101 is at ${(r.t101.maxFloodFrac * 100).toFixed(0)} % of flooding now.`,
  apply: (input) => ({ ...input, r100: { ...input.r100, feedFlowM3s: input.r100.feedFlowM3s * 1.25 } }),
  measure: (r) => r.t101.maxFloodFrac,
  format: (v) => `${(v * 100).toFixed(0)} %`,
  sameBand: 0.02,
  why: (before, after) =>
    `More feed means more liquid and vapour moving through the trays, so the column runs closer to flooding: ${(before * 100).toFixed(0)} % to ${(after * 100).toFixed(0)} %. Flooding limits how much a column can take.`,
};

export function answerYourTurn(q: YourTurnQuestion, before: PlantResult, after: PlantResult): YourTurnChoice {
  const delta = q.measure(after) - q.measure(before);
  if (delta > q.sameBand) return 'up';
  if (delta < -q.sameBand) return 'down';
  return 'same';
}
```

- [ ] **Step 4: Write the checker**

Create `src/lib/plant/walkthroughChecks.ts`:

```ts
/**
 * Is the plant walkthrough still true? Replays the script exactly as the Director engine does and
 * checks each claim the narration makes against the solver. Returns the problems found; empty means
 * the story holds. Used by validate:walkthrough and the poison test.
 */
import {
  PLANT_WALKTHROUGH,
  PLANT_YOUR_TURN,
  answerYourTurn,
  baselineResult,
  type PlantDirectorScript,
  type YourTurnQuestion,
} from '@/data/plant/director-scripts';
import { BASELINE_PLANT_INPUT, PLANT_SPEC, type PlantInput, type PlantResult } from './schema';
import { solvePlant } from './solver';

export interface WalkthroughState {
  beatId: string;
  input: PlantInput;
  result: PlantResult;
  prev: PlantResult | null;
  narration: string;
}

export function walkthroughStates(
  script: PlantDirectorScript,
  base: PlantInput = BASELINE_PLANT_INPUT,
): WalkthroughState[] {
  let input: PlantInput = structuredClone(base);
  let prev: PlantResult | null = null;
  const out: WalkthroughState[] = [];
  for (const beat of script.beats) {
    if (beat.inputPatch) input = { ...input, ...beat.inputPatch };
    const result = solvePlant(input);
    out.push({ beatId: beat.id, input: structuredClone(input), result, prev, narration: beat.buildNarration({ result, prevResult: prev }) });
    prev = result;
  }
  return out;
}

export function checkPlantWalkthrough(
  script: PlantDirectorScript = PLANT_WALKTHROUGH,
  question: YourTurnQuestion = PLANT_YOUR_TURN,
): string[] {
  const problems: string[] = [];
  const base = baselineResult();
  const at = new Map(walkthroughStates(script).map((s) => [s.beatId, s.result]));
  const need = (id: string): PlantResult | null => {
    const r = at.get(id);
    if (!r) problems.push(`missing step ${id}`);
    return r ?? null;
  };

  const r100 = need('beat_02_r100');
  if (r100 && !(r100.r100.tempC > PLANT_SPEC.r100MaxTempC)) {
    problems.push(`R-100 should pass ${PLANT_SPEC.r100MaxTempC} °C but is ${r100.r100.tempC.toFixed(1)} °C`);
  }
  const e100 = need('beat_03_e100');
  if (e100 && !(e100.e100.tHotOutC > PLANT_SPEC.e100MaxOutletTempC)) {
    problems.push(`E-100 outlet should pass ${PLANT_SPEC.e100MaxOutletTempC} °C but is ${e100.e100.tHotOutC.toFixed(1)} °C`);
  }
  const v102 = need('beat_04_v102');
  if (v102 && !(v102.v102.vapourMolPct > base.v102.vapourMolPct + 1)) {
    problems.push(`V-102 vapour should rise by over 1 mol % but went ${base.v102.vapourMolPct.toFixed(2)} → ${v102.v102.vapourMolPct.toFixed(2)}`);
  }
  const t101 = need('beat_05_t101');
  if (t101 && !(t101.t101.xD < PLANT_SPEC.t101MinXd)) {
    problems.push(`T-101 top purity should fall below ${PLANT_SPEC.t101MinXd} but is ${t101.t101.xD.toFixed(3)}`);
  }
  const fix = need('beat_06_fix');
  if (fix && Math.abs(fix.r100.tempC - base.r100.tempC) > 1e-6) {
    problems.push(`the fix should return R-100 to ${base.r100.tempC.toFixed(2)} °C, not ${fix.r100.tempC.toFixed(2)} °C`);
  }

  const before = solvePlant(BASELINE_PLANT_INPUT);
  const after = solvePlant(question.apply(structuredClone(BASELINE_PLANT_INPUT)));
  const delta = question.measure(after) - question.measure(before);
  if (Math.abs(delta) < 2 * question.sameBand) {
    problems.push(`your-turn change (${delta.toFixed(3)}) is too close to "about the same"`);
  }
  if (answerYourTurn(question, before, after) === 'same' && Math.abs(delta) >= question.sameBand) {
    problems.push('your-turn answer and its band disagree');
  }
  return problems;
}
```

- [ ] **Step 5: Run to see it pass**

Run: `npm run validate:walkthrough`
Expected: `7 walkthrough checks passed.`

- [ ] **Step 6: Add a poison group**

In `scripts/poison-test.ts`, each group is a `{ … }` block that builds a broken input, asserts it is caught, and prints `✓ Poison caught red: …`. Add this block just before the final `console.log`:

```ts
  // A walkthrough whose story is no longer true must be caught.
  {
    const { PLANT_WALKTHROUGH } = await import('../src/data/plant/director-scripts');
    const { checkPlantWalkthrough } = await import('../src/lib/plant/walkthroughChecks');
    const weak = { ...PLANT_WALKTHROUGH, beats: [...PLANT_WALKTHROUGH.beats] };
    // Poison: cut the header by only 5 %, so no unit should leave its limit.
    weak.beats[1] = {
      ...PLANT_WALKTHROUGH.beats[1],
      inputPatch: {
        r100: { ...BASELINE_PLANT_INPUT.r100, coolantFlowKgS: BASELINE_PLANT_INPUT.r100.coolantFlowKgS * 0.95 },
        e100: { ...BASELINE_PLANT_INPUT.e100, mColdKgS: BASELINE_PLANT_INPUT.e100.mColdKgS * 0.95 },
      },
    };
    assert(checkPlantWalkthrough(weak).length > 0, 'POISON LEAK: a weak walkthrough story passed its check!');
    console.log('✓ Poison caught red: a plant walkthrough whose story is no longer true');
  }
```

The beats are copied by spreading, not `structuredClone`, because they hold functions. `assert` is the file's existing `node:assert/strict` import. Add `BASELINE_PLANT_INPUT` to the file's existing import from `../src/lib/plant/schema` if it is not there. Change the last line of the file from `All 11 poison test groups` to `All 12 poison test groups`.

- [ ] **Step 7: Run the poison test**

Run: `npm run test:poison`
Expected: the final line reports one more group than before (12 instead of 11), all caught red.

- [ ] **Step 8: Typecheck, lint, commit**

```bash
npx tsc --noEmit -p . && npx eslint src/data/plant src/lib/plant/walkthroughChecks.ts scripts/validate-walkthrough.ts scripts/poison-test.ts
git add src/data/plant/director-scripts.ts src/lib/plant/walkthroughChecks.ts scripts/validate-walkthrough.ts scripts/poison-test.ts
git commit -m "Plant walkthrough: the cooling-water story, checked against the solver"
```

---

### Task 3: Gibbs knows which step the student paused on

**Files:**
- Modify: `src/lib/plant/gibbs.ts` (`PlantGibbsUiContextSchema` near line 49; `buildPlantGibbsSystemPrompt` near line 229)
- Modify: `scripts/validate-walkthrough.ts`

**Interfaces:**
- Produces: optional context field `walkthroughStep?: { title: string; index: number; total: number; narration: string }` on `PlantGibbsUiContext`.

- [ ] **Step 1: Write the failing check**

Append to `scripts/validate-walkthrough.ts` before the final `console.log`:

```ts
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
```

- [ ] **Step 2: Run to see it fail**

Run: `npm run validate:walkthrough`
Expected: FAIL on "the prompt names the paused step" (the field is stripped and no section exists).

- [ ] **Step 3: Add the field and the prompt section**

In `PlantGibbsUiContextSchema`, after `tanks: …optional(),` add:

```ts
  /** Set while the "Start with Gibbs" walkthrough is paused for a question. */
  walkthroughStep: z
    .object({
      title: z.string().max(80),
      index: z.number().int().min(1).max(20),
      total: z.number().int().min(1).max(20),
      narration: z.string().max(400),
    })
    .optional(),
```

In `buildPlantGibbsSystemPrompt`, right after the `## LIVE CONNECTED PLANT SNAPSHOT` section is pushed, add:

```ts
  if (ctx.walkthroughStep) {
    const s = ctx.walkthroughStep;
    sections.push(
      `## WALKTHROUGH PAUSED
The student paused the guided walkthrough "When the cooling water fails" at step ${s.index} of ${s.total}, "${s.title}", to ask you something. What you had just said: "${s.narration}"
Answer their question in at most three short sentences, tied to what they are looking at, then stop. Do not change any plant controls. The walkthrough resumes when they tap Resume.`,
    );
  }
```

- [ ] **Step 4: Run to see it pass**

Run: `npm run validate:walkthrough && npm run validate:plant`
Expected: `9 walkthrough checks passed.` and the plant suites still pass.

- [ ] **Step 5: Commit**

```bash
npx tsc --noEmit -p . && npx eslint src/lib/plant/gibbs.ts scripts/validate-walkthrough.ts
git add src/lib/plant/gibbs.ts scripts/validate-walkthrough.ts
git commit -m "Gibbs answers in the context of the paused walkthrough step"
```

---

### Task 4: Record Gibbs's voice for the plant story

**Files:**
- Modify: `scripts/generate-guide-audio.ts` (imports at the top; `main()` near line 420)
- Modify: `package.json` (add `"generate:plant-audio": "bun scripts/generate-guide-audio.ts --equipment=plant"`)
- Create (generated): `src/data/plant/guide-audio-manifest.json`, `public/audio/guide-plant/plant_cooling_story/*.wav`
- Modify: `scripts/validate-walkthrough.ts`

- [ ] **Step 1: Write the failing check**

Append to `scripts/validate-walkthrough.ts` before the final `console.log`:

```ts
import fs from 'node:fs';
import path from 'node:path';
// (move these two imports to the top of the file with the others)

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
```

- [ ] **Step 2: Run to see it fail**

Run: `npm run validate:walkthrough`
Expected: FAIL, `run npm run generate:plant-audio`.

- [ ] **Step 3: Teach the generator about the plant**

In `scripts/generate-guide-audio.ts` add imports:

```ts
import { PLANT_WALKTHROUGH } from '../src/data/plant/director-scripts';
import { BASELINE_PLANT_INPUT, type PlantInput, type PlantResult } from '../src/lib/plant/schema';
import { solvePlant } from '../src/lib/plant/solver';
```

At the end of `main()`, after the `cstr` block:

```ts
  if (eqArg === 'plant' || eqArg === 'all') {
    await synthesizeTargetSet<PlantInput, PlantResult>({
      label: 'PLANT',
      scripts: [PLANT_WALKTHROUGH],
      baseline: BASELINE_PLANT_INPUT,
      solve: solvePlant,
      manifestPath: path.join(process.cwd(), 'src', 'data', 'plant', 'guide-audio-manifest.json'),
      audioUrlBase: '/audio/guide-plant',
      diskBaseParts: ['public', 'audio', 'guide-plant'],
      manifestOnly,
      force,
      apiKey,
      models,
      voice,
    });
  }
```

Add to `package.json` scripts: `"generate:plant-audio": "bun scripts/generate-guide-audio.ts --equipment=plant",`

- [ ] **Step 4: Record**

Run: `npm run generate:plant-audio`
Expected: six `✓ [PLANT] Wrote /audio/guide-plant/plant_cooling_story/beat_0N_….wav` lines and `Guide audio manifest saved (6 beats: 6 generated …)`. This needs `GOOGLE_API_KEY` in `.env.local` (it is there). If Gemini reports its daily quota, the remaining beats are saved caption-only; re-run the next day to fill them in. Listen to at least two clips before committing.

- [ ] **Step 5: Run to see it pass**

Run: `npm run validate:walkthrough`
Expected: `10 walkthrough checks passed.`

- [ ] **Step 6: Commit**

```bash
git add scripts/generate-guide-audio.ts package.json scripts/validate-walkthrough.ts src/data/plant/guide-audio-manifest.json public/audio/guide-plant
git commit -m "Record Gibbs's voice for the plant cooling-water story"
```

---

### Task 5: The arrive sheet and the walkthrough on the plant page

**Files:**
- Create: `src/lib/plant/walkthroughSeen.ts`
- Create: `src/components/plant/PlantWalkthroughInvite.tsx`
- Modify: `src/components/plant/PlantArena.tsx`

**Interfaces:**
- Consumes: `PLANT_WALKTHROUGH` (Task 2), `useDirectorEngine` (Task 1), the manifest (Task 4), `CinematicCaptionOverlay` (existing, `src/components/arena/CinematicCaptionOverlay.tsx`, `variant="director"`).
- Produces: `walkthroughOffered(plantId: string): boolean`, `markWalkthroughOffered(plantId: string): void`; `<PlantWalkthroughInvite onStart={() => void} onSkip={() => void} />`; in `PlantArena`, `startWalkthrough()` and the `walkthroughActive` flag that Task 6 uses; `onComplete` of the director opens the your-turn sheet (Task 6).

- [ ] **Step 1: The "already offered" flag**

Create `src/lib/plant/walkthroughSeen.ts`:

```ts
/** Whether "Start with Gibbs" has been offered on this device, per plant. Offered once, ever. */
const KEY = 'processx.walkthrough.v1';

function read(): Record<string, number> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function walkthroughOffered(plantId: string): boolean {
  return typeof read()[plantId] === 'number';
}

export function markWalkthroughOffered(plantId: string): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...read(), [plantId]: Date.now() }));
  } catch {
    // storage blocked: the invite may show again next time, which is harmless
  }
}
```

- [ ] **Step 2: The arrive sheet**

Create `src/components/plant/PlantWalkthroughInvite.tsx`:

```tsx
'use client';

import { Play } from 'lucide-react';
import { C } from '@/lib/design/tokens';

/**
 * The first thing a new visitor sees on the plant: one question, one button. The tap also unlocks
 * audio, which browsers block until the visitor touches the page.
 */
export function PlantWalkthroughInvite({ onStart, onSkip }: { onStart: () => void; onSkip: () => void }) {
  return (
    <div
      role="dialog"
      aria-label="Start with Gibbs"
      className="pointer-events-auto absolute inset-x-3 bottom-24 z-40 mx-auto max-w-sm rounded-3xl border p-5 sm:bottom-28"
      style={{ backgroundColor: C.bgElevated, borderColor: C.glassBorder, color: C.textPrimary }}
    >
      <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
        PG plant · live
      </div>
      <h2 className="mt-1 text-lg font-bold leading-snug">See what happens when the cooling water fails.</h2>
      <p className="mt-1 text-[13px]" style={{ color: C.textSecondary }}>
        Gibbs walks you through it live. Ask him anything on the way.
      </p>
      <button
        type="button"
        onClick={onStart}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-extrabold"
        style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
      >
        <Play className="h-4 w-4" aria-hidden="true" />
        Start with Gibbs · 3 min
      </button>
      <button
        type="button"
        onClick={onSkip}
        className="mt-3 w-full text-center text-[13px] underline underline-offset-4"
        style={{ color: C.textSecondary }}
      >
        Skip, let me explore
      </button>
    </div>
  );
}
```

- [ ] **Step 3: Wire the director into the plant page**

In `src/components/plant/PlantArena.tsx`:

1. Imports:

```ts
import { CinematicCaptionOverlay } from '@/components/arena/CinematicCaptionOverlay';
import { PlantWalkthroughInvite } from '@/components/plant/PlantWalkthroughInvite';
import { PLANT_WALKTHROUGH } from '@/data/plant/director-scripts';
import plantGuideManifestJson from '@/data/plant/guide-audio-manifest.json';
import type { GuideAudioManifest } from '@/lib/arena/directorTypes';
import { useDirectorEngine } from '@/lib/arena/useDirectorEngine';
import { markWalkthroughOffered, walkthroughOffered } from '@/lib/plant/walkthroughSeen';
```

and below the imports: `const plantGuideManifest = plantGuideManifestJson as GuideAudioManifest;`

2. Remove the first-visit tour auto-open: delete the `useEffect` that calls `setTourOpen(true)` after 1400 ms (it starts with the comment `// First visit: a short tour…`), delete the `tourAsked` state, change `onOpenTour` to `() => setTourOpen(true)`, and give `GuidedTour` `open={tourOpen}` and an `onClose` that only does `setTourOpen(false); markTourSeen(PLANT_TOUR_ID);`. The tour stays on the "?" button.

3. State, next to `tourOpen`:

```ts
  const [inviteOpen, setInviteOpen] = useState(false);
  const [walkthroughActive, setWalkthroughActive] = useState(false);
  const [bargeInDismissed, setBargeInDismissed] = useState(false);
  const [liveCaptionVisible, setLiveCaptionVisible] = useState(false);
  /** The student's own settings, put back when the walkthrough ends. */
  const inputBeforeWalkthroughRef = useRef<PlantInput | null>(null);
  const inputRef = useRef(input);
  useEffect(() => {
    inputRef.current = input;
  }, [input]);
```

4. Keep the walkthrough out of the living plant. Change the existing effect

```ts
    if (mode === 'lab' && !activeAutopsyId) livingInputRef.current = input;
  }, [input, mode, activeAutopsyId]);
```

to

```ts
    if (mode === 'lab' && !activeAutopsyId && !walkthroughActive) livingInputRef.current = input;
  }, [input, mode, activeAutopsyId, walkthroughActive]);
```

5. After `handleSelectPreset` is defined, add the director:

```ts
  const director = useDirectorEngine<PlantInput, PlantResult>({
    manifest: plantGuideManifest,
    solve: solvePlant,
    getCurrentInput: () => inputRef.current,
    onApplyBeat: ({ beat, resolvedInput }) => {
      setInput(resolvedInput);
      if (beat.colorMode) setColorMode(beat.colorMode);
      if (beat.cameraPreset) handleSelectPreset(beat.cameraPreset);
    },
    muted: voiceMuted,
    onComplete: () => setYourTurnOpen(true),
  });

  const endWalkthrough = useCallback(() => {
    director.stop();
    setWalkthroughActive(false);
    if (inputBeforeWalkthroughRef.current) setInput(inputBeforeWalkthroughRef.current);
    inputBeforeWalkthroughRef.current = null;
    handleSelectPreset('overview');
  }, [director, handleSelectPreset]);

  const startWalkthrough = useCallback(() => {
    markWalkthroughOffered('pg');
    setInviteOpen(false);
    setBargeInDismissed(false);
    inputBeforeWalkthroughRef.current ??= structuredClone(inputRef.current);
    setWalkthroughActive(true);
    if (isMobile) setDrawerOverride(false);
    director.playScript(PLANT_WALKTHROUGH, 0);
  }, [director, isMobile]);
```

`setYourTurnOpen` comes from Task 6. To keep this task compiling on its own, add `const [yourTurnOpen, setYourTurnOpen] = useState(false);` now next to the other state; Task 6 renders the sheet.

6. Offer the invite once the stage is ready, on a first visit, when nothing else holds the screen:

```ts
  useEffect(() => {
    if (!stageReady || awayReport || shiftRunner || walkthroughActive) return;
    if (walkthroughOffered('pg')) return;
    const t = window.setTimeout(() => setInviteOpen(true), 600);
    return () => window.clearTimeout(t);
  }, [stageReady, awayReport, shiftRunner, walkthroughActive]);
```

7. Caption overlay and pause summary, before `return (`:

```ts
  const captionSlot =
    director.status !== 'idle' && director.script && director.activeBeat && !liveCaptionVisible ? (
      <CinematicCaptionOverlay
        variant="director"
        scriptTitle={director.script.title}
        chapterLabel="START WITH GIBBS"
        beatTitle={director.activeBeat.title}
        beatIndex={director.beatIndex}
        totalBeats={director.totalBeats}
        status={director.status}
        hasAudio={director.hasAudio}
        muted={voiceMuted}
        captionsEnabled={director.captionsEnabled}
        activeCue={director.activeCue}
        registerProgressBar={director.registerProgressBar}
        onTogglePlayPause={() => (director.status === 'playing' ? director.pause(false) : director.resume())}
        onPrevBeat={director.prevBeat}
        onNextBeat={director.nextBeat}
        onReplay={director.replay}
        onToggleCaptions={director.toggleCaptions}
        onStop={endWalkthrough}
      />
    ) : undefined;

  const pausedDirectorSummary =
    director.pausedByBargeIn && !bargeInDismissed && director.script && director.status === 'paused'
      ? { title: director.script.title, beatIndex: director.beatIndex, totalBeats: director.totalBeats }
      : null;
```

8. Tell Gibbs the step: in the `gibbsContext` `useMemo` object add

```ts
      walkthroughStep:
        director.status === 'paused' && director.script && director.activeBeat
          ? {
              title: director.activeBeat.title,
              index: director.beatIndex + 1,
              total: director.totalBeats,
              narration: director.cues.map((c) => c.lines.join(' ')).join(' ').slice(0, 400),
            }
          : undefined,
```

and add `director.status`, `director.script`, `director.activeBeat`, `director.beatIndex`, `director.totalBeats`, `director.cues` to its dependency list.

9. JSX:
   - `ArenaBottomDock` gets `captionSlot={captionSlot}`.
   - `GibbsVoiceBar` gets:

```tsx
              onBargeIn={() => {
                if (director.status === 'playing') director.pause(true);
              }}
              pausedDirectorInfo={pausedDirectorSummary}
              onResumeDirector={() => {
                setBargeInDismissed(false);
                director.resume();
              }}
              onDismissPausedDirector={() => setBargeInDismissed(true)}
              onLiveCaptionVisibilityChange={setLiveCaptionVisible}
```

   - After the away-report block, render the invite:

```tsx
        {inviteOpen && (
          <PlantWalkthroughInvite
            onStart={startWalkthrough}
            onSkip={() => {
              markWalkthroughOffered('pg');
              setInviteOpen(false);
            }}
          />
        )}
```

   - A replay entry point: when `!walkthroughActive && !inviteOpen`, a compact pill above the bottom dock:

```tsx
        {!walkthroughActive && !inviteOpen && stageReady && (
          <button
            type="button"
            onClick={startWalkthrough}
            className="glass pointer-events-auto absolute bottom-24 left-3 z-30 rounded-full px-3 py-1.5 text-[12px] font-bold sm:left-5"
            style={{ color: C.textPrimary }}
          >
            ▶ Start with Gibbs
          </button>
        )}
```

10. Leaving lab mode ends the walkthrough: in `handleModeChange` call `endWalkthrough()` first if `walkthroughActive` (wrap the existing body; add `walkthroughActive` and `endWalkthrough` to its dependencies).

- [ ] **Step 4: Typecheck, lint, and the plant checks**

Run: `npx tsc --noEmit -p . && npx eslint src/components/plant src/lib/plant && npm run validate:plant && npm run validate:living && npm run validate:walkthrough`
Expected: all pass.

- [ ] **Step 5: Try it in the browser**

Start the dev server (`npm run dev`), open `http://localhost:3000/plant` in a fresh profile (or clear the `processx.walkthrough.v1` key):
- The invite appears about half a second after the plant loads, and not while the away report or a shift is showing.
- "Start with Gibbs" plays step 1 with voice and captions; the camera moves R-100 → E-100 → V-102 → T-101 → overview; the R-100 temperature on the flow strip climbs past 82 °C at step 2.
- Mid-step, open Gibbs and type a question: the walkthrough pauses; the answer mentions the step; tapping Resume restarts the voice just before where it stopped.
- Stop (the overlay's ✕) puts the student's own settings back.
- Reload: no invite; the "▶ Start with Gibbs" pill replays it.
- Check the same at a 390 × 844 phone viewport: captions readable, the invite fits, the bottom dock is not covered.

- [ ] **Step 6: Commit**

```bash
git add src/lib/plant/walkthroughSeen.ts src/components/plant/PlantWalkthroughInvite.tsx src/components/plant/PlantArena.tsx
git commit -m "Start with Gibbs on the plant: invite, recorded walkthrough, Ask Gibbs and resume"
```

---

### Task 6: Your turn, and the first win

**Files:**
- Create: `src/lib/capture/firstWin.ts`
- Create: `src/components/plant/YourTurnSheet.tsx`
- Modify: `src/components/plant/PlantArena.tsx`

**Interfaces:**
- Consumes: `PLANT_YOUR_TURN`, `answerYourTurn`, `YourTurnChoice` (Task 2); `walkthroughActive`, `endWalkthrough`, `yourTurnOpen`, `setYourTurnOpen`, `inputBeforeWalkthroughRef` (Task 5).
- Produces: `FIRST_WIN_EVENT = 'processx:first-win'`; `recordWin(source: 'walkthrough' | 'predict'): { first: boolean }` (stores `processx.firstWin.v1`, dispatches `FIRST_WIN_EVENT` with `detail: { source, first }`). Piece 2 listens to this event to open the sign-in sheet.

- [ ] **Step 1: The first-win signal**

Create `src/lib/capture/firstWin.ts`:

```ts
/**
 * A "win" is the moment a student sees the truth after predicting it: the walkthrough's your-turn
 * result, or a Daily Predict result. The first one is when ProcessX asks them to sign in (piece 2
 * listens for FIRST_WIN_EVENT). Stored on the device so it is first only once.
 */
export const FIRST_WIN_EVENT = 'processx:first-win';
const KEY = 'processx.firstWin.v1';

export type WinSource = 'walkthrough' | 'predict';

export function recordWin(source: WinSource): { first: boolean } {
  let first = false;
  try {
    if (!window.localStorage.getItem(KEY)) {
      window.localStorage.setItem(KEY, JSON.stringify({ source, at: Date.now() }));
      first = true;
    }
  } catch {
    first = false;
  }
  window.dispatchEvent(new CustomEvent(FIRST_WIN_EVENT, { detail: { source, first } }));
  return { first };
}
```

- [ ] **Step 2: The sheet**

Create `src/components/plant/YourTurnSheet.tsx`:

```tsx
'use client';

import { useState } from 'react';
import { C } from '@/lib/design/tokens';
import { answerYourTurn, type YourTurnChoice, type YourTurnQuestion } from '@/data/plant/director-scripts';
import type { PlantResult } from '@/lib/plant/schema';

const CHOICES: Array<{ id: YourTurnChoice; label: string }> = [
  { id: 'up', label: 'Goes up' },
  { id: 'same', label: 'Stays about the same' },
  { id: 'down', label: 'Goes down' },
];

/**
 * One prediction on the same plant, then the truth. `onRun` applies the change to the live plant
 * and returns the before and after results, so the student watches the answer arrive.
 */
export function YourTurnSheet({
  question,
  current,
  onRun,
  onDone,
}: {
  question: YourTurnQuestion;
  current: PlantResult;
  onRun: () => { before: PlantResult; after: PlantResult };
  onDone: (outcome: { guess: YourTurnChoice; truth: YourTurnChoice }) => void;
}) {
  const [guess, setGuess] = useState<YourTurnChoice | null>(null);
  const [outcome, setOutcome] = useState<{ truth: YourTurnChoice; before: number; after: number } | null>(null);

  const run = () => {
    if (!guess) return;
    const { before, after } = onRun();
    setOutcome({ truth: answerYourTurn(question, before, after), before: question.measure(before), after: question.measure(after) });
  };

  return (
    <div
      role="dialog"
      aria-label="Your turn"
      className="pointer-events-auto absolute inset-x-0 bottom-0 z-40 mx-auto max-w-md rounded-t-3xl border-t p-5 pb-7"
      style={{ backgroundColor: C.bgElevated, borderColor: C.glassBorder, color: C.textPrimary }}
    >
      {!outcome ? (
        <>
          <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
            Your turn
          </div>
          <h2 className="mt-1 text-base font-bold leading-snug">{question.prompt}</h2>
          <p className="mt-1 text-[12.5px]" style={{ color: C.textSecondary }}>
            {question.detail(current)}
          </p>
          <div className="mt-3 grid gap-2">
            {CHOICES.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={guess === c.id}
                onClick={() => setGuess(c.id)}
                className="rounded-xl border px-3 py-2.5 text-left text-sm font-semibold"
                style={{
                  borderColor: guess === c.id ? C.accentPrimary : C.glassBorder,
                  backgroundColor: guess === c.id ? 'rgba(245,165,36,0.08)' : 'transparent',
                }}
              >
                {c.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={!guess}
            onClick={run}
            className="mt-4 w-full rounded-full py-3 text-sm font-extrabold disabled:opacity-40"
            style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
          >
            Lock in and run it
          </button>
        </>
      ) : (
        <>
          <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
            {guess === outcome.truth ? 'You called it' : 'Not quite'}
          </div>
          <h2 className="mt-1 text-xl font-bold">
            {question.format(outcome.before)} → {question.format(outcome.after)}
          </h2>
          <p className="mt-2 text-[13px] leading-relaxed" style={{ color: C.textSecondary }}>
            {question.why(outcome.before, outcome.after)}
          </p>
          <button
            type="button"
            onClick={() => onDone({ guess: guess!, truth: outcome.truth })}
            className="mt-4 w-full rounded-full py-3 text-sm font-extrabold"
            style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
          >
            Explore the plant
          </button>
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Wire it in**

In `PlantArena.tsx`:

```ts
import { YourTurnSheet } from '@/components/plant/YourTurnSheet';
import { PLANT_YOUR_TURN } from '@/data/plant/director-scripts';
import { recordWin } from '@/lib/capture/firstWin';
```

Render, next to the invite:

```tsx
        {yourTurnOpen && (
          <YourTurnSheet
            question={PLANT_YOUR_TURN}
            current={result}
            onRun={() => {
              const beforeInput = inputRef.current;
              const afterInput = PLANT_YOUR_TURN.apply(beforeInput);
              setInput(afterInput);
              handleSelectPreset('t101');
              return { before: solvePlant(beforeInput), after: solvePlant(afterInput) };
            }}
            onDone={() => {
              setYourTurnOpen(false);
              recordWin('walkthrough');
              endWalkthrough();
            }}
          />
        )}
```

`endWalkthrough` already restores the student's own settings and clears `walkthroughActive`, so the your-turn change never reaches the living plant.

- [ ] **Step 4: Typecheck, lint, checks**

Run: `npx tsc --noEmit -p . && npx eslint src/components/plant src/lib/capture && npm run validate:walkthrough && npm run validate:living`
Expected: all pass.

- [ ] **Step 5: Try it in the browser**

Play the walkthrough to the end (use the overlay's next-step button to move quickly): the your-turn sheet opens; pick an answer; "Lock in and run it" moves the camera to T-101 and the flooding on the flow strip rises; the result shows the before and after values and the why; "Explore the plant" closes it and the plant is back to the student's own settings. In DevTools, `localStorage['processx.firstWin.v1']` is set, and a listener on `processx:first-win` receives `{ source: 'walkthrough', first: true }` once; a second play-through sends `first: false`.

- [ ] **Step 6: Commit**

```bash
git add src/lib/capture/firstWin.ts src/components/plant/YourTurnSheet.tsx src/components/plant/PlantArena.tsx
git commit -m "Your turn after the walkthrough, and the first-win signal"
```

---

### Task 7: Our own visit counting (the Phase 3 gate)

**Files:**
- Create: `db/migrations/0004_events.sql`
- Create: `src/lib/analytics/events.ts`
- Create: `src/app/api/events/route.ts`
- Create: `src/lib/analytics/track.ts`
- Create: `src/components/app/VisitTracker.tsx`
- Modify: `src/app/providers.tsx`
- Modify: `src/components/plant/PlantArena.tsx` (fire walkthrough and Ask Gibbs events)
- Create: `scripts/validate-events.ts`
- Create: `scripts/stats-day7.mjs`
- Modify: `package.json`

**Interfaces:**
- Produces: `EVENT_NAMES` (readonly tuple), `type EventName`, `EventRequestSchema` (zod: `{ vid: uuid, name: EventName, props?: Record<string, string | number | boolean> (≤ 8 keys, strings ≤ 60) }`); `track(name: EventName, props?: Record<string, string | number | boolean>): void`; `visitorId(): string`; `POST /api/events` → 204.

- [ ] **Step 1: Write the failing checks**

Create `scripts/validate-events.ts`:

```ts
/**
 * Our own visit counting: the event schema refuses anything outside the fixed list, the route stores
 * only what it should, and nothing identifies a visitor who has not signed in.
 *
 *   bun scripts/validate-events.ts
 *   TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable bun scripts/validate-events.ts
 *
 * The test database is wiped. Never point it at a real one.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { EVENT_NAMES, EventRequestSchema } from '../src/lib/analytics/events';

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

console.log('Event schema');
await check('the fixed list includes the day-7 gate events', () => {
  for (const n of ['first_open', 'return_visit', 'walkthrough_start', 'walkthrough_complete', 'first_win']) {
    assert.ok((EVENT_NAMES as readonly string[]).includes(n), n);
  }
});
await check('unknown names, bad ids and oversized props are refused', () => {
  const vid = randomUUID();
  assert.ok(EventRequestSchema.safeParse({ vid, name: 'first_open' }).success);
  assert.ok(!EventRequestSchema.safeParse({ vid, name: 'page_view' }).success);
  assert.ok(!EventRequestSchema.safeParse({ vid: 'abc', name: 'first_open' }).success);
  assert.ok(!EventRequestSchema.safeParse({ vid, name: 'first_open', props: { a: 'x'.repeat(61) } }).success);
  const many = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`k${i}`, i]));
  assert.ok(!EventRequestSchema.safeParse({ vid, name: 'first_open', props: many }).success);
});

const TEST_DB = (process.env.TEST_DATABASE_URL ?? '').trim();
if (!TEST_DB) {
  console.log('\nSkipping the database suite: set TEST_DATABASE_URL to a throwaway Postgres.');
  console.log(`\n${passed} event checks passed.`);
  process.exit(0);
}

const ORIGIN = 'http://localhost:3001';
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
const route = await import('../src/app/api/events/route');
const { closePool } = await import('../src/lib/server/db');
const { resetRateLimits } = await import('../src/lib/server/rateLimit');

function post(body: unknown, headers: Record<string, string> = {}) {
  return route.POST(
    new Request(`${ORIGIN}/api/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-vercel-forwarded-for': '203.0.113.7', ...headers },
      body: JSON.stringify(body),
    }),
  );
}

console.log('\nWith no database');
await check('the route accepts and drops events quietly', async () => {
  assert.equal((await post({ vid: randomUUID(), name: 'first_open' })).status, 204);
});

await closePool();
process.env.DATABASE_URL = TEST_DB;
const pg = await import('pg');
const admin = new pg.default.Client({ connectionString: TEST_DB });
await admin.connect();
await admin.query('drop schema public cascade; create schema public;');
execFileSync('node', ['scripts/db-migrate.mjs'], { env: { ...process.env, DATABASE_URL: TEST_DB }, stdio: 'pipe' });

console.log('\nWith a database');
await check('a valid event is stored with no address or browser details', async () => {
  resetRateLimits();
  const vid = randomUUID();
  assert.equal((await post({ vid, name: 'walkthrough_start', props: { plant: 'pg' } }, { 'user-agent': 'Secret/1.0' })).status, 204);
  const { rows } = await admin.query('select * from px_event where vid = $1', [vid]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'walkthrough_start');
  assert.deepEqual(rows[0].props, { plant: 'pg' });
  assert.equal(rows[0].user_id, null);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['at', 'id', 'name', 'props', 'user_id', 'vid']);
});
await check('bad bodies are refused and nothing is stored', async () => {
  resetRateLimits();
  const before = Number((await admin.query('select count(*) from px_event')).rows[0].count);
  assert.equal((await post({ vid: randomUUID(), name: 'nope' })).status, 400);
  assert.equal((await post('not json')).status, 400);
  const after = Number((await admin.query('select count(*) from px_event')).rows[0].count);
  assert.equal(after, before);
});
await check('another site cannot post events', async () => {
  assert.equal((await post({ vid: randomUUID(), name: 'first_open' }, { origin: 'https://evil.example' })).status, 403);
});
await check('one visitor is limited to 60 events a minute', async () => {
  resetRateLimits();
  const vid = randomUUID();
  let last = 0;
  for (let i = 0; i < 61; i += 1) last = (await post({ vid, name: 'return_visit' })).status;
  assert.equal(last, 429);
});

await admin.end();
await closePool();
console.log(`\n${passed} event checks passed.`);
```

Add to `package.json`: `"validate:events": "bun scripts/validate-events.ts",` and `"stats:day7": "node scripts/stats-day7.mjs",`.

- [ ] **Step 2: Run to see it fail**

Run: `npm run validate:events`
Expected: FAIL, `Cannot find module '../src/lib/analytics/events'`.

- [ ] **Step 3: Schema and migration**

Create `src/lib/analytics/events.ts`:

```ts
/**
 * The only things ProcessX counts about visits, in our own database. A random visitor id from the
 * device; a user id only once they sign in; no address, no browser details.
 */
import { z } from 'zod';

export const EVENT_NAMES = [
  'first_open',
  'return_visit',
  'walkthrough_start',
  'walkthrough_complete',
  'ask_gibbs',
  'first_win',
  'signin_prompt_shown',
  'signed_in',
  'install_prompt_shown',
  'installed',
  'predict_complete',
  'week_goal_met',
  'push_opt_in',
  'push_opt_out',
] as const;

export type EventName = (typeof EVENT_NAMES)[number];

const PropValue = z.union([z.string().max(60), z.number().finite(), z.boolean()]);

export const EventRequestSchema = z.object({
  vid: z.string().uuid(),
  name: z.enum(EVENT_NAMES),
  props: z
    .record(z.string().max(30), PropValue)
    .refine((p) => Object.keys(p).length <= 8, 'at most 8 props')
    .optional(),
});

export type EventRequest = z.infer<typeof EventRequestSchema>;
```

Create `db/migrations/0004_events.sql`:

```sql
-- Phase 3: our own visit counting, for the day-7 return gate. No addresses, no browser details.
create table if not exists px_event (
  id bigserial primary key,
  vid uuid not null,
  user_id text references "user" ("id") on delete set null,
  name text not null check (char_length(name) between 1 and 40),
  props jsonb,
  at timestamptz not null default now()
);
create index if not exists px_event_vid_at_idx on px_event (vid, at);
create index if not exists px_event_name_at_idx on px_event (name, at);
```

- [ ] **Step 4: The route**

Create `src/app/api/events/route.ts`:

```ts
/**
 * POST /api/events: one visit event from our own pages. Answers 204 whether or not a database is
 * configured, so counting never breaks a page. Signed-in visitors' events carry their user id.
 */
import { EventRequestSchema } from '@/lib/analytics/events';
import { json, sameOrigin } from '@/lib/server/accountRoute';
import { getAuth, sessionUser } from '@/lib/server/auth';
import { getPool } from '@/lib/server/db';
import { checkRateLimitDurable, requestClientKey } from '@/lib/server/rateLimit';
import { readJsonWithLimit } from '@/lib/server/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_CONTENT = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: 'Cross-site request refused.' }, 403);
  const body = await readJsonWithLimit(req, 2_000);
  if (!body.ok) return json({ error: body.error }, body.status === 413 ? 413 : 400);
  const parsed = EventRequestSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: 'Unknown event.' }, 400);

  const perVisitor = await checkRateLimitDurable(`events:vid:${parsed.data.vid}`, 60, 60_000);
  const perAddress = await checkRateLimitDurable(`events:ip:${requestClientKey(req)}`, 300, 60_000);
  if (!perVisitor.allowed || !perAddress.allowed) return json({ error: 'Too many events.' }, 429);

  const db = getPool();
  if (!db) return NO_CONTENT();
  const user = getAuth() ? await sessionUser(req.headers).catch(() => null) : null;
  await db
    .query('insert into px_event (vid, user_id, name, props) values ($1, $2, $3, $4::jsonb)', [
      parsed.data.vid,
      user?.id ?? null,
      parsed.data.name,
      parsed.data.props ? JSON.stringify(parsed.data.props) : null,
    ])
    .catch((err: Error) => console.error('[events] insert failed', err.message));
  return NO_CONTENT();
}
```

`readJsonWithLimit` (in `src/lib/server/validation.ts`) returns `{ ok: true; data } | { ok: false; status: 400 | 413; error }`; bad or empty JSON is 400, an oversized body 413.

- [ ] **Step 5: Run to see it pass**

Start the test database (see Global Constraints), then:
Run: `npm run validate:events && TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:events && TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:accounts`
Expected: `2 event checks passed.`, then `7 event checks passed.`, then the account checks still pass (the new migration must not disturb them).

- [ ] **Step 6: The client side**

Create `src/lib/analytics/track.ts`:

```ts
/**
 * Sends one visit event to our own /api/events. Fire and forget: counting must never slow or break
 * a page. The visitor id is random and stays on this device.
 */
import type { EventName } from './events';

const VID_KEY = 'processx.vid.v1';
const LAST_DAY_KEY = 'processx.lastVisitDay.v1';

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
        (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16),
      );
}

/** Returns the device's visitor id, and whether it was just created (a first open). */
export function visitorId(): { vid: string; isNew: boolean } {
  try {
    const existing = window.localStorage.getItem(VID_KEY);
    if (existing) return { vid: existing, isNew: false };
    const vid = newId();
    window.localStorage.setItem(VID_KEY, vid);
    return { vid, isNew: true };
  } catch {
    return { vid: newId(), isNew: false };
  }
}

export function track(name: EventName, props?: Record<string, string | number | boolean>): void {
  if (typeof window === 'undefined') return;
  const body = JSON.stringify({ vid: visitorId().vid, name, ...(props ? { props } : {}) });
  try {
    const sent = navigator.sendBeacon?.('/api/events', new Blob([body], { type: 'application/json' }));
    if (sent) return;
  } catch {
    // fall through to fetch
  }
  void fetch('/api/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(
    () => undefined,
  );
}

/** Once per page load: first_open for a new device, return_visit on a new UTC day. */
export function trackVisit(): void {
  const { isNew } = visitorId();
  const today = new Date().toISOString().slice(0, 10);
  let lastDay: string | null = null;
  try {
    lastDay = window.localStorage.getItem(LAST_DAY_KEY);
    window.localStorage.setItem(LAST_DAY_KEY, today);
  } catch {
    // storage blocked: count nothing rather than guess
    return;
  }
  if (isNew) track('first_open', { path: window.location.pathname.slice(0, 60) });
  else if (lastDay !== today) track('return_visit', { path: window.location.pathname.slice(0, 60) });
}
```

`sendBeacon` sends no `Origin` header on some browsers but always a same-site `Sec-Fetch-Site`, which `sameOrigin` accepts.

Create `src/components/app/VisitTracker.tsx`:

```tsx
'use client';

import { useEffect } from 'react';
import { trackVisit } from '@/lib/analytics/track';

/** Counts the visit once per page load. Renders nothing. */
export function VisitTracker() {
  useEffect(() => {
    trackVisit();
  }, []);
  return null;
}
```

In `src/app/providers.tsx`, import it and render `<VisitTracker />` next to `<ServiceWorkerRegister />`.

In `PlantArena.tsx` import `track` and fire:
- `track('walkthrough_start', { plant: 'pg' })` at the top of `startWalkthrough`;
- `track('walkthrough_complete', { plant: 'pg' })` in the director's `onComplete` before opening your turn;
- `track('ask_gibbs', { during: 'walkthrough' })` inside `onBargeIn` when it pauses the director;
- in `YourTurnSheet`'s `onDone`, if `recordWin('walkthrough').first` then `track('first_win', { source: 'walkthrough' })`.

- [ ] **Step 7: The day-7 report**

Create `scripts/stats-day7.mjs`:

```js
/**
 * Day-7 return rate by first-visit week: of the visitors whose first open fell in a week, how many
 * came back on a later day within 7 days. Reads DATABASE_URL (or POSTGRES_URL).
 *
 *   DATABASE_URL=... npm run stats:day7
 */
import pg from 'pg';

const url = (process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? '').trim();
if (!url) {
  console.error('Set DATABASE_URL to read the numbers.');
  process.exit(1);
}
const client = new pg.Client({ connectionString: url });
await client.connect();
const { rows } = await client.query(`
  with firsts as (
    select vid, min(at) as first_at from px_event where name = 'first_open' group by vid
  ), returned as (
    select f.vid from firsts f
    where exists (
      select 1 from px_event e
      where e.vid = f.vid and e.at::date > f.first_at::date and e.at < f.first_at + interval '7 days'
    )
  )
  select date_trunc('week', f.first_at)::date as week,
         count(*) as new_visitors,
         count(r.vid) as returned_within_7_days
  from firsts f left join returned r on r.vid = f.vid
  group by 1 order by 1`);
await client.end();
console.log('week        new  back  day-7 return');
for (const r of rows) {
  const pct = r.new_visitors > 0 ? ((100 * r.returned_within_7_days) / r.new_visitors).toFixed(1) : '0.0';
  console.log(`${r.week.toISOString().slice(0, 10)}  ${String(r.new_visitors).padStart(4)}  ${String(r.returned_within_7_days).padStart(4)}  ${pct} %`);
}
```

Weeks whose 7 days have not finished yet will read low; the plan's gate only needs the rate to be measured.

- [ ] **Step 8: Typecheck, lint, checks, commit**

```bash
npx tsc --noEmit -p . && npx eslint src/lib/analytics src/app/api/events src/components/app src/components/plant scripts/validate-events.ts scripts/stats-day7.mjs
npm run validate:events
git add db/migrations/0004_events.sql src/lib/analytics src/app/api/events src/components/app/VisitTracker.tsx src/app/providers.tsx src/components/plant/PlantArena.tsx scripts/validate-events.ts scripts/stats-day7.mjs package.json
git commit -m "Count visits in our own database for the day-7 return gate"
```

---

### Task 8: Full check, phone check, and the PR

**Files:**
- Modify: `.github/workflows/*.yml` (the workflow that lists `npm run validate:*`; add after `validate:living`):

```yaml
      - run: npm run validate:walkthrough
      - run: npm run validate:events
```

- [ ] **Step 1: Everything green**

Run, with the test database up:

```bash
npx tsc --noEmit -p . && npx eslint .
for s in validate:column validate:exchanger validate:cstr validate:plant validate:pump validate:piping validate:tanks validate:flash validate:missions validate:guides validate:living validate:env validate:walkthrough test:poison; do npm run -s $s || exit 1; done
TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:accounts
TEST_DATABASE_URL='postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable' npm run validate:events
npx next build && npm run validate:camera && npm run validate:batcher
```

Then `npx next start -p 3001` in the background and `npm run perf:budget`.
Expected: every command passes; `perf:budget` shows `home` ≤ 290 calls and `plant` unchanged from main.

- [ ] **Step 2: Phone and desktop walk-through**

On the production build (`http://localhost:3001/plant`), in a fresh browser profile, at desktop size and at 390 × 844:
1. The invite appears once; "Skip, let me explore" hides it for good; the "▶ Start with Gibbs" pill replays.
2. The full walkthrough plays with voice; the flow strip shows R-100 > 82 °C at step 2, E-100 outlet > 55 °C at step 3, T-101 off spec at step 5, all back in spec at step 6.
3. Ask Gibbs mid-step: pause, a short answer about that step, Resume restarts the voice just before where it stopped.
4. Your turn: the answer, the before → after values and the why; "Explore the plant" restores the student's own settings.
5. Reload after 30 s: the living plant did not keep any walkthrough settings (the cooling header is at full flow).
6. `px_event` rows (local database, or the server log when there is none) for `first_open`, `walkthrough_start`, `walkthrough_complete`, `first_win`.
7. No console errors.

- [ ] **Step 3: Commit and open the PR**

```bash
git add .github/workflows
git commit -m "Run the walkthrough and events checks in CI"
git push -u origin HEAD
gh pr create --title "Phase 3 piece 1: Start with Gibbs on the plant, and our own visit counting" --body "$(cat <<'EOF'
## What this adds
- **Start with Gibbs** on `/plant`: one button on a first visit, a recorded 3-minute walkthrough of one story (the cooling-water header drops to half; R-100, E-100, V-102 and T-101 each go off target; Gibbs puts it back), with captions.
- **Ask Gibbs** mid-walkthrough pauses it; Gibbs answers knowing the step; Resume restarts the voice just before where it stopped.
- **Your turn**: one prediction on the same plant, answered by the solver, then the first-win signal piece 2 will use for sign-in.
- **Visit counting** in our own database (`px_event`) for the day-7 return gate, and `npm run stats:day7`.
- The first-visit UI tour no longer opens by itself; it stays on the "?" button.

## Checks
- `validate:walkthrough` replays the story through `solvePlant` and fails if any claim stops being true or the recording no longer matches the words; a poison group proves it catches a weak story.
- `validate:events` covers the schema, privacy (no address or browser stored), cross-site refusal and rate limits.
- All existing checks, `next build`, camera, batcher and `perf:budget` pass.

Design: `docs/superpowers/specs/2026-12-16-phase-3-comeback-loop-design.md` § 4.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

Do not merge without the user's OK.
