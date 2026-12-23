# Batch 2: "Start with Gibbs" in every lab — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give T-101, E-100, R-100, P-100 and V-102 a two-minute guided story each (what it is for → taken apart → the working part → the number that matters → how it goes wrong), ending in a prediction the student makes, a fault that plays out, and what it costs. Batch 3 machines get the same by writing one data file.

**Architecture:** A machine supplies one `LabOverview` object (readouts, story, follow-up, claims, challenge). A shared pure kit replays it, scores it and checks it against the solver. A shared hook and layer run it on the lab's existing director. Every lab's Gibbs gets the same code-enforced Show / Try / Teach tiers the plant has.

**Tech Stack:** Next.js, React Three Fiber, TypeScript solvers, Bun validators, Gemini TTS.

**Sources:** `docs/industrial-expansion-roadmap.md` (Batch 2) and `docs/superpowers/specs/2026-12-17-guided-stage-and-gibbs-design.md` (sections 4, 5.6, 6; PRs 4 and 5).

## Global Constraints

- 60 fps desktop, steady 30 fps phones. One `<Canvas>`. No `backdrop-filter` over 3D on phones. No `setState` in `useFrame`. No new draw calls: labels are DOM, ghosting reuses materials.
- Every number spoken or pinned is a live readout. Every factual claim sits beside a solver assertion. A false claim means the words change, not the assertion.
- At most 3 labels and one glowing part per step. Each step sets the whole picture, so nothing leaks into the next.
- Pure modules (`src/lib/arena/labOverview.ts`, `src/lib/gibbs/*`, `src/data/*/overview.ts`) import no React, R3F or DOM.
- The workbench opens only on a step that changes a control, and never on phones.
- **One voice everywhere:** same service, model and voice for every recording and every live Gibbs answer. If it is unavailable, show captions; never switch voice. Never the browser Web Speech API (`npm run test:poison` already blocks it).
- **Gibbs says names, not tags:** "the reactor", not "R-100", in every recording, caption and live answer. Tags stay on screen as small labels. He may use a tag only if the student does first. `validate:overviews` fails on a spoken tag.
- Narration: about 2 minutes per lab (agreed length), 320 characters or fewer per step, plain words, chemical names in full.
- Windows PowerShell 5.1: chain with `;`. Never read or print `.env*`. Leave the untracked hackathon files alone. Batch 4 stays closed.
- Screenshot, video and poster jobs make this laptop lag: ask first.

## Where this starts

The code for Tasks 1, 3 and 4 and part of Task 9 was prototyped while planning, in the worktree `.claude/worktrees/b2-proto` (detached at `f3f4dfa`, uncommitted). **Execute in that worktree.** The code there is the reference for this plan; it is not pasted here again.

Proven there: `tsc` clean, `eslint` clean on the files touched, and 14 suites pass (`validate-overviews`, `walkthrough`, `stage`, `guides`, `machine-blocks`, `cstr`, `pump`, `flash`, `front-door`, `audio`, `missions`, `offline`, `test-gibbs-engine`, `poison-test`).

**Not proven:** nothing has been run in a browser. No audio is recorded. T-101 and E-100 are not wired.

## Progress (2026-12-23)

Tasks 1 to 5 are built on branch `guided-stage-labs`: the plant uses the shared parts, one Try gate, five rewritten stories, and the reactor and column labs play end to end in the browser with captions. Added along the way: the checker rejects a label outside its camera view; labels sit beside their part on a pointer line; the lab tour and mission list wait for the story. All validators and the production build pass.

**Story mode (`StoryPlayer.tsx`):** while a story plays, every bar is hidden and the machine fills the screen, with subtitles on the picture, one unbroken progress line, controls that fade after 3 s, and a mic that pauses to ask Gibbs. The workbench never opens during a story. `npm run generate:overview-audio` now records with Paradee; all five stories (40 clips, 48 kbps MP3, under 1 MB a lab) are recorded in `am_puck` with subtitles and part highlights timed to the real words. Still to re-record in this voice: the plant story and the older chapters, after their tags are taken out; and live answers (Task 6, Step 2). Later: give the plant story the same player.

**Live voice (Task 6), measured on a private Vercel preview, 2026-12-23:** `voice/gibbs_speech.py` speaks for both the recorder and `api/gibbs_voice.py`. The function is 292 MB, inside the 500 MB limit. Making one short line takes 0.14 s warm; a normal sentence reaches the browser in about 1 s; a cold start takes 5 to 9 s, hidden by waking it when a story starts and when a question is sent. From question to speech: 4 s when the AI answers normally. The first AI model hung on both test runs, so a first question took 12 s (it now gives up after 8 s, not 20 s, and rests that model for 5 minutes). Production needs `GIBBS_VOICE_SECRET` set, or he answers in captions only. The GitHub repository is public, so previews were sent straight to Vercel, not pushed.

Still open in PR 4: the smoothness check on a real phone, asking live Gibbs a question mid-story (needs an API key), and Task 6 (voice). The pump and flash drum pages already show their stories but have not been played in a browser, and their Gibbs has no gate until Task 9.

## Decisions, and where they depart from the spec

| Decision | Why |
|---|---|
| **P-100's fault is a low tank *and* hot liquid** (spec: drop suction level) | A low tank alone never cavitates this pump: at −4 m it still has 4.5 m of margin. Both together break it down: flow 14.6 → 0 m³/h. The story now teaches that. |
| **V-102's fault is losing the vacuum** (spec: deeper vacuum) | Deeper vacuum costs $0 and the slider stops at 0.10 bar. Losing it sends all the propylene oxide to T-101: 246 → 338 kg/h. |
| **T-101's fault is reflux 2.5 → 5.5** (spec: raise boilup) | Reflux is this lab's control; boilup follows it. One slider, and the surprise is real: purity falls 96 → 74 %. |
| Every challenge has at least one "no" answer | Otherwise the student learns to tap Yes three times. |
| The reveal shows repair cost and downtime | From the machine block's own `evaluateFailures`, not new numbers. |
| The story glows a part; it does not select it | Selecting opens the inspector and callout over the 3D. |
| No chemical particles in labs | The lab models already draw their flows, and the roadmap does not ask for it. |
| Overview audio has its own manifest | `validate:walkthrough` freezes how existing lab recordings are spoken. |

The five faults, from the solvers:

| Lab | Change | Predictions (truth) | Cost |
|---|---|---|---|
| R-100 | coolant 7 → 0.45 kg/s | boils (yes, 75 → 104 °C); less reacts (**no**, 88 → 98 %); relief opens (**no**) | $16,200, 32 h |
| T-101 | reflux 2.5 → 5.5 | purer (**no**, 96 → 74 %); floods (yes, 115 %); more heat (yes, 6.29 → 12.4 MW) | $18,500, 36 h |
| E-100 | fouling 0.00015 → 0.0018 | hot leaves hotter (yes, 60 → 83 °C); water leaves hotter (**no**, 45 → 39 °C); less heat (yes) | $10,200, 21 h |
| P-100 | 90 °C and tank −2 m | flow stops (yes); outlet pressure rises (**no**, 5.43 → 0.085 bar); more vibration (yes) | $23,400, 42 h |
| V-102 | vacuum off | stops boiling (yes); drum colder (**no**, 38 → 52 °C); more to T-101 (yes) | $9,400, 18 h |

## File map

| File | Job |
|---|---|
| `src/lib/arena/labOverview.ts` | `LabOverview` type, `replayOverview`, `scoreOverview`, `faultInput`, `checkLabOverview` |
| `src/lib/arena/{stageLabels,narrationNumbers,walkthroughSeen}.ts` | Shared label builder, typed-number finder, "already offered" store |
| `src/lib/arena/useLabOverview.ts` | Order of events: offer → story → predict → watch → reveal → restore; `walkthroughStepOf` |
| `src/components/arena/{LabOverviewLayer,WalkthroughInvite,YourTurnSheet}.tsx` | What it draws |
| `src/data/{cstr,distillation,heat-exchanger,pump,flash}/overview.ts` | One story per lab |
| `src/data/labOverviews.ts` | List for the validator and the audio generator only; lab pages never import it |
| `src/lib/gibbs/{tryGate,labStage}.ts` | One Try gate; shared lab tools, rules and status line |
| `scripts/validate-overviews.ts` | The proof |

---

# PR 4 — shared kit, R-100, T-101

### Task 1: Adopt the kit and move the plant onto it

**Files:**
- Keep (prototyped): the five `src/lib/arena/` files above, `src/components/arena/{WalkthroughInvite,YourTurnSheet}.tsx`, `stageReadouts.ts`, `spoken.ts`
- Modify: `src/lib/plant/stageReadouts.ts`, `src/lib/plant/walkthroughChecks.ts`, `src/components/plant/PlantArena.tsx`, `src/data/plant/director-scripts.ts`, `scripts/validate-walkthrough.ts`
- Delete: `src/components/plant/{YourTurnSheet,PlantWalkthroughInvite}.tsx`

**Interfaces — produces:**
- `buildStageLabels(labels, registry, result, anchorOf): StageLabel3D[]`
- `strayNumbers(text, allowed): string[]`
- `YourTurnRow { id; prompt; guess; truth; right; before; after }` from `labOverview.ts`

- [ ] **Step 1:** In the worktree, create the branch: `git switch -c guided-stage-labs`.
- [ ] **Step 2: Failing check.** In `scripts/validate-walkthrough.ts`, change the "cut plays the follow-up" check to read the shared sheet, and add a check that the units are spoken:

```ts
const sheet = fs.readFileSync('src/components/arena/YourTurnSheet.tsx', 'utf8');
assert.match(sheet, /if \(phase === 'watching'\) return null;/);
assert.match(sheet, /\{restoreLabel\}/);
assert.ok(!fs.existsSync('src/components/plant/YourTurnSheet.tsx'), 'one your-turn sheet, not two');
```
```ts
await check('flow and height units are read out in words', () => {
  assert.equal(toSpoken('It moves 14.6 m³/h.'), 'It moves 14.6 cubic meters per hour.');
  assert.equal(toSpoken('here it is 53.3 m.'), 'here it is 53.3 meters.');
  assert.equal(toSpoken('rises at 0.701 m/s.'), 'rises at 0.701 meters per second.');
});
```

- [ ] **Step 3:** Run `npm run validate:walkthrough`. Expected: FAIL, "one your-turn sheet, not two".
- [ ] **Step 4: Plant labels.** In `src/lib/plant/stageReadouts.ts`, replace the body of `buildPlantStageLabels` and drop `LABEL_STACK_M`:

```ts
return buildStageLabels<PlantResult, PlantReadoutKey>(labels, PLANT_READOUTS, result, (id) => plantPartAnchor(id)?.position ?? null);
```

- [ ] **Step 5: Plant numbers.** In `walkthroughChecks.ts`, delete `TAG` and the `.filter/.sort` + `rest` loop in `narrationNumberProblems`; keep building `allowed`, then:

```ts
const stray = strayNumbers(s.narration, allowed);
if (stray.length > 0) problems.push(`${script.id}/${s.beatId}: typed number(s) ${stray.join(', ')}; speak live readouts only`);
```

- [ ] **Step 6: Plant UI.** In `director-scripts.ts`, delete the local `YourTurnRow` and import it from `@/lib/arena/labOverview`. In `PlantArena.tsx`, use the shared components. The invite's old heading describes the retired cooling-water story, so it changes too:

```tsx
<WalkthroughInvite
  kicker="PG plant · live"
  heading="Follow one molecule through the plant."
  blurb="Gibbs walks you through it live. Ask him anything on the way."
  minutes={3}
  drawerOpen={drawerOpen}
  onStart={startWalkthrough}
  onSkip={() => { markWalkthroughOffered('pg'); setInviteOpen(false); }}
/>
```
```tsx
<YourTurnSheet
  phase={yourTurnPhase}
  prompt={PLANT_COOLING_CHALLENGE.prompt}
  detail={PLANT_COOLING_CHALLENGE.detail}
  predictions={PLANT_COOLING_CHALLENGE.claims}
  runLabel={PLANT_COOLING_CHALLENGE.cutLabel}
  score={(g) => (yourTurnOutcome ? scoreYourTurn(PLANT_COOLING_CHALLENGE, g, yourTurnOutcome.before, yourTurnOutcome.after) : [])}
  restoreLabel={PLANT_COOLING_CHALLENGE.restoreLabel}
  restoredHeading="The plant is back"
  restoredText={`R-100 is back at ${formatPlantReadout('r100.tempC', result).text} and the column’s top product at ${formatPlantReadout('t101.topPurity', result).text}.`}
  doneLabel="Explore the plant"
  drawerOpen={drawerOpen}
  onRun={handleYourTurnCut}
  /* onRestore, onDone and onSkip keep their current handlers */
/>
```

- [ ] **Step 7:** Delete the two old plant components. Run `npm run validate:walkthrough; npm run validate:stage; npm run test:poison; npm run typecheck`. Expected: all pass.
- [ ] **Step 8:** Commit: `refactor(stage): one label builder, invite and your-turn sheet for plant and labs`.

### Task 2: One Try gate

Today only the plant and the universal adapter stop Gibbs changing a control unasked. **All five live lab handlers have no gate**, although the roadmap treats it as in place. The two existing gates also differ, and both let "What pressure does the relief valve open at?" through, because "open" is on the verb list.

**Files:** Keep `src/lib/gibbs/tryGate.ts`. Modify `src/lib/plant/gibbs.ts`, `src/lib/machine/gibbsAdapter.ts`, `scripts/test-gibbs-engine.ts`.

**Interfaces — produces:** `canRunTryTool(messages, walkthroughPaused?): boolean`; `refuseLabTool(name, args, { allowTry, paused }): Record<string, unknown> | null`.

- [ ] **Step 1: Failing tests** in `scripts/test-gibbs-engine.ts` (import both functions from `src/lib/gibbs/`):

```ts
const asks = (content: string) => canRunTryTool([{ role: 'user', content }]);
expect('a question that mentions opening is not a request', !asks('What pressure does the relief valve open at?'));
for (const chip of ['Remove wall baffles at 200 RPM', 'Simulate coolant loss runaway', 'Switch to Auto PID 75 °C', 'Simulate heavy fouling Rf 0.0016', 'Switch to co-current flow']) {
  expect(`lab chip still works: ${chip}`, asks(chip));
}
const open = { allowTry: false, paused: false };
for (const tool of ['updateReactorInputs', 'toggleDynamicSimulation', 'updateOperatingSliders', 'updateHxSliders', 'update_pump_controls', 'update_flash_controls']) {
  expect(`${tool} asks first`, refuseLabTool(tool, {}, open) !== null);
}
expect('a demo that moves a control asks first', refuseLabTool('runChoreographedDemo', { beats: [{ inputPatch: { refluxRatio: 5 } }] }, open) !== null);
expect('a look-only demo is free', refuseLabTool('runChoreographedDemo', { beats: [{ explode: 0.7 }] }, open) === null);
expect('nothing breaks a paused story', refuseLabTool('navigateMode', {}, { allowTry: true, paused: true }) !== null);
```

- [ ] **Step 2:** Run `npm run test:gibbs`. Expected: FAIL while the plant still exports its own gate.
- [ ] **Step 3:** In `plant/gibbs.ts`, delete the four regexes and `canRunTryTool`; import and re-export the shared one (`export { canRunTryTool }`). In `gibbsAdapter.ts`, delete its regexes and set `export const canRunUniversalTryTool = canRunTryTool;`.
- [ ] **Step 4:** Run `npm run test:gibbs; npm run validate:blocks`. Expected: all pass.
- [ ] **Step 5:** Commit: `fix(gibbs): one Try gate; a question never moves a control`.

### Task 3: The five stories and their proof

**Files:** Keep the five `overview.ts` files, `src/data/labOverviews.ts`, `scripts/validate-overviews.ts`, the generator change and the five `overview-audio-manifest.json` files. Modify `package.json`.

The generator change also fixes a live bug: when narration changed, it re-indexed the old WAV under the new text hash, so the "recorded from these exact words" check passed on stale audio.

- [ ] **Step 1:** Add scripts to `package.json`: `"validate:overviews": "bun scripts/validate-overviews.ts"` and `"generate:overview-audio": "bun scripts/generate-guide-audio.ts --equipment=overviews"`.
- [ ] **Step 2:** Add the voice check to `validate-overviews.ts`, after the per-lab loop:

```ts
console.log('\nRecorded voice');
for (const { dataDir, overview: o } of LAB_OVERVIEWS) {
  check(`${o.tag}: every step has an entry made from these exact words`, () => {
    const m = JSON.parse(fs.readFileSync(`src/data/${dataDir}/overview-audio-manifest.json`, 'utf8')) as GuideAudioManifest;
    const steps = [o.story, o.followUp].flatMap((s) => replayOverview(o, s).map((x) => ({ key: `${s.id}/${x.beatId}`, narration: x.narration })));
    assert.deepEqual(Object.keys(m.beats).sort(), steps.map((s) => s.key).sort());
    for (const s of steps) {
      const hash = createHash('sha256').update(`${m.voice}:${toSpoken(s.narration)}`).digest('hex').slice(0, 16);
      assert.equal(m.beats[s.key].textHash, hash, `${s.key}: run npm run generate:overview-audio`);
      const url = m.beats[s.key].audioUrl;
      if (url) assert.ok(fs.existsSync(`public${url}`), `${url} is missing`);
    }
    const silent = steps.filter((s) => !m.beats[s.key].audioUrl).length;
    if (silent) console.warn(`  ⚠ ${o.tag}: ${silent} of ${steps.length} steps have captions only`);
  });
}
```
Imports: `createHash` from `node:crypto`, `fs` from `node:fs`, `toSpoken`, `replayOverview`, type `GuideAudioManifest`.

- [ ] **Step 3:** Run `npm run validate:overviews`. Expected: 15 checks pass, with caption-only warnings.
- [ ] **Step 4:** Prove the check bites: change one word in `src/data/cstr/overview.ts`, run it, see "run npm run generate:overview-audio", undo.
- [ ] **Step 5:** Michael reads the 40 narration lines aloud once. He is the engineer and Gibbs speaks for him; wording changes are cheap now and cost a re-recording later.
- [ ] **Step 6:** Commit: `feat(labs): five two-minute stories, every claim checked against its solver`.

### Task 4: R-100 live

**Files:** Keep `CstrLabArena.tsx`, `src/lib/cstr/gibbs.ts`, `EquipmentArenaShell.tsx`, `LabOverviewLayer.tsx`, `useLabOverview.ts`, `labStage.ts`, the three model edits, `useLabGuideQuiz.tsx`.

- [ ] **Step 1:** Add to `test-gibbs-engine.ts`: `point_and_pin` on `cooling_jacket` with `['jacketKW', 'nope']` emits exactly one label and returns the live text; an unknown part returns an error and emits nothing; `play_overview_stop` with a bad id emits nothing. Use `runLabStageTool(CSTR_OVERVIEW, new Set(['cooling_jacket']), solveCstrSteadyState(BASELINE_CSTR_INPUT), …)`.
- [ ] **Step 2:** Run `npm run test:gibbs`. Expected: pass.
- [ ] **Step 3: Browser pass** at 1440 px and 375 px on `/lab/cstr` with cleared storage:
  - The offer appears once, and the generic lab tour does not appear over it.
  - Each stop lands on the right view; the teardown opens on stop 2 and closes on stop 3; ghosting keeps the named part solid; labels sit on their parts.
  - No inspector, callout or workbench opens during the story. On desktop the Operate tab opens at the fault.
  - Ask Gibbs mid-story: he answers briefly, changes nothing, and Resume continues from the same place.
  - Closing the caption, switching mode, or opening a chapter ends the story and gives back the student's own sliders.
  - Reveal rows match the table above; Restore works; Escape works.
- [ ] **Step 4: Smoothness.** Record frame times through the whole story with phone emulation. Labels must not re-render the stage: memos depend on `overviewLabelsFor`, never on the `overview` object. Run `npm run perf:budget`; the budgets do not change.
- [ ] **Step 5:** Commit: `feat(r100): Start with Gibbs, prediction and real fault cost`.

### Task 5: T-101 live

**Files:** Modify `src/components/lab/DistillationLabArena.tsx`, `src/lib/distillation/gibbs.ts`.

Copy the R-100 diff (`git diff f3f4dfa -- src/components/cstr/CstrLabArena.tsx src/lib/cstr/gibbs.ts`) with these differences:

| R-100 | T-101 |
|---|---|
| `animateInputsTo(next)` | `animateInputTransition(next, { keepMode: true, preserveTab: true })` |
| `liveResult` | `displayedResult` |
| `handleExecuteGibbsAction` / `act` | `handleGibbsAction` / `action` |
| `useLabOverview` placed before `applyDirectorBeat` | Same, and move `const stageReady = usePersistentStageReady();` (line 822) above it |
| `setDynamicMode(false)` | Not needed |
| `trimmed` | `trimmedHistory` |
| `buildCstrGibbsSystemPrompt(...)` | `buildGibbsSystemPrompt(...)` |
| `executeCstrToolCall` | `executeGibbsToolCall` |
| Part ids from `buildCstrSpatialTargets()` | `buildDistillationSpatialTargets({ stages: req.context.input.stages, feedStage: req.context.input.feedStage })`, built per request because trays change |

- [ ] **Step 1:** Add `T-101: Try is gated and stage tools are offered` to `test-gibbs-engine.ts`, asserting the source of `distillation/gibbs.ts` calls `refuseLabTool(` before `executeGibbsToolCall(` inside `executeTool`. Run it. Expected: FAIL.
- [ ] **Step 2:** Wire the arena and Gibbs. In the prompt, replace "ALWAYS call UI tools immediately" with "call the matching tool" and "punchy" with "plain" (rules 2 and 3, and the "ACTIVE GUIDE CH." line).
- [ ] **Step 3:** Run `npm run test:gibbs; npm run validate:column; npm run validate:overviews; npm run typecheck`. Expected: all pass.
- [ ] **Step 4:** Repeat Task 4 steps 3 and 4 on `/lab/distillation`. Check the lighter phone particle count still applies.
- [ ] **Step 5:** Commit: `feat(t101): Start with Gibbs, prediction and real fault cost`.

### Task 6: One voice

Today `/api/tts` and `scripts/generate-guide-audio.ts` try `gemini-3.8-flash-tts` and silently fall back to `gemini-2.5-flash-preview-tts`. The existing manifests name the 2.5 model, so recordings and live answers may already sound different.

**Files:** Create `src/lib/audio/voiceConfig.ts`, `src/lib/server/ttsProvider.ts`. Modify `src/app/api/tts/route.ts`, `scripts/generate-guide-audio.ts`, `src/lib/arena/directorTypes.ts`, `scripts/validate-overviews.ts`, `scripts/validate-walkthrough.ts`, `scripts/validate-cstr.ts` (asserts `Kore`), `.env.example`.

- [x] **Step 1: Choose the man's voice by ear.** Decided 2026-12-23 by blind test (`scripts/voice-test.ts`): **Paradee-8M v1.3, `am_puck`** (American). `bm_fable` (British) becomes a student choice in Task 11; ship `am_puck` alone first.
- [ ] **Step 2: Prove live answers on Vercel.** Recordings are made once on the laptop and shipped as sound files. Live answers run the same model in a Python function in the existing Vercel project, because Paradee's English front end is Python. On a preview deploy, measure the bundle size, the first answer after idle, and a normal answer. Target: speech starts within 2 s. If it misses, try Google Cloud Run or Azure for Students. Do not run it in the student's browser unless it is measured on a real budget phone with the 3D running.
- [ ] **Step 3:** `voiceConfig.ts` exports `GIBBS_VOICES` (a list; today only `am_puck`) and `DEFAULT_VOICE`. `ttsProvider.ts` exports `synthesizeGibbsVoice(spoken, voice, signal)`, the only code that calls the service. The route and the generator both use it. Delete both fallback lists; a failure returns the existing 503, which already falls back to captions.
- [ ] **Step 4:** Store `voiceId` (`provider/model/voice`) on each manifest entry and include it in the text hash and in the route's cache key, so changing the voice marks every old recording as stale.
- [ ] Keep recordings in one folder and one manifest per voice (`public/audio/am_puck/…`, `overview-audio-manifest.am_puck.json`), because each voice has its own clip lengths and caption times. Save compressed speech (MP3, about 48 kbps) instead of WAV: at the measured speed the 105 clips run about 27 minutes, or about 52 MB as WAV against about 10 MB. Check that the offline cache and `validate:offline` accept the new file type.
- [ ] **Step 5:** Add a check: every recorded entry in every manifest has the same `voiceId`, equal to the default voice. Run it. Expected: FAIL until everything is re-recorded.
- [ ] **Before recording, take the tags out of the old narration too.** 32 of the 65 existing clips say one: plant 10 of 12, R-100 chapters 11 of 19, T-101 chapters 9 of 22, E-100 chapters 2 of 12 (then check the P-100 and V-102 chapters, which have no recordings). Edit the words, not the audio step, so captions and voice agree. Add the plant and chapter scripts to the spoken-tag check, and the names rule to the plant's Gibbs prompt.
- [ ] **Step 6:** Re-record all 105 clips (65 existing plus 40 new, about 18,300 characters) in one batch. Run the check again. Expected: pass.
- [ ] **Step 7:** Commit: `feat(voice): one Gibbs voice for every recording and live answer`.

### Task 7: Ship PR 4

- [ ] **Step 1:** Confirm every overview step has a recording: `npm run validate:overviews` prints no caption-only warnings.
- [ ] **Step 2:** Run the full validator list from `AGENTS.md` section 4, plus `validate:overviews`, `npx eslint` on changed files, and a production build.
- [ ] **Step 3:** Ask the live free model 10 questions per lab and report the results (advisory): "tell me about this" must use Show tools only; "what if…" must offer first.
- [ ] **Step 4:** Update `AGENTS.md` (map, verification list, status). Add step 5, "Write its overview", to `docs/adding-a-machine-block.md`: copy `src/data/pump/overview.ts`, add one line to `labOverviews.ts`, run `validate:overviews`.
- [ ] **Step 5:** Open the PR once Michael says so.

---

# PR 5 — E-100, P-100, V-102

### Task 8: E-100 live

**Files:** Modify `src/components/heatExchanger/HeatExchangerLabArena.tsx`, `src/lib/heatExchanger/gibbs.ts`.

This arena has the same shape and names as R-100's. Differences: no dynamic mode; `buildHxGibbsSystemPrompt`, `executeHxToolCall`; part ids from `buildHeatExchangerSpatialTargets({ baffleCount, tubePasses })` using the request's input. `resultTo…3d` names stay as they are.

- [ ] **Step 1:** Add the source-order test from Task 5 for `heatExchanger/gibbs.ts`. Run it. Expected: FAIL.
- [ ] **Step 2:** Wire the arena and Gibbs, and soften prompt rules 2 and 3.
- [ ] **Step 3:** Run `npm run test:gibbs; npm run validate:exchanger; npm run validate:overviews; npm run typecheck`. Expected: all pass.
- [ ] **Step 4:** Browser and smoothness pass as in Task 4. Look closely at ghosted `baffles` and `bundle`: this model's ghost focus was changed.
- [ ] **Step 5:** Commit: `feat(e100): Start with Gibbs, prediction and real fault cost`.

### Task 9: P-100 and V-102 live

**Files:** Arenas are wired in the worktree through `useLabGuideQuiz`. Modify the two arenas' Gibbs parts and `src/lib/{pump,flash}/gibbs.ts`.

- [ ] **Step 1:** Add the source-order test for both files. Run it. Expected: FAIL.
- [ ] **Step 2: Arenas.** In both: first line of the Gibbs action handler is `if (handleOverviewAction(act, guide.director)) return;`; call `endOverview()` where an action changes `mode` or loads an autopsy case; compute `const walkthroughStep = walkthroughStepOf(guide.director);` before `gibbsContext` and add it to the context and its deps.
- [ ] **Step 3: Gibbs.** Add `walkthroughStep: WalkthroughStepSchema.optional()` to the context schema, `LabStageAction` to the action union, `labGibbsRules(...)` after the prompt, and the gated `executeTool`. History is `recent`; part ids come from `buildPumpSpatialTargets()` and `buildFlashSpatialTargets()`. Neither lab tells Gibbs about a paused story today, so this also fixes barge-in for their existing chapters.
- [ ] **Step 4:** Run `npm run test:gibbs; npm run validate:pump; npm run validate:flash; npm run validate:guides; npm run validate:overviews; npm run typecheck`. Expected: all pass.
- [ ] **Step 5:** Browser and smoothness pass on both. Check the existing chapters still play. In `/plant`, check the V-102 drum looks unchanged, because `FlashDrum` now honours `highlightedPartId`.
- [ ] **Step 6:** Commit: `feat(p100,v102): Start with Gibbs, prediction and real fault cost`.

### Task 10: Ship PR 5

- [ ] Repeat Task 7 for these three labs. Mark Batch 2 done in the roadmap and `AGENTS.md`.

### Task 11: Let the student choose the voice (small follow-up, after PR 5)

- [ ] Add `bm_fable` to `GIBBS_VOICES` and record the same 105 clips into its own folder and manifests. Run the voice checks for each voice.
- [ ] Add "Gibbs's voice: American / British" to the Me screen, with a short play button for each. Store it on the device; default American.
- [ ] Load only the chosen voice's manifest and clips, send the choice with every live answer, and make the offline cache keep only that voice. A missing clip shows captions; it never borrows the other voice.
- [ ] A change takes effect at the next step, never in the middle of a sentence.

---

## Risks

- **Voice.** The 40 new clips are about 10 minutes in total (2 minutes per lab) and about 19 MB in `public/audio`. Re-recording everything costs about a dollar or two at most on any shortlisted service; live answers use hosting time, so keep the per-visitor voice cap. Paradee is a small one-person project: pin the exact version and keep our own copy of the model file and its licence.
- **Offer on first visit.** The offer replaces the generic lab tour on that visit; the tour shows on a later one. If analytics show fewer missions started, revisit.
- **Label crowding at 375 px.** Three labels on a small reactor may overlap. If so, drop to two on that step; do not shrink the text.

## Seen, not in this batch

- Names in four of the five machine blocks do not match the labs: camera views (`top_head`, `hero`, `front_head`, `demister`, `nozzles`) and part ids (for example `jacket`, `psv100`, `tube_bundle`, `inlet_vane`). Only P-100 is right. Harmless now, because the live labs use their own Gibbs handlers, but Batch 3 machines use the universal one. Fix at the start of Batch 3, with a check in `validate:blocks`.
