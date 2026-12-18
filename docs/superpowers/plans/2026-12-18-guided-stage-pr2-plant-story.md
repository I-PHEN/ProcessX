# Guided stage · PR 2: "Follow one molecule", the cooling-water your-turn, recorded audio — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Start with Gibbs" on the plant tells a new 7-stop story that follows one propylene oxide molecule from the feed to the glycol product. Each stop says why its unit has to exist. After the story comes a your-turn: the student predicts three knock-on effects, cuts the cooling water, watches Gibbs walk the effects back through the same units with live numbers, then puts the water back. Every claim the narration makes has a solver assertion (check 1). Every number it speaks is a live readout written exactly as the labels write it. The recorded voice matches the words (check 3).

**Architecture:** The two scripts live in `src/data/plant/director-scripts.ts`: `PLANT_WALKTHROUGH` (the story; same export name, new id `plant_molecule_story`) and `PLANT_COOLING_FOLLOW_UP` (`plant_cooling_your_turn`, built from the old cooling-upset steps). Narration gets its numbers only through `say(key, result)`, which wraps `formatPlantReadout`, and `PLANT_LIMIT_TEXT`, which uses `formatReadoutValue`. That makes a caption and the label beside it identical ("3,120 kg/h" in both). Each step's factual claims are data in `src/lib/plant/storyClaims.ts`: a sentence plus a solver assertion. PR 3's Gibbs brief can reuse them. `src/lib/plant/walkthroughChecks.ts` replays each script as the Director engine does and runs the claims. It also proves no typed number reaches the narration. `PLANT_COOLING_CHALLENGE` replaces the feed ×1.25 flooding question. Its follow-up is a normal director script whose first step makes the cut and opens the Operate tab, which wires PR 1's `workbenchTab` rule. The your-turn sheet becomes predict → watching → reveal → put it back. Analytics and the first win fire exactly as today.

**Tech Stack:** Next.js 16.1 App Router, React 19, TypeScript, three.js with @react-three/fiber, bun for checks (`scripts/validate-*.ts`), Gemini TTS through `scripts/generate-guide-audio.ts`, Playwright for `perf:budget`.

**Design document:** `docs/superpowers/specs/2026-12-17-guided-stage-and-gibbs-design.md` § 3 (the plant story and your turn), § 6 checks 1 and 3 for the plant, § 7 build-order item 2.

## Global Constraints

- The story has exactly 7 stops, in the spec § 3 order: the job → R-100 the reaction → R-100 the heat → E-100 cool it → V-102 catch leftover PO → T-101 separate the product → your turn. One idea per stop. Every stop says why its unit must exist.
- Max 3 labels per step and one highlighted part (`MAX_STAGE_LABELS = 3`). Labels and chemicals use only PR 1's vocabulary (`PlantReadoutKey`, `PlantPartId`, `PlantChemicalTrackId`). `checkPlantStageScript` returns `[]` for every script in `PLANT_DIRECTOR_SCRIPTS`.
- Every number spoken in narration comes from `buildNarration` reading the live result through `formatReadoutValue`. Use `say(key, result)` for readouts and `PLANT_LIMIT_TEXT` for spec limits. Only equipment tags (R-100, E-100, V-102, T-101) may carry other digits. Never spell out a measured quantity in words ("two-thirds", "nine in ten", "about ten minutes").
- The narration says "propylene oxide" and "propylene glycol"/"glycol", not "PO" and "PG". The voice reads those abbreviations badly, and `toSpoken` must not learn them because that would change the CSTR lab's recorded hash. Labels keep "PO" and "PG".
- Every factual claim in the narration has a solver assertion in `src/lib/plant/storyClaims.ts`, checked by `validate:walkthrough`. A model change that makes a claim false fails the check.
- The story's stop 1 resets every unit to the baseline, and the story ends on the plant as designed. The follow-up's first step sets the whole plant to the baseline with the shared cooling water at half (R-100 `coolantFlowKgS` and E-100 `mColdKgS` × 0.5). "Put the cooling water back" returns the plant to `BASELINE_PLANT_INPUT` exactly.
- `track('walkthrough_start', { plant: 'pg' })` fires on start, as today. `track('walkthrough_complete', { plant: 'pg' })` fires once, when the main story completes (not the follow-up), as today. `recordWin('walkthrough')` and `track('first_win', { source: 'walkthrough' })` fire when the student finishes the your-turn ("Explore the plant" or Escape on the reveal), as today. Skipping at the predict step or stopping mid-story records no win, as today. No new analytics event names.
- PR 1's open note on `workbenchTab` is decided: **wire it.** A plant beat may set `workbenchTab` only together with `inputPatch` (`checkPlantStageScript` already enforces this, and now also checks the tab name). PlantArena switches to that tab on such a step. On desktop it also opens the drawer; on phones it only switches the tab, so the 3D stays in view. Only the follow-up's cut step uses it (`'operate'`, where both cooling-water sliders live).
- Audio: regenerate the plant beats with `scripts/generate-guide-audio.ts --equipment=plant` and commit the WAVs and the manifest. `validate:walkthrough`'s hash check (sha256 of `voice:toSpoken(narration)`) passes, and no step is caption-only. The generator calls Gemini with `GOOGLE_API_KEY` from `.env.local`. Only the controller runs it, never a subagent. Never print, echo, log or commit the key. Keep the 16 kHz WAVs; Opus/AAC is a follow-up.
- `toSpoken` gains three unit rules: `964 kW` becomes "964 kilowatts", `625 s` becomes "625 seconds", and `95 K` becomes "95 degrees". They must not change the spoken form of any other lab's recorded narration. A check proves no other manifest's narration matches these patterns.
- `perf:budget` is unchanged (home 273, plant 232 draw calls; `scripts/perf-budget.json` is not rewritten). Run `perf:budget` and the 375 px browser pass only after the user says yes, because they make the laptop lag. Kill orphaned Playwright or Chromium children afterwards.
- Bun validators load solver, spatial and three-dependent modules with `await import(...)`, as the existing validators do.
- Work only in the worktree `C:/Users/Michael/flowsheet-story` on branch `claude/guided-stage-pr2`, cut from `origin/main`. Don't touch the user's uncommitted files in the main checkout (`docs/feedback-sheet.md`, `package.json`, `src/app/api/feedback/route.ts`, `scripts/read-feedback.mjs`, `src/lib/server/feedbackSheet.ts`, `docs/research/`).
- On Windows, link `node_modules` into the worktree with `cmd /c mklink /J node_modules C:\Users\Michael\flowsheet\node_modules`. Before removing a worktree, delete its `.next` and run `cmd /c rmdir node_modules`.
- Do not edit `.github/workflows/*`, because the push token lacks the `workflow` scope.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Final task: run the full checks, then push and `gh pr create`. Do not merge.

## The story as the student hears it (baseline numbers, live on screen)

Numbers are what `formatReadoutValue` prints for `solvePlant(BASELINE_PLANT_INPUT)` today. In the app they are recomputed on every step.

**Follow one molecule** (`plant_molecule_story`)

1. **The job.** "This plant makes propylene glycol: 3,120 kg/h of it, from one reaction. Propylene oxide plus water gives glycol. Let's follow one propylene oxide molecule from the feed to the product, and see why each unit has to be there."
2. **R-100: the reaction.** "R-100 is where the reaction happens, and it needs time and mixing. Each drop stays about 625 s in the tank, long enough to convert 88 % of the propylene oxide. The stirrer keeps every corner alike, so the whole tank reacts at one temperature."
3. **R-100: the heat.** "The reaction gives off 964 kW of heat, nearly a megawatt. Left alone, that would heat the liquid by another 95 K. Instead, 630 kW warms the cold incoming feed and the jacket removes 335 kW, holding R-100 at 75 °C. Cold feed is part of the cooling."
4. **E-100: cool it.** "The liquid leaves R-100 at 75 °C, too hot for the next step, a vacuum drum. E-100 uses cooling water to bring it down to 52 °C, so only a small, controlled part boils off when the pressure drops in V-102."
5. **V-102: catch leftover PO.** "12 % of the propylene oxide did not react. In V-102 the pressure drops to a vacuum and the lightest material boils off: 3.3 % of the liquid, mostly methanol from the feed, carrying 27 % of the leftover propylene oxide. A cheap first cut before the column."
6. **T-101: separate the product.** "T-101 finishes the job. Light material, the methanol and the last propylene oxide, rises and leaves the top at 91 % purity. Glycol and water fall to the bottom, and that bottom stream is the product: 3,120 kg/h of propylene glycol."
7. **Your turn.** "Every unit is linked, and two of them share one cooling water supply: the R-100 jacket, removing 335 kW, and E-100. Your turn. If that water is cut to half, what happens downstream? Make your predictions before you look."

**Your turn** (sheet): "The cooling water is cut to half. What happens downstream?" The student answers yes or no to each of: *R-100 runs hotter* · *More vapour leaves V-102* · *T-101's top product goes off spec*. Then they press "Lock in and cut the water".

**Your turn: half the cooling water** (`plant_cooling_your_turn`, follow-up)

1. **R-100 runs hotter.** "You cut the cooling water to half. R-100 feels it first: less heat leaves through the jacket, so the reactor climbs from 75 °C to 83 °C, past its 82 °C limit. Hotter means faster, so it now releases 1,020 kW."
2. **E-100 cannot keep up.** "E-100 now gets hotter liquid and half the water. Its outlet rises from 52 °C to 64 °C, above its 55 °C target."
3. **V-102 boils off more.** "That hotter liquid boils harder in V-102. Vapour goes from 3.3 % to 5.5 % of the feed, and it now carries 41 % of the leftover propylene oxide, with more methanol too."
4. **T-101 goes off spec.** "So less light material reaches T-101, but the column still draws the same share off the top. Water fills the gap: top purity falls from 91 % to 86 %, below the 88 % specification."
5. **Put it back.** "One supply, three units off target: the reactor, the cooler and the column. Now put the cooling water back and watch the plant recover."

The sheet then shows each prediction against what happened (for example "R-100 runs hotter: Yes, 75 °C → 83 °C. You said yes."). Next comes "Put the cooling water back", then "R-100 is back at 75 °C and the column's top product at 91 %", then "Explore the plant".

## Decisions taken in this plan

- **Spec claim corrected.** Spec § 6 gives "E-100 outlet is below V-102's feed bubble point" as an example claim. At the drum's pressure that is false: the outlet is 52 °C and the bubble point at 0.15 bar is 36 °C, which is exactly why V-102 flashes. The plan asserts the true pair instead. At line pressure (S-3, about 1.98 bar) the liquid is below its bubble pressure (0.31 bar at 52 °C), so it stays liquid in the pipe. At V-102's vacuum it is above its bubble point, so part of it boils, and that part stays under 5 mol %.
- **Spec narration adjusted to what the model covers.** There is no "acid catalyst" (the model has no catalyst). V-102's vapour is mostly methanol (61 mol %), with 9.5 % PO, and carries 27 % of the leftover PO, so the narration says that rather than "orange vapour of leftover PO". "About ten minutes" and "nine in ten" become live readouts (625 s, 88 %).
- **workbenchTab: wired**, as stated in Global Constraints.
- **"The cooling-water control glows" (stop 7)** cannot glow at the overview camera, because PR 1 highlights a part only on the unit in focus. Stop 7 instead pins live labels on the R-100 jacket and E-100. The follow-up's cut step then opens the Operate tab, where both cooling-water sliders sit.
- **All three predictions come true** at half cooling. A counterintuitive fourth would be "less glycol is made": in fact it rises from 3,120 to 3,310 kg/h because the hotter reactor converts more. It is left out to keep the spec's three.
- The particle shader warm-up and the width-bucket snapshot are included as optional Task 7. Skip them if they don't drop in cleanly.

## Out of scope (later PRs)

- Gibbs's persona, plant brief, tiered tools, status line, model order and `GIBBS_MODEL_TIER` (PR 3). The claims module is shaped so PR 3 can read it.
- Lab overviews (PR 4/5).
- Opus/AAC audio. Keep 16 kHz mono WAV.
- Spec 2.2 for the five labs and for student clicks (tank tap) are unchanged here.

## File map

| File | Status | Responsibility |
|---|---|---|
| `src/lib/arena/stageReadouts.ts` | modify | `'K'` readout unit (temperature differences) |
| `src/lib/plant/stageReadouts.ts` | modify | Readouts `r100.poLeftPct` and `r100.adiabaticRiseK` |
| `src/lib/audio/spoken.ts` | modify | Speak `kW`, `s` and `K` after a number in words |
| `src/lib/plant/storyClaims.ts` | new | `StoryClaim`, `PLANT_STORY_CLAIMS`, `PLANT_YOUR_TURN_CLAIMS`: each step's claims beside solver assertions |
| `src/lib/plant/walkthroughChecks.ts` | rewrite | Replay (`walkthroughStates`), `checkScriptClaims`, `narrationNumberProblems`, `checkPlantStory`, `checkPlantYourTurn` |
| `src/data/plant/director-scripts.ts` | rewrite | `coolingWaterAt`, `say`, `PLANT_LIMIT_TEXT`, the story, the follow-up, `PLANT_COOLING_CHALLENGE`, `scoreYourTurn`; old feed ×1.25 question removed |
| `src/lib/plant/stageChecks.ts` | modify | `PLANT_SCRIPT_TABS`; a script may open only a real workbench tab |
| `src/components/plant/YourTurnSheet.tsx` | rewrite | Predict three yes/no calls → (hidden while the follow-up plays) → reveal → put the water back → explore |
| `src/components/plant/PlantArena.tsx` | modify | `workbenchTab` on control-change steps; your-turn phases; follow-up playback; same analytics and first win |
| `scripts/validate-walkthrough.ts` | rewrite | Check 1 (claims, live numbers), check 3 (hash, no stale entries, no orphan WAVs), spoken units, your-turn, page wiring |
| `scripts/validate-stage.ts` | modify | New first-beat id, both scripts, tab-name check, `K` formatter, optional Task 7 checks |
| `scripts/poison-test.ts` | modify | The plant poison group uses the new checks |
| `scripts/generate-guide-audio.ts` | modify | Plant target records every script in `PLANT_DIRECTOR_SCRIPTS` |
| `src/data/plant/guide-audio-manifest.json` | regenerate | 12 entries (7 story + 5 follow-up) |
| `public/audio/guide-plant/plant_molecule_story/*.wav`, `public/audio/guide-plant/plant_cooling_your_turn/*.wav` | new | Recorded voice |
| `public/audio/guide-plant/plant_cooling_story/` | delete | The old story's six WAVs |
| `src/lib/three/chemicalParticles.ts`, `src/components/three/ChemicalParticles.tsx` | modify (optional, Task 7) | `particleWidthBucket`; shader warm-up at mount |

---

### Task 0: Worktree

**Files:** none

- [ ] **Step 1: Create the worktree from `main` and link `node_modules`**

```bash
cd C:/Users/Michael/flowsheet
git fetch origin
git worktree add ../flowsheet-story -b claude/guided-stage-pr2 origin/main
cd ../flowsheet-story
cmd /c mklink /J node_modules C:\\Users\\Michael\\flowsheet\\node_modules
```

- [ ] **Step 2: Confirm a clean baseline**

Run: `cd C:/Users/Michael/flowsheet-story && npm run typecheck && npm run validate:walkthrough && npm run validate:stage`
Expected: all pass. Every later command runs in `C:/Users/Michael/flowsheet-story`.

---

### Task 1: Readouts and spoken units the story needs

**Files:**
- Modify: `src/lib/arena/stageReadouts.ts`
- Modify: `src/lib/plant/stageReadouts.ts` (`PLANT_READOUTS`)
- Modify: `src/lib/audio/spoken.ts` (unit block in step 3 of `toSpoken`)
- Test: `scripts/validate-walkthrough.ts`, `scripts/validate-stage.ts`

**Interfaces:**
- Produces:
  - `ReadoutUnit` gains `'K'`: `formatReadoutValue(95.36, 'K') === '95 K'`.
  - `PlantReadoutKey` gains `'r100.poLeftPct'` (label "PO unreacted", `fraction_pct`, `1 − conversion`) and `'r100.adiabaticRiseK'` (label "Rise if uncooled", `K`).
  - `toSpoken`: `/(\d)\s*kW\b/` → "kilowatts", `/(\d) s\b/` → "seconds", `/(\d) K\b/` → "degrees".

- [ ] **Step 1: Write the failing checks**

In `scripts/validate-stage.ts`, insert this check directly after the check named `'temperatures to the degree, power, flow and time to three figures'`:

```ts
await check('temperature differences in kelvin, to the degree', () => {
  assert.equal(formatReadoutValue(95.36, 'K'), '95 K');
});
```

In `scripts/validate-walkthrough.ts`, insert this block directly before the line `const { PLANT_WALKTHROUGH, PLANT_YOUR_TURN, answerYourTurn } = await import('../src/data/plant/director-scripts');`:

```ts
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
```

- [ ] **Step 2: Run the checks to verify they fail**

Run: `npm run validate:stage`
Expected: FAIL at "temperature differences in kelvin" (`95.4 K` style output or `undefined` suffix).
Run: `npm run validate:walkthrough`
Expected: FAIL at "kilowatts, seconds and kelvin…" (`964 kW` is not expanded).

- [ ] **Step 3: Implement**

In `src/lib/arena/stageReadouts.ts`:

```ts
export type ReadoutUnit = 'fraction_pct' | 'pct' | 'degC' | 'K' | 'kW' | 'kg_h' | 's' | 'bar';
```

```ts
const SUFFIX: Record<ReadoutUnit, string> = {
  fraction_pct: '%',
  pct: '%',
  degC: '°C',
  K: 'K',
  kW: 'kW',
  kg_h: 'kg/h',
  s: 's',
  bar: 'bar',
};
```

and in `formatReadoutValue` replace `else if (unit === 'degC') num = v.toFixed(0);` with:

```ts
  else if (unit === 'degC' || unit === 'K') num = v.toFixed(0);
```

In `src/lib/plant/stageReadouts.ts`, add two entries to `PLANT_READOUTS` directly after `'r100.conversion'`:

```ts
  'r100.poLeftPct': { label: 'PO unreacted', unit: 'fraction_pct', read: (r) => 1 - r.r100.conversion },
  'r100.adiabaticRiseK': { label: 'Rise if uncooled', unit: 'K', read: (r) => r.r100.adiabaticTempRiseK },
```

In `src/lib/audio/spoken.ts`, in block "3. ProcessX chemical formulas…", insert directly after `.replace(/\u00B0\s*F\b/g, ' degrees Fahrenheit')`:

```ts
    // Story units after a number (the plant walkthrough): no other lab's narration uses these forms.
    .replace(/(\d)\s*kW\b/g, '$1 kilowatts')
    .replace(/(\d) s\b/g, '$1 seconds')
    .replace(/(\d) K\b/g, '$1 degrees')
```

- [ ] **Step 4: Run the checks to verify they pass**

Run: `npm run validate:stage && npm run validate:walkthrough && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/arena/stageReadouts.ts src/lib/plant/stageReadouts.ts src/lib/audio/spoken.ts scripts/validate-stage.ts scripts/validate-walkthrough.ts
git commit -m "$(cat <<'EOF'
Stage readouts for the new plant story; speak kW, s and K in words

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: "Follow one molecule": the seven stops, their claims and check 1

**Files:**
- Create: `src/lib/plant/storyClaims.ts`
- Rewrite: `src/lib/plant/walkthroughChecks.ts`
- Modify: `src/data/plant/director-scripts.ts` (everything above `export type YourTurnChoice`; the old your-turn block below stays until Task 5)
- Modify: `scripts/validate-walkthrough.ts`, `scripts/validate-stage.ts`, `scripts/poison-test.ts`, `scripts/generate-guide-audio.ts`
- Regenerate (no network): `src/data/plant/guide-audio-manifest.json`

**Interfaces:**
- Consumes: `formatPlantReadout`, `PlantReadoutKey`, `PLANT_READOUTS` (`src/lib/plant/stageReadouts.ts`); `formatReadoutValue` (`src/lib/arena/stageReadouts.ts`); the new readouts from Task 1.
- Produces:
  - `coolingWaterAt(fraction: number): Partial<PlantInput>`: the whole plant at baseline, with R-100 `coolantFlowKgS` and E-100 `mColdKgS` × `fraction`.
  - `baselineResult(): PlantResult`
  - `say(key: PlantReadoutKey, r: PlantResult): string`
  - `PLANT_LIMIT_TEXT: { r100MaxTempC: string; e100MaxOutletTempC: string; t101MinXd: string }`
  - `PLANT_WALKTHROUGH: PlantDirectorScript` with id `plant_molecule_story`, beat ids `stop_01_job` … `stop_07_your_turn`, and audio keys `plant_molecule_story/<beat id>`.
  - `PLANT_DIRECTOR_SCRIPTS: PlantDirectorScript[]` (`[PLANT_WALKTHROUGH]` here; Task 3 appends).
  - `interface ClaimContext { result: PlantResult; base: PlantResult; input: PlantInput }`
  - `interface StoryClaim { says: string; holds: (c: ClaimContext) => boolean; shows: (c: ClaimContext) => string }`
  - `PLANT_STORY_CLAIMS: Readonly<Record<string, readonly StoryClaim[]>>` keyed by beat id.
  - `walkthroughStates(script, base?)`, `perturbedPlantInput()` (unchanged signatures)
  - `checkScriptClaims(script, claims, start?): string[]`
  - `narrationNumberProblems(script, start?): string[]`
  - `checkPlantStory(script?: PlantDirectorScript): string[]`

- [ ] **Step 1: Write the failing checks**

Replace everything in `scripts/validate-walkthrough.ts` from the line `const { PLANT_WALKTHROUGH, PLANT_YOUR_TURN, answerYourTurn } = await import('../src/data/plant/director-scripts');` down to (not including) the line `const { buildPlantGibbsSystemPrompt, PlantGibbsUiContextSchema } = await import('../src/lib/plant/gibbs');` with:

```ts
const { PLANT_WALKTHROUGH, PLANT_DIRECTOR_SCRIPTS, PLANT_YOUR_TURN, answerYourTurn, say } = await import(
  '../src/data/plant/director-scripts'
);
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
// The old feed ×1.25 question stays checked until Task 5 replaces it.
await check('your turn has one clear answer, computed by the solver', () => {
  const before = solvePlant(BASELINE_PLANT_INPUT);
  const after = solvePlant(PLANT_YOUR_TURN.apply(structuredClone(BASELINE_PLANT_INPUT)));
  assert.equal(answerYourTurn(PLANT_YOUR_TURN, before, after), 'up');
});
```

Then replace the whole `console.log('\nRecorded voice');` section to the end of that `{ … }` warning block (everything before the final `console.log(\`\n${passed} walkthrough checks passed.\`);`) with:

```ts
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
{
  // Caption-only is allowed (a Gemini quota day must not break the build), but never silently.
  const manifest = readManifest();
  const steps = allSteps();
  const silent = steps.filter((s) => !manifest.beats[s.key]?.audioUrl).map((s) => s.key);
  if (silent.length > 0) {
    console.warn(`  ⚠ ${silent.length} of ${steps.length} walkthrough steps have captions only (${silent.join(', ')}): run npm run generate:plant-audio`);
  }
}
```

In `scripts/validate-stage.ts`:
- In `'a broken script is caught, with the step named'`, change `/beat_01_overview: unknown readout "r100.nope"/` to `/stop_01_job: unknown readout "r100.nope"/`.
- Replace the whole check `'the cooling story now shows labels and chemicals'` with:

```ts
await check('every stop of the story shows labels or chemicals, never more than three labels', () => {
  for (const b of PLANT_WALKTHROUGH.beats) {
    assert.ok((b.labels ?? []).length > 0 || (b.chemicals?.streams ?? []).length > 0, `${b.id} shows nothing`);
    assert.ok((b.labels ?? []).length <= 3, b.id);
  }
});
```

- [ ] **Step 2: Run the checks to verify they fail**

Run: `npm run validate:walkthrough`
Expected: FAIL with an import error (`walkthroughChecks` has no export `checkPlantStory`, or `storyClaims` is missing).

- [ ] **Step 3: Create `src/lib/plant/storyClaims.ts`**

```ts
/**
 * Check 1 for the plant: every factual claim the walkthrough's narration makes, beside the solver
 * assertion that keeps it true. Keyed by step id. validate:walkthrough runs them on the replayed
 * script; PR 3's Gibbs brief reads the same sentences, so the story and Gibbs cannot disagree.
 * A model change that falsifies a claim fails the check: change the words, not the assertion.
 */
import { BASELINE_PLANT_INPUT as B, PLANT_MW, PLANT_SPEC, type PlantInput, type PlantResult } from './schema';

export interface ClaimContext {
  /** The plant at this step, as the engine solves it. */
  result: PlantResult;
  /** The plant as designed. */
  base: PlantResult;
  /** The running input at this step. */
  input: PlantInput;
}

export interface StoryClaim {
  /** What the narration says, in plain words. */
  says: string;
  holds: (c: ClaimContext) => boolean;
  /** The numbers behind the verdict, for the failure message. */
  shows: (c: ClaimContext) => string;
}

type Drum = NonNullable<PlantResult['v102']>;
const drum = (r: PlantResult): Drum | null => r.v102 ?? null;
const unreacted = (r: PlantResult) => 1 - r.r100.conversion;
const lightTop = (r: PlantResult) => r.streams.s4.moleFrac.po + r.streams.s4.moleFrac.meoh;
const pgToBottoms = (r: PlantResult) =>
  r.streams.s5.speciesKmolH.pg / Math.max(1e-12, r.streams.s5.speciesKmolH.pg + r.streams.s4.speciesKmolH.pg);
const n = (v: number | undefined, d = 2) => (v === undefined ? 'n/a' : v.toFixed(d));

const UNREACTED_ONE_IN_SIX_TO_TEN: StoryClaim = {
  says: 'Between one in six and one in ten propylene oxide molecules leave R-100 unreacted',
  holds: ({ result }) => unreacted(result) >= 1 / 10 && unreacted(result) <= 1 / 6,
  shows: ({ result }) => `unreacted fraction ${n(unreacted(result), 3)}`,
};

export const PLANT_STORY_CLAIMS: Readonly<Record<string, readonly StoryClaim[]>> = {
  stop_01_job: [
    {
      says: 'The feed carries no glycol; all of it is made here',
      holds: ({ result }) => result.streams.s1.moleFrac.pg === 0 && result.pgProdKgH > 0,
      shows: ({ result }) => `S-1 glycol ${n(result.streams.s1.moleFrac.pg, 4)}, product ${n(result.pgProdKgH, 0)} kg/h`,
    },
  ],
  stop_02_r100: [
    UNREACTED_ONE_IN_SIX_TO_TEN,
    {
      says: 'The stirred tank is the same in every corner (hot spot under 1 K)',
      holds: ({ result }) => result.r100.mixing.hotspotDeltaC < 1 && result.r100.mixing.effectiveMixFrac >= 0.95,
      shows: ({ result }) => `hot spot ${n(result.r100.mixing.hotspotDeltaC, 3)} K, mixing ${n(result.r100.mixing.effectiveMixFrac)}`,
    },
  ],
  stop_03_heat: [
    {
      says: 'The reaction releases nearly a megawatt (800 to 1,000 kW)',
      holds: ({ result }) => result.r100.qGenKW >= 800 && result.r100.qGenKW < 1000,
      shows: ({ result }) => `${n(result.r100.qGenKW, 0)} kW`,
    },
    {
      says: 'Left alone it would heat the liquid by more than 80 K',
      holds: ({ result }) => result.r100.adiabaticTempRiseK > 80,
      shows: ({ result }) => `adiabatic rise ${n(result.r100.adiabaticTempRiseK, 1)} K`,
    },
    {
      says: 'Warming the cold feed takes the larger share of the heat; the jacket takes the rest',
      holds: ({ result }) => result.r100.qSensibleFeedKW > result.r100.qJacketKW,
      shows: ({ result }) => `feed ${n(result.r100.qSensibleFeedKW, 0)} kW, jacket ${n(result.r100.qJacketKW, 0)} kW`,
    },
    {
      says: 'Feed and jacket together carry all the heat away (within 2 %)',
      holds: ({ result: { r100: q } }) =>
        Math.abs(q.qGenKW + q.qShaftKW - q.qSensibleFeedKW - q.qJacketKW) <= 0.02 * q.qGenKW,
      shows: ({ result: { r100: q } }) =>
        `released ${n(q.qGenKW, 0)} + shaft ${n(q.qShaftKW, 1)} vs feed ${n(q.qSensibleFeedKW, 0)} + jacket ${n(q.qJacketKW, 0)} kW`,
    },
    {
      says: 'The feed comes in at least 30 K colder than the reactor',
      holds: ({ result }) => result.r100.inputs.feedTempC < result.r100.tempC - 30,
      shows: ({ result }) => `feed ${n(result.r100.inputs.feedTempC, 1)} °C, reactor ${n(result.r100.tempC, 1)} °C`,
    },
  ],
  stop_04_e100: [
    {
      says: "E-100 takes R-100's outlet",
      holds: ({ result }) => Math.abs(result.e100.tHotInC - result.r100.tempC) < 0.01,
      shows: ({ result }) => `E-100 in ${n(result.e100.tHotInC)} °C, R-100 ${n(result.r100.tempC)} °C`,
    },
    {
      says: `E-100 brings it under its ${PLANT_SPEC.e100MaxOutletTempC} °C limit`,
      holds: ({ result }) => result.e100.tHotOutC <= PLANT_SPEC.e100MaxOutletTempC,
      shows: ({ result }) => `outlet ${n(result.e100.tHotOutC, 1)} °C`,
    },
    {
      says: 'It stays liquid in the pipe: below its bubble point at line pressure',
      holds: ({ result }) => {
        const d = drum(result);
        return !!d && d.feedBubblePressureBar < result.streams.s3.pressureBar;
      },
      shows: ({ result }) =>
        `bubble pressure ${n(drum(result)?.feedBubblePressureBar, 3)} bar, S-3 at ${n(result.streams.s3.pressureBar, 3)} bar`,
    },
    {
      says: "At V-102's vacuum it is above its bubble point, so part of it boils",
      holds: ({ result }) => {
        const d = drum(result);
        return !!d && result.e100.tHotOutC > d.feedBubbleAtDrumC;
      },
      shows: ({ result }) => `outlet ${n(result.e100.tHotOutC, 1)} °C, bubble point at the drum ${n(drum(result)?.feedBubbleAtDrumC, 1)} °C`,
    },
    {
      says: 'Only a small part boils off (under 5 mol %)',
      holds: ({ result }) => {
        const d = drum(result);
        return !!d && d.vapourMolPct < 5;
      },
      shows: ({ result }) => `vapour ${n(drum(result)?.vapourMolPct)} mol %`,
    },
  ],
  stop_05_v102: [
    UNREACTED_ONE_IN_SIX_TO_TEN,
    {
      says: 'V-102 runs under vacuum (below 0.5 bar)',
      holds: ({ result }) => {
        const d = drum(result);
        return !!d && d.actualPressureBar < 0.5;
      },
      shows: ({ result }) => `${n(drum(result)?.actualPressureBar, 3)} bar`,
    },
    {
      says: 'The vapour is mostly methanol',
      holds: ({ result }) => {
        const d = drum(result);
        return !!d && d.core.y.meoh > 0.5;
      },
      shows: ({ result }) => `methanol ${n(drum(result)?.core.y.meoh, 3)} of the vapour`,
    },
    {
      says: 'The methanol came in with the feed',
      holds: ({ result }) => result.streams.s1.moleFrac.meoh > 0.1,
      shows: ({ result }) => `S-1 methanol ${n(result.streams.s1.moleFrac.meoh, 3)}`,
    },
    {
      says: 'Propylene oxide is light: far richer in the vapour than in the liquid',
      holds: ({ result }) => {
        const d = drum(result);
        return !!d && d.core.y.po > 5 * d.core.x.po;
      },
      shows: ({ result }) => `vapour ${n(drum(result)?.core.y.po, 4)}, liquid ${n(drum(result)?.core.x.po, 4)}`,
    },
    {
      says: 'A real first cut: V-102 takes 15 to 50 % of the leftover propylene oxide',
      holds: ({ result }) => {
        const d = drum(result);
        return !!d && d.poRecoveryPct >= 15 && d.poRecoveryPct <= 50;
      },
      shows: ({ result }) => `${n(drum(result)?.poRecoveryPct, 1)} %`,
    },
  ],
  stop_06_t101: [
    {
      says: 'The top product is in spec',
      holds: ({ result }) => result.t101.xD >= PLANT_SPEC.t101MinXd,
      shows: ({ result }) => `top purity ${n(result.t101.xD, 3)}`,
    },
    {
      says: 'The top is the light material: methanol and propylene oxide',
      holds: ({ result }) => lightTop(result) >= 0.9,
      shows: ({ result }) => `S-4 methanol + propylene oxide ${n(lightTop(result), 3)}`,
    },
    {
      says: 'The bottoms carry the glycol (over 99 %)',
      holds: ({ result }) => pgToBottoms(result) >= 0.99,
      shows: ({ result }) => `${n(pgToBottoms(result) * 100, 2)} % of the glycol leaves at the bottom`,
    },
    {
      says: 'The product is the glycol in the bottoms',
      holds: ({ result }) =>
        Math.abs(result.streams.s5.speciesKmolH.pg * PLANT_MW.pg - result.pgProdKgH) <= 0.01 * result.pgProdKgH,
      shows: ({ result }) =>
        `S-5 glycol ${n(result.streams.s5.speciesKmolH.pg * PLANT_MW.pg, 0)} kg/h, product ${n(result.pgProdKgH, 0)} kg/h`,
    },
  ],
  stop_07_your_turn: [
    {
      says: 'The plant is in spec before the student acts',
      holds: ({ result }) => result.overallStatus === 'in_spec',
      shows: ({ result }) => `status ${result.overallStatus}`,
    },
    {
      says: 'The R-100 jacket and E-100 both use cooling water',
      holds: ({ input }) => input.r100.coolantFlowKgS === B.r100.coolantFlowKgS && input.e100.mColdKgS === B.e100.mColdKgS,
      shows: ({ input }) => `jacket ${input.r100.coolantFlowKgS} kg/s, E-100 ${input.e100.mColdKgS} kg/s`,
    },
  ],
};
```

- [ ] **Step 4: Rewrite `src/lib/plant/walkthroughChecks.ts`**

```ts
/**
 * Is the plant walkthrough still true? Replays each script exactly as the Director engine does,
 * tests every claim its narration makes (storyClaims.ts) against the solver, and proves every
 * number it speaks is a live readout written like the labels. Returns the problems found; empty
 * means the story holds. Used by validate:walkthrough and the poison test.
 */
import { PLANT_LIMIT_TEXT, PLANT_WALKTHROUGH, baselineResult, type PlantDirectorScript } from '@/data/plant/director-scripts';
import { BASELINE_PLANT_INPUT, type PlantInput, type PlantResult } from './schema';
import { solvePlant } from './solver';
import { PLANT_READOUTS, formatPlantReadout, type PlantReadoutKey } from './stageReadouts';
import { PLANT_STORY_CLAIMS, type StoryClaim } from './storyClaims';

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

/** A plant a student has meddled with: every unit away from its design point. */
export function perturbedPlantInput(): PlantInput {
  const p = structuredClone(BASELINE_PLANT_INPUT);
  p.r100.feedFlowM3s *= 0.6;
  p.e100.mColdKgS *= 0.7;
  p.t101.boilupKmolH *= 1.2;
  if (p.v102) p.v102.drumPressureBar += 0.1;
  return p;
}

const sameInput = (a: PlantInput, b: PlantInput) => JSON.stringify(a) === JSON.stringify(b);

/** Runs every listed claim on the step it belongs to. Every step must list at least one. */
export function checkScriptClaims(
  script: PlantDirectorScript,
  claims: Readonly<Record<string, readonly StoryClaim[]>>,
  start: PlantInput = BASELINE_PLANT_INPUT,
): string[] {
  const problems: string[] = [];
  const base = baselineResult();
  const ids = new Set(script.beats.map((b) => b.id));
  for (const id of Object.keys(claims)) {
    if (!ids.has(id)) problems.push(`${script.id}: claims listed for a step that does not exist (${id})`);
  }
  for (const s of walkthroughStates(script, start)) {
    const list = claims[s.beatId] ?? [];
    if (list.length === 0) problems.push(`${script.id}/${s.beatId}: no claims listed`);
    for (const c of list) {
      const ctx = { result: s.result, base, input: s.input };
      if (!c.holds(ctx)) problems.push(`${script.id}/${s.beatId}: "${c.says}" is false (${c.shows(ctx)})`);
    }
  }
  return problems;
}

/** Equipment tags carry digits that are names, not numbers. */
const TAG = /\b[A-Z]{1,3}-\d{3}\b/g;

/**
 * Every digit spoken must belong to a live readout of this step or of the plant as designed, or
 * to a spec limit, each written by the label formatter. Anything else is a typed number.
 */
export function narrationNumberProblems(script: PlantDirectorScript, start: PlantInput = BASELINE_PLANT_INPUT): string[] {
  const problems: string[] = [];
  const base = baselineResult();
  const keys = Object.keys(PLANT_READOUTS) as PlantReadoutKey[];
  for (const s of walkthroughStates(script, start)) {
    const allowed = [
      ...keys.map((k) => formatPlantReadout(k, s.result).text),
      ...keys.map((k) => formatPlantReadout(k, base).text),
      ...Object.values(PLANT_LIMIT_TEXT),
    ]
      .filter((t) => /\d/.test(t))
      .sort((a, b) => b.length - a.length);
    let rest = s.narration.replace(TAG, ' ');
    for (const t of allowed) rest = rest.split(t).join(' ');
    const stray = rest.match(/\d[\d,.]*/g);
    if (stray) problems.push(`${script.id}/${s.beatId}: typed number(s) ${stray.join(', ')}; speak live readouts only`);
  }
  return problems;
}

/** Check 1 for "Follow one molecule". */
export function checkPlantStory(script: PlantDirectorScript = PLANT_WALKTHROUGH): string[] {
  const problems = [...checkScriptClaims(script, PLANT_STORY_CLAIMS), ...narrationNumberProblems(script)];
  // Stop 1 resets every unit, so the story is the same whatever the student changed first.
  const first = walkthroughStates(script, perturbedPlantInput())[0];
  if (first) {
    for (const unit of ['r100', 'e100', 't101', 'v102'] as const) {
      if (JSON.stringify(first.input[unit]) !== JSON.stringify(BASELINE_PLANT_INPUT[unit])) {
        problems.push(`stop 1 does not reset ${unit} to baseline`);
      }
    }
  }
  // The your-turn starts where the story leaves the plant: as designed.
  const last = walkthroughStates(script).at(-1);
  if (last && !sameInput(last.input, BASELINE_PLANT_INPUT)) problems.push('the story does not end on the plant as designed');
  return problems;
}
```

- [ ] **Step 5: Replace the story in `src/data/plant/director-scripts.ts`**

Replace everything from the top of the file down to (not including) `export type YourTurnChoice = 'up' | 'same' | 'down';` with:

```ts
/**
 * "Start with Gibbs" on the connected plant: Follow one molecule. Seven stops follow propylene
 * oxide from the feed to the glycol product; each says what happens at that unit and why the unit
 * has to exist. Every number is read from the solver at that step through the label formatter
 * (`say`, `PLANT_LIMIT_TEXT`), never typed, so a caption and the label beside it always agree.
 * Every claim is listed beside a solver assertion in src/lib/plant/storyClaims.ts.
 *
 * Running input follows the engine and the audio generator: start from the student's input, shallow
 * merge each beat's inputPatch. Stop 1 therefore resets every unit to the baseline, so the story is
 * the same for everyone whatever they changed before.
 */
import type { DirectorBeat, DirectorScript } from '@/lib/arena/directorTypes';
import { formatReadoutValue } from '@/lib/arena/stageReadouts';
import type { PlantPartId } from '@/lib/plant/stageAnchors';
import type { PlantChemicalTrackId } from '@/lib/plant/stageChemicals';
import { formatPlantReadout, type PlantReadoutKey } from '@/lib/plant/stageReadouts';
import { BASELINE_PLANT_INPUT as B, PLANT_SPEC, type PlantInput, type PlantResult } from '@/lib/plant/schema';
import { solvePlant } from '@/lib/plant/solver';

/** What a plant script may put on stage; check 2 (validate:stage) proves each name exists. */
export interface PlantStageVocabulary {
  readout: PlantReadoutKey;
  part: PlantPartId;
  stream: PlantChemicalTrackId;
}

export type PlantDirectorBeat = DirectorBeat<PlantInput, PlantResult, PlantStageVocabulary>;
export type PlantDirectorScript = DirectorScript<PlantInput, PlantResult, PlantStageVocabulary>;

/**
 * The whole plant as designed, with the shared cooling-water supply (R-100's jacket and E-100) at
 * a fraction of its normal flow. At 1 it is the baseline exactly.
 */
export function coolingWaterAt(fraction: number): Partial<PlantInput> {
  return {
    r100: { ...B.r100, coolantFlowKgS: B.r100.coolantFlowKgS * fraction },
    e100: { ...B.e100, mColdKgS: B.e100.mColdKgS * fraction },
    t101: { ...B.t101 },
    v102: B.v102 ? { ...B.v102 } : undefined,
  };
}

let baseResult: PlantResult | null = null;
/** The plant as designed, solved once. */
export function baselineResult(): PlantResult {
  baseResult ??= solvePlant(B);
  return baseResult;
}

/** A live number, written exactly as its label writes it. The only way a number enters narration. */
export function say(key: PlantReadoutKey, r: PlantResult): string {
  return formatPlantReadout(key, r).text;
}

/** The spec limits the story names, written by the same formatter as the labels. */
export const PLANT_LIMIT_TEXT = {
  r100MaxTempC: formatReadoutValue(PLANT_SPEC.r100MaxTempC, 'degC'),
  e100MaxOutletTempC: formatReadoutValue(PLANT_SPEC.e100MaxOutletTempC, 'degC'),
  t101MinXd: formatReadoutValue(PLANT_SPEC.t101MinXd, 'fraction_pct'),
} as const;

const STORY = 'plant_molecule_story';

export const PLANT_WALKTHROUGH: PlantDirectorScript = {
  id: STORY,
  title: 'Follow one molecule',
  source: 'guide',
  beats: [
    {
      id: 'stop_01_job',
      title: 'The job',
      audioKey: `${STORY}/stop_01_job`,
      cameraPreset: 'overview',
      colorMode: 'temperature',
      labels: [{ at: 't101', readout: 't101.pgKgH' }],
      chemicals: { streams: ['s1', 'r100', 's2', 's3', 'v102_liquid', 's7', 't101_bottom'] },
      inputPatch: coolingWaterAt(1),
      buildNarration: ({ result }) =>
        `This plant makes propylene glycol: ${say('t101.pgKgH', result)} of it, from one reaction. Propylene oxide plus water gives glycol. Let's follow one propylene oxide molecule from the feed to the product, and see why each unit has to be there.`,
    },
    {
      id: 'stop_02_r100',
      title: 'R-100: the reaction',
      audioKey: `${STORY}/stop_02_r100`,
      cameraPreset: 'r100',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      targetPartId: 'r100:impellers',
      labels: [
        { at: 'r100', readout: 'r100.conversion' },
        { at: 'r100:impellers', readout: 'r100.residenceTimeS' },
      ],
      chemicals: { streams: ['s1', 'r100', 's2'] },
      buildNarration: ({ result }) =>
        `R-100 is where the reaction happens, and it needs time and mixing. Each drop stays about ${say('r100.residenceTimeS', result)} in the tank, long enough to convert ${say('r100.conversion', result)} of the propylene oxide. The stirrer keeps every corner alike, so the whole tank reacts at one temperature.`,
    },
    {
      id: 'stop_03_heat',
      title: 'R-100: the heat',
      audioKey: `${STORY}/stop_03_heat`,
      cameraPreset: 'r100',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      targetPartId: 'r100:cooling_jacket',
      labels: [
        { at: 'r100', readout: 'r100.heatReleasedKW' },
        { at: 'r100:feed_diptube', readout: 'r100.feedHeatKW' },
        { at: 'r100:cooling_jacket', readout: 'r100.jacketHeatKW' },
      ],
      chemicals: { streams: ['s1', 'r100'] },
      buildNarration: ({ result }) =>
        `The reaction gives off ${say('r100.heatReleasedKW', result)} of heat, nearly a megawatt. Left alone, that would heat the liquid by another ${say('r100.adiabaticRiseK', result)}. Instead, ${say('r100.feedHeatKW', result)} warms the cold incoming feed and the jacket removes ${say('r100.jacketHeatKW', result)}, holding R-100 at ${say('r100.tempC', result)}. Cold feed is part of the cooling.`,
    },
    {
      id: 'stop_04_e100',
      title: 'E-100: cool it',
      audioKey: `${STORY}/stop_04_e100`,
      cameraPreset: 'e100',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      targetPartId: 'e100:bundle',
      labels: [
        { at: 'e100', readout: 'e100.hotInC' },
        { at: 'e100', readout: 'e100.hotOutC' },
      ],
      chemicals: { streams: ['s2', 's3'] },
      buildNarration: ({ result }) =>
        `The liquid leaves R-100 at ${say('e100.hotInC', result)}, too hot for the next step, a vacuum drum. E-100 uses cooling water to bring it down to ${say('e100.hotOutC', result)}, so only a small, controlled part boils off when the pressure drops in V-102.`,
    },
    {
      id: 'stop_05_v102',
      title: 'V-102: catch leftover PO',
      audioKey: `${STORY}/stop_05_v102`,
      cameraPreset: 'v102',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      labels: [
        { at: 'v102:inlet_device', readout: 'r100.poLeftPct' },
        { at: 'v102', readout: 'v102.vapourPct' },
        { at: 'v102:mesh_pad', readout: 'v102.poToVapourPct' },
      ],
      chemicals: { streams: ['s3', 'v102_vapour', 'v102_liquid', 's6'] },
      buildNarration: ({ result }) =>
        `${say('r100.poLeftPct', result)} of the propylene oxide did not react. In V-102 the pressure drops to a vacuum and the lightest material boils off: ${say('v102.vapourPct', result)} of the liquid, mostly methanol from the feed, carrying ${say('v102.poToVapourPct', result)} of the leftover propylene oxide. A cheap first cut before the column.`,
    },
    {
      id: 'stop_06_t101',
      title: 'T-101: separate the product',
      audioKey: `${STORY}/stop_06_t101`,
      cameraPreset: 't101',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      labels: [
        { at: 't101:condenser', readout: 't101.topPurity' },
        { at: 't101:reboiler', readout: 't101.pgKgH' },
      ],
      chemicals: { streams: ['s7', 't101_top', 't101_bottom'] },
      buildNarration: ({ result }) =>
        `T-101 finishes the job. Light material, the methanol and the last propylene oxide, rises and leaves the top at ${say('t101.topPurity', result)} purity. Glycol and water fall to the bottom, and that bottom stream is the product: ${say('t101.pgKgH', result)} of propylene glycol.`,
    },
    {
      id: 'stop_07_your_turn',
      title: 'Your turn',
      audioKey: `${STORY}/stop_07_your_turn`,
      cameraPreset: 'overview',
      colorMode: 'temperature',
      labels: [
        { at: 'r100:cooling_jacket', readout: 'r100.jacketHeatKW' },
        { at: 'e100', readout: 'e100.hotOutC' },
      ],
      buildNarration: ({ result }) =>
        `Every unit is linked, and two of them share one cooling water supply: the R-100 jacket, removing ${say('r100.jacketHeatKW', result)}, and E-100. Your turn. If that water is cut to half, what happens downstream? Make your predictions before you look.`,
    },
  ],
};

/** Every plant script, for check 2 (validate:stage), check 1 and the audio generator. */
export const PLANT_DIRECTOR_SCRIPTS: PlantDirectorScript[] = [PLANT_WALKTHROUGH];

```

(Keep the old `YourTurnChoice` / `YourTurnQuestion` / `PLANT_YOUR_TURN` / `answerYourTurn` block below it unchanged. Task 5 removes it.)

- [ ] **Step 6: Point the poison test and the audio generator at the new story**

In `scripts/poison-test.ts`, replace the whole block that starts with `// A walkthrough whose story is no longer true must be caught.` and ends with `console.log('✓ Poison caught red: a plant walkthrough whose story is no longer true');\n  }` with:

```ts
  // A walkthrough whose story is no longer true must be caught.
  {
    const { PLANT_WALKTHROUGH } = await import('../src/data/plant/director-scripts');
    const { checkPlantStory } = await import('../src/lib/plant/walkthroughChecks');
    // Poison: warm feed makes R-100 run hot and convert nearly everything; stop 2's claim is false.
    const warm = { ...PLANT_WALKTHROUGH, beats: [...PLANT_WALKTHROUGH.beats] };
    warm.beats[0] = {
      ...PLANT_WALKTHROUGH.beats[0],
      inputPatch: { ...PLANT_WALKTHROUGH.beats[0].inputPatch, r100: { ...BASELINE_PLANT_INPUT.r100, feedTempC: 35 } },
    };
    assert(checkPlantStory(warm).length > 0, 'POISON LEAK: a story claim the solver no longer supports passed its check!');
    // Poison: stop 1 stops resetting the plant.
    const noReset = { ...PLANT_WALKTHROUGH, beats: [...PLANT_WALKTHROUGH.beats] };
    noReset.beats[0] = { ...PLANT_WALKTHROUGH.beats[0], inputPatch: undefined };
    assert(checkPlantStory(noReset).length > 0, 'POISON LEAK: a walkthrough that does not reset the plant passed its check!');
    // Poison: a stop speaks a typed number instead of a live readout.
    const typed = { ...PLANT_WALKTHROUGH, beats: [...PLANT_WALKTHROUGH.beats] };
    typed.beats[0] = { ...PLANT_WALKTHROUGH.beats[0], buildNarration: () => 'This plant makes 3117 kilograms an hour of glycol.' };
    assert(checkPlantStory(typed).length > 0, 'POISON LEAK: a walkthrough with a typed number passed its check!');
    console.log('✓ Poison caught red: a plant walkthrough whose story is no longer true');
  }
```

In `scripts/generate-guide-audio.ts`:
- change `import { PLANT_WALKTHROUGH } from '../src/data/plant/director-scripts';` to `import { PLANT_DIRECTOR_SCRIPTS } from '../src/data/plant/director-scripts';`
- in the `PLANT` target, change `scripts: [PLANT_WALKTHROUGH],` to `scripts: PLANT_DIRECTOR_SCRIPTS,`

- [ ] **Step 7: Rebuild the plant manifest as captions only (no network, no key)**

Run: `bun scripts/generate-guide-audio.ts --equipment=plant --manifest-only`
Expected: `✓ [PLANT] Guide audio manifest saved (7 beats: 0 generated, 0 reused, 0 caption-only).` The manifest now holds the seven new steps with `audioUrl: null`. Task 6 records the voice.

- [ ] **Step 8: Run the checks to verify they pass**

Run: `npm run validate:walkthrough && npm run validate:stage && npm run test:poison && npm run typecheck && npm run lint`
Expected: PASS. `validate:walkthrough` prints the caption-only warning for 7 of 7 steps, which is expected until Task 6.

- [ ] **Step 9: Commit**

```bash
git add src/lib/plant/storyClaims.ts src/lib/plant/walkthroughChecks.ts src/data/plant/director-scripts.ts src/data/plant/guide-audio-manifest.json scripts/validate-walkthrough.ts scripts/validate-stage.ts scripts/poison-test.ts scripts/generate-guide-audio.ts
git commit -m "$(cat <<'EOF'
Plant walkthrough: Follow one molecule, seven stops with checked claims

Every claim the story makes has a solver assertion, and every number it speaks is a
live readout written exactly as its label (fixes the 3117 vs 3,120 mismatch).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: The cooling-water your-turn: challenge, follow-up script and their checks

**Files:**
- Modify: `src/data/plant/director-scripts.ts` (append after `PLANT_DIRECTOR_SCRIPTS`; add the follow-up to it)
- Modify: `src/lib/plant/storyClaims.ts` (append `PLANT_YOUR_TURN_CLAIMS`)
- Modify: `src/lib/plant/walkthroughChecks.ts` (append `checkPlantYourTurn`)
- Modify: `scripts/validate-walkthrough.ts`, `scripts/validate-stage.ts`, `scripts/poison-test.ts`
- Regenerate (no network): `src/data/plant/guide-audio-manifest.json`

**Interfaces:**
- Consumes: `coolingWaterAt`, `say`, `PLANT_LIMIT_TEXT`, `baselineResult`, `PlantDirectorScript` (Task 2); `checkScriptClaims`, `narrationNumberProblems`, `walkthroughStates` (Task 2).
- Produces:
  - `PLANT_COOLING_FOLLOW_UP: PlantDirectorScript` with id `plant_cooling_your_turn`, beats `beat_01_r100`, `beat_02_e100`, `beat_03_v102`, `beat_04_t101`, `beat_05_back`. Only `beat_01_r100` has `inputPatch: coolingWaterAt(0.5)` and `workbenchTab: 'operate'`.
  - `interface YourTurnClaim { id: string; prompt: string; readout: PlantReadoutKey; happened: (before: PlantResult, after: PlantResult) => boolean }`
  - `interface YourTurnChallenge { id: string; prompt: string; detail: string; cutLabel: string; claims: YourTurnClaim[]; followUp: PlantDirectorScript; restoreLabel: string; restore: (input: PlantInput) => PlantInput }`
  - `PLANT_COOLING_CHALLENGE: YourTurnChallenge`
  - `interface YourTurnRow { id: string; prompt: string; guess: boolean | null; truth: boolean; right: boolean; before: string; after: string }`
  - `scoreYourTurn(ch: YourTurnChallenge, guesses: Readonly<Record<string, boolean>>, before: PlantResult, after: PlantResult): YourTurnRow[]`
  - `PLANT_YOUR_TURN_CLAIMS: Readonly<Record<string, readonly StoryClaim[]>>`
  - `checkPlantYourTurn(challenge?: YourTurnChallenge): string[]`
  - `PLANT_DIRECTOR_SCRIPTS === [PLANT_WALKTHROUGH, PLANT_COOLING_FOLLOW_UP]`

- [ ] **Step 1: Write the failing checks**

In `scripts/validate-walkthrough.ts`, insert directly before `console.log('\nRecorded voice (check 3)');`:

```ts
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
```

In `scripts/validate-stage.ts`, in `'every plant script passes'`, add after the `includes(PLANT_WALKTHROUGH)` line:

```ts
  assert.equal(PLANT_DIRECTOR_SCRIPTS.length, 2, 'the story and the your-turn follow-up');
```

In `scripts/poison-test.ts`, inside the walkthrough poison block from Task 2, insert directly before its `console.log('✓ Poison caught red: …')`:

```ts
    // Poison: the your-turn cut is too small to move any unit off target.
    const { PLANT_COOLING_CHALLENGE, coolingWaterAt } = await import('../src/data/plant/director-scripts');
    const { checkPlantYourTurn } = await import('../src/lib/plant/walkthroughChecks');
    const weakCut = { ...PLANT_COOLING_CHALLENGE.followUp, beats: [...PLANT_COOLING_CHALLENGE.followUp.beats] };
    weakCut.beats[0] = { ...weakCut.beats[0], inputPatch: coolingWaterAt(0.95) };
    assert(
      checkPlantYourTurn({ ...PLANT_COOLING_CHALLENGE, followUp: weakCut }).length > 0,
      'POISON LEAK: a your-turn whose cut changes nothing passed its check!',
    );
```

- [ ] **Step 2: Run the checks to verify they fail**

Run: `npm run validate:walkthrough`
Expected: FAIL at "the follow-up walks back…" (`PLANT_COOLING_CHALLENGE` is undefined).

- [ ] **Step 3: Append the follow-up and the challenge to `src/data/plant/director-scripts.ts`**

Replace the line `export const PLANT_DIRECTOR_SCRIPTS: PlantDirectorScript[] = [PLANT_WALKTHROUGH];` with:

```ts
const FOLLOW_UP = 'plant_cooling_your_turn';

/**
 * Your turn, after the student cuts the cooling water: Gibbs walks the knock-on effects back
 * through the same units with live numbers. The first step makes the cut on the whole plant as
 * designed (whatever the student touched while predicting) and shows the Operate tab, where both
 * cooling-water sliders sit. The student puts the water back from the sheet.
 */
export const PLANT_COOLING_FOLLOW_UP: PlantDirectorScript = {
  id: FOLLOW_UP,
  title: 'Your turn: half the cooling water',
  source: 'guide',
  beats: [
    {
      id: 'beat_01_r100',
      title: 'R-100 runs hotter',
      audioKey: `${FOLLOW_UP}/beat_01_r100`,
      cameraPreset: 'r100',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      targetPartId: 'r100:cooling_jacket',
      labels: [
        { at: 'r100', readout: 'r100.tempC' },
        { at: 'r100:cooling_jacket', readout: 'r100.jacketHeatKW' },
        { at: 'r100:impellers', readout: 'r100.heatReleasedKW' },
      ],
      chemicals: { streams: ['r100'] },
      inputPatch: coolingWaterAt(0.5),
      workbenchTab: 'operate',
      buildNarration: ({ result }) =>
        `You cut the cooling water to half. R-100 feels it first: less heat leaves through the jacket, so the reactor climbs from ${say('r100.tempC', baselineResult())} to ${say('r100.tempC', result)}, past its ${PLANT_LIMIT_TEXT.r100MaxTempC} limit. Hotter means faster, so it now releases ${say('r100.heatReleasedKW', result)}.`,
    },
    {
      id: 'beat_02_e100',
      title: 'E-100 cannot keep up',
      audioKey: `${FOLLOW_UP}/beat_02_e100`,
      cameraPreset: 'e100',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      labels: [
        { at: 'e100', readout: 'e100.hotInC' },
        { at: 'e100', readout: 'e100.hotOutC' },
      ],
      chemicals: { streams: ['s2', 's3'] },
      buildNarration: ({ result }) =>
        `E-100 now gets hotter liquid and half the water. Its outlet rises from ${say('e100.hotOutC', baselineResult())} to ${say('e100.hotOutC', result)}, above its ${PLANT_LIMIT_TEXT.e100MaxOutletTempC} target.`,
    },
    {
      id: 'beat_03_v102',
      title: 'V-102 boils off more',
      audioKey: `${FOLLOW_UP}/beat_03_v102`,
      cameraPreset: 'v102',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      labels: [
        { at: 'v102', readout: 'v102.vapourPct' },
        { at: 'v102:mesh_pad', readout: 'v102.poToVapourPct' },
      ],
      chemicals: { streams: ['s3', 'v102_vapour', 'v102_liquid', 's6'] },
      buildNarration: ({ result }) =>
        `That hotter liquid boils harder in V-102. Vapour goes from ${say('v102.vapourPct', baselineResult())} to ${say('v102.vapourPct', result)} of the feed, and it now carries ${say('v102.poToVapourPct', result)} of the leftover propylene oxide, with more methanol too.`,
    },
    {
      id: 'beat_04_t101',
      title: 'T-101 goes off spec',
      audioKey: `${FOLLOW_UP}/beat_04_t101`,
      cameraPreset: 't101',
      shellMode: 'cutaway',
      colorMode: 'temperature',
      labels: [{ at: 't101:condenser', readout: 't101.topPurity' }],
      chemicals: { streams: ['s7', 't101_top', 't101_bottom'] },
      buildNarration: ({ result }) =>
        `So less light material reaches T-101, but the column still draws the same share off the top. Water fills the gap: top purity falls from ${say('t101.topPurity', baselineResult())} to ${say('t101.topPurity', result)}, below the ${PLANT_LIMIT_TEXT.t101MinXd} specification.`,
    },
    {
      id: 'beat_05_back',
      title: 'Put it back',
      audioKey: `${FOLLOW_UP}/beat_05_back`,
      cameraPreset: 'overview',
      colorMode: 'temperature',
      labels: [
        { at: 'r100', readout: 'r100.tempC' },
        { at: 'e100', readout: 'e100.hotOutC' },
        { at: 't101', readout: 't101.topPurity' },
      ],
      buildNarration: () =>
        'One supply, three units off target: the reactor, the cooler and the column. Now put the cooling water back and watch the plant recover.',
    },
  ],
};

/** Every plant script, for check 2 (validate:stage), check 1 and the audio generator. */
export const PLANT_DIRECTOR_SCRIPTS: PlantDirectorScript[] = [PLANT_WALKTHROUGH, PLANT_COOLING_FOLLOW_UP];

/** One yes-or-no prediction; the solver decides what really happened. */
export interface YourTurnClaim {
  id: string;
  prompt: string;
  /** The live number that shows the answer, before → after. */
  readout: PlantReadoutKey;
  happened: (before: PlantResult, after: PlantResult) => boolean;
}

export interface YourTurnChallenge {
  id: string;
  prompt: string;
  detail: string;
  cutLabel: string;
  claims: YourTurnClaim[];
  /** Plays after the cut; its first step makes the change. */
  followUp: PlantDirectorScript;
  restoreLabel: string;
  restore: (input: PlantInput) => PlantInput;
}

export const PLANT_COOLING_CHALLENGE: YourTurnChallenge = {
  id: 'cooling_water_half',
  prompt: 'The cooling water is cut to half. What happens downstream?',
  detail: 'Call all three, then cut the water and watch.',
  cutLabel: 'Lock in and cut the water',
  claims: [
    {
      id: 'r100_hotter',
      prompt: 'R-100 runs hotter',
      readout: 'r100.tempC',
      happened: (b, a) => a.r100.tempC > b.r100.tempC + 1,
    },
    {
      id: 'v102_more_vapour',
      prompt: 'More vapour leaves V-102',
      readout: 'v102.vapourPct',
      happened: (b, a) => (a.v102?.vapourMolPct ?? 0) > (b.v102?.vapourMolPct ?? 0) + 0.5,
    },
    {
      id: 't101_off_spec',
      prompt: 'T-101’s top product goes off spec',
      readout: 't101.topPurity',
      happened: (b, a) => b.t101.xD >= PLANT_SPEC.t101MinXd && a.t101.xD < PLANT_SPEC.t101MinXd,
    },
  ],
  followUp: PLANT_COOLING_FOLLOW_UP,
  restoreLabel: 'Put the cooling water back',
  restore: (input) => ({ ...input, ...coolingWaterAt(1) }),
};

export interface YourTurnRow {
  id: string;
  prompt: string;
  guess: boolean | null;
  truth: boolean;
  right: boolean;
  /** Live readouts, written as the labels write them. */
  before: string;
  after: string;
}

export function scoreYourTurn(
  ch: YourTurnChallenge,
  guesses: Readonly<Record<string, boolean>>,
  before: PlantResult,
  after: PlantResult,
): YourTurnRow[] {
  return ch.claims.map((c) => {
    const truth = c.happened(before, after);
    const guess = typeof guesses[c.id] === 'boolean' ? guesses[c.id] : null;
    return {
      id: c.id,
      prompt: c.prompt,
      guess,
      truth,
      right: guess === truth,
      before: say(c.readout, before),
      after: say(c.readout, after),
    };
  });
}
```

- [ ] **Step 4: Append the follow-up's claims to `src/lib/plant/storyClaims.ts`**

```ts
/** Claims of the your-turn follow-up, against the plant as designed (`base`). */
export const PLANT_YOUR_TURN_CLAIMS: Readonly<Record<string, readonly StoryClaim[]>> = {
  beat_01_r100: [
    {
      says: 'The cut halves the cooling water to both users and leaves the rest of the plant as designed',
      holds: ({ input }) =>
        input.r100.coolantFlowKgS === B.r100.coolantFlowKgS / 2 &&
        input.e100.mColdKgS === B.e100.mColdKgS / 2 &&
        JSON.stringify(input.t101) === JSON.stringify(B.t101) &&
        JSON.stringify(input.v102) === JSON.stringify(B.v102),
      shows: ({ input }) => `jacket ${input.r100.coolantFlowKgS} kg/s, E-100 ${input.e100.mColdKgS} kg/s`,
    },
    {
      says: `R-100 passes its ${PLANT_SPEC.r100MaxTempC} °C limit`,
      holds: ({ result }) => result.r100.tempC > PLANT_SPEC.r100MaxTempC,
      shows: ({ result }) => `${n(result.r100.tempC, 1)} °C`,
    },
    {
      says: 'Less heat leaves through the jacket',
      holds: ({ result, base }) => result.r100.qJacketKW < base.r100.qJacketKW,
      shows: ({ result, base }) => `${n(base.r100.qJacketKW, 0)} → ${n(result.r100.qJacketKW, 0)} kW`,
    },
    {
      says: 'Hotter means faster: the reaction releases more heat',
      holds: ({ result, base }) => result.r100.qGenKW > base.r100.qGenKW,
      shows: ({ result, base }) => `${n(base.r100.qGenKW, 0)} → ${n(result.r100.qGenKW, 0)} kW`,
    },
  ],
  beat_02_e100: [
    {
      says: 'E-100 gets hotter liquid',
      holds: ({ result, base }) => result.e100.tHotInC > base.e100.tHotInC + 1,
      shows: ({ result, base }) => `${n(base.e100.tHotInC, 1)} → ${n(result.e100.tHotInC, 1)} °C`,
    },
    {
      says: `Its outlet goes above its ${PLANT_SPEC.e100MaxOutletTempC} °C target`,
      holds: ({ result }) => result.e100.tHotOutC > PLANT_SPEC.e100MaxOutletTempC,
      shows: ({ result }) => `${n(result.e100.tHotOutC, 1)} °C`,
    },
  ],
  beat_03_v102: [
    {
      says: 'Vapour from V-102 rises by more than 1 mol % point',
      holds: ({ result, base }) => (drum(result)?.vapourMolPct ?? 0) > (drum(base)?.vapourMolPct ?? 0) + 1,
      shows: ({ result, base }) => `${n(drum(base)?.vapourMolPct)} → ${n(drum(result)?.vapourMolPct)} mol %`,
    },
    {
      says: 'It carries more of the leftover propylene oxide',
      holds: ({ result, base }) => (drum(result)?.poRecoveryPct ?? 0) > (drum(base)?.poRecoveryPct ?? 0),
      shows: ({ result, base }) => `${n(drum(base)?.poRecoveryPct, 1)} → ${n(drum(result)?.poRecoveryPct, 1)} %`,
    },
    {
      says: 'More methanol goes with it',
      holds: ({ result, base }) => (drum(result)?.meohToVapourPct ?? 0) > (drum(base)?.meohToVapourPct ?? 0),
      shows: ({ result, base }) => `${n(drum(base)?.meohToVapourPct, 1)} → ${n(drum(result)?.meohToVapourPct, 1)} %`,
    },
  ],
  beat_04_t101: [
    {
      says: 'Less light material reaches T-101',
      holds: ({ result, base }) => result.t101.zFeedLight < base.t101.zFeedLight,
      shows: ({ result, base }) => `${n(base.t101.zFeedLight, 4)} → ${n(result.t101.zFeedLight, 4)}`,
    },
    {
      says: 'The column still draws the same share off the top',
      holds: ({ input }) => input.t101.distillateFrac === B.t101.distillateFrac,
      shows: ({ input }) => `D/F ${input.t101.distillateFrac}`,
    },
    {
      says: 'Water fills the gap in the top product',
      holds: ({ result, base }) => result.streams.s4.moleFrac.h2o > base.streams.s4.moleFrac.h2o,
      shows: ({ result, base }) => `${n(base.streams.s4.moleFrac.h2o, 3)} → ${n(result.streams.s4.moleFrac.h2o, 3)}`,
    },
    {
      says: 'Top purity falls below the specification',
      holds: ({ result }) => result.t101.xD < PLANT_SPEC.t101MinXd,
      shows: ({ result }) => `${n(result.t101.xD, 3)}`,
    },
  ],
  beat_05_back: [
    {
      says: 'Three units are off target: the reactor, the cooler and the column',
      holds: ({ result }) =>
        [
          result.r100.tempC > PLANT_SPEC.r100MaxTempC,
          result.e100.tHotOutC > PLANT_SPEC.e100MaxOutletTempC,
          result.t101.xD < PLANT_SPEC.t101MinXd,
        ].every(Boolean),
      shows: ({ result }) =>
        `R-100 ${n(result.r100.tempC, 1)} °C, E-100 ${n(result.e100.tHotOutC, 1)} °C, top ${n(result.t101.xD, 3)}`,
    },
  ],
};
```

- [ ] **Step 5: Append `checkPlantYourTurn` to `src/lib/plant/walkthroughChecks.ts`**

Add to the director-scripts import: `PLANT_COOLING_CHALLENGE, type YourTurnChallenge`. Add `PLANT_YOUR_TURN_CLAIMS` to the storyClaims import. Then append:

```ts
/** Check 1 for the your-turn: its follow-up's claims, its live numbers, its answers and its restore. */
export function checkPlantYourTurn(challenge: YourTurnChallenge = PLANT_COOLING_CHALLENGE): string[] {
  const script = challenge.followUp;
  const problems = [...checkScriptClaims(script, PLANT_YOUR_TURN_CLAIMS), ...narrationNumberProblems(script)];
  const states = walkthroughStates(script);
  const end = states.at(-1);
  if (end) {
    // The narration and the reveal must agree: every prediction comes true at the cut.
    const before = baselineResult();
    for (const c of challenge.claims) {
      if (!c.happened(before, end.result)) problems.push(`your turn: "${c.prompt}" should happen but does not`);
    }
    if (!sameInput(challenge.restore(end.input), BASELINE_PLANT_INPUT)) {
      problems.push('putting the cooling water back does not restore the plant as designed');
    }
  }
  // Only the step that changes a control may show the workbench (spec 2.2).
  script.beats.forEach((b, i) => {
    if (i === 0 && !(b.workbenchTab && b.inputPatch)) problems.push(`${script.id}/${b.id}: the cut should change and show its control`);
    if (i > 0 && (b.workbenchTab || b.inputPatch)) problems.push(`${script.id}/${b.id}: only the first step changes a control`);
  });
  return problems;
}
```

- [ ] **Step 6: Rebuild the manifest as captions only**

Run: `bun scripts/generate-guide-audio.ts --equipment=plant --manifest-only`
Expected: `✓ [PLANT] Guide audio manifest saved (12 beats: …)`.

- [ ] **Step 7: Run the checks to verify they pass**

Run: `npm run validate:walkthrough && npm run validate:stage && npm run test:poison && npm run typecheck && npm run lint`
Expected: PASS (the caption-only warning now lists 12 of 12).

- [ ] **Step 8: Commit**

```bash
git add src/data/plant/director-scripts.ts src/lib/plant/storyClaims.ts src/lib/plant/walkthroughChecks.ts src/data/plant/guide-audio-manifest.json scripts/validate-walkthrough.ts scripts/validate-stage.ts scripts/poison-test.ts
git commit -m "$(cat <<'EOF'
Plant your-turn: cut the cooling water, follow-up walks the knock-on effects

Three yes/no predictions answered by the solver; the old cooling-upset steps become a
checked follow-up script; putting the water back restores the plant as designed.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: The workbench opens only on a step that changes a control

**Files:**
- Modify: `src/lib/plant/stageChecks.ts`
- Modify: `src/components/plant/PlantArena.tsx` (`onApplyBeat` in the `useDirectorEngine` call, around line 524)
- Test: `scripts/validate-stage.ts`

**Interfaces:**
- Produces: `PLANT_SCRIPT_TABS = ['operate', 'tanks', 'streams'] as const` exported from `stageChecks.ts`. `checkPlantStageScript` reports `<script>/<beat>: opens unknown workbench tab "<tab>"`.

- [ ] **Step 1: Write the failing checks**

In `scripts/validate-stage.ts`, in `'a broken script is caught, with the step named'`, add after the `workbenchTab: 'operate', inputPatch: undefined` assertion:

```ts
  assert.match(first({ workbenchTab: 'nowhere', inputPatch: {} }), /opens unknown workbench tab "nowhere"/);
```

In `'the plant page clears the stage when the story ends and never opens the drawer on focus'`, add at the end of the check body:

```ts
  // A step that changes a control shows it: the tab switches; only desktop opens the drawer.
  assert.match(src, /if \(beat\.workbenchTab && beat\.inputPatch\) \{\s*setWorkbenchTab\(beat\.workbenchTab as PlantWorkbenchTab\);\s*if \(!isMobile\) setDrawerOverride\(true\);/);
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm run validate:stage`
Expected: FAIL on `opens unknown workbench tab "nowhere"`.

- [ ] **Step 3: Implement**

In `src/lib/plant/stageChecks.ts`, add below the imports:

```ts
/** Workbench tabs a script may open (autopsy and sources are not destinations for a story). */
export const PLANT_SCRIPT_TABS = ['operate', 'tanks', 'streams'] as const;
```

and directly after the existing `if (beat.workbenchTab && !beat.inputPatch) { … }` block:

```ts
    if (beat.workbenchTab && !(PLANT_SCRIPT_TABS as readonly string[]).includes(beat.workbenchTab)) {
      problems.push(`${at}: opens unknown workbench tab "${beat.workbenchTab}"`);
    }
```

In `src/components/plant/PlantArena.tsx`, in `onApplyBeat`, insert between `if (beat.shellMode) setShellMode(beat.shellMode);` and `setBeatStage(resolveBeatStage(beat));`:

```ts
      // Spec 2.2: only a step that changes a control shows the workbench, on that control's tab.
      // Phones keep the 3D in view and only switch the tab; the sheet is one tap away.
      if (beat.workbenchTab && beat.inputPatch) {
        setWorkbenchTab(beat.workbenchTab as PlantWorkbenchTab);
        if (!isMobile) setDrawerOverride(true);
      }
```

- [ ] **Step 4: Run to verify it passes**

Run: `npm run validate:stage && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/plant/stageChecks.ts src/components/plant/PlantArena.tsx scripts/validate-stage.ts
git commit -m "$(cat <<'EOF'
Plant scripts show the workbench only on a step that changes a control

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: The your-turn sheet and the plant page flow

**Files:**
- Rewrite: `src/components/plant/YourTurnSheet.tsx`
- Modify: `src/components/plant/PlantArena.tsx`
- Modify: `src/data/plant/director-scripts.ts` (delete the old feed ×1.25 block)
- Test: `scripts/validate-walkthrough.ts`

**Interfaces:**
- Consumes: `PLANT_COOLING_CHALLENGE`, `scoreYourTurn`, `baselineResult`, `PLANT_WALKTHROUGH` (Tasks 2–3); `formatPlantReadout`.
- Produces:
  - `type YourTurnPhase = 'predict' | 'watching' | 'reveal'` (exported from `YourTurnSheet.tsx`)
  - `YourTurnSheet` props: `{ challenge: YourTurnChallenge; phase: YourTurnPhase; current: PlantResult; outcome: { before: PlantResult; after: PlantResult } | null; onCut: () => void; onRestore: () => void; onDone: (score: { right: number; total: number }) => void; onSkip?: () => void; drawerOpen?: boolean }`

- [ ] **Step 1: Write the failing checks**

In `scripts/validate-walkthrough.ts`:
- Delete the check `'your turn has one clear answer, computed by the solver'` and the comment line above it.
- Change the director-scripts import at the top of the story section to `const { PLANT_WALKTHROUGH, PLANT_DIRECTOR_SCRIPTS, say } = await import('../src/data/plant/director-scripts');`.
- Insert directly before `console.log('\nRecorded voice (check 3)');`:

```ts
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
  const sheet = fs.readFileSync('src/components/plant/YourTurnSheet.tsx', 'utf8');
  assert.match(sheet, /if \(phase === 'watching'\) return null;/);
  assert.match(sheet, /challenge\.restoreLabel/);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm run validate:walkthrough`
Expected: FAIL at "the cut plays the follow-up…".

- [ ] **Step 3: Rewrite `src/components/plant/YourTurnSheet.tsx`**

```tsx
'use client';

import { useEffect, useRef, useState } from 'react';
import { C } from '@/lib/design/tokens';
import { scoreYourTurn, type YourTurnChallenge } from '@/data/plant/director-scripts';
import type { PlantResult } from '@/lib/plant/schema';
import { formatPlantReadout } from '@/lib/plant/stageReadouts';

export type YourTurnPhase = 'predict' | 'watching' | 'reveal';

/**
 * Your turn after "Follow one molecule": call three knock-on effects, cut the cooling water, step
 * aside while Gibbs walks the effects back through the plant, then see which calls were right and
 * put the water back. The sheet stays mounted while watching, so the calls are kept.
 */
export function YourTurnSheet({
  challenge,
  phase,
  current,
  outcome,
  onCut,
  onRestore,
  onDone,
  onSkip,
  drawerOpen = false,
}: {
  challenge: YourTurnChallenge;
  phase: YourTurnPhase;
  /** The live plant: shows the recovery after the water goes back. */
  current: PlantResult;
  /** Before and after the cut, frozen when the follow-up ends. */
  outcome: { before: PlantResult; after: PlantResult } | null;
  onCut: () => void;
  onRestore: () => void;
  onDone: (score: { right: number; total: number }) => void;
  /** Leave without answering; no win is recorded. */
  onSkip?: () => void;
  /** On desktop, centre over the stage beside the open workbench drawer (same offset as ArenaBottomDock). */
  drawerOpen?: boolean;
}) {
  const [guesses, setGuesses] = useState<Record<string, boolean>>({});
  const [restored, setRestored] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const rows = phase === 'reveal' && outcome ? scoreYourTurn(challenge, guesses, outcome.before, outcome.after) : [];
  const right = rows.filter((r) => r.right).length;
  const allCalled = challenge.claims.every((c) => typeof guesses[c.id] === 'boolean');

  // Move focus to the heading when the sheet opens, when the reveal appears and after the restore.
  useEffect(() => {
    headingRef.current?.focus();
  }, [phase, restored]);

  // Escape skips before the cut; on the reveal it finishes like "Explore the plant", so the win counts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (phase === 'predict') onSkip?.();
      else if (phase === 'reveal') onDone({ right, total: rows.length });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, onSkip, onDone, right, rows.length]);

  if (phase === 'watching') return null;

  const kicker = (text: string) => (
    <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
      {text}
    </div>
  );
  const primary = 'mt-4 w-full rounded-full py-3 text-sm font-extrabold disabled:opacity-40';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="your-turn-heading"
      className={`pointer-events-auto absolute inset-x-0 bottom-0 z-40 mx-auto max-w-md rounded-t-3xl border-t p-5 pb-7 ${
        drawerOpen ? 'md:right-[368px] xl:right-[388px]' : ''
      }`}
      style={{ backgroundColor: C.bgElevated, borderColor: C.glassBorder, color: C.textPrimary }}
    >
      {phase === 'predict' ? (
        <>
          {kicker('Your turn')}
          <h2 id="your-turn-heading" ref={headingRef} tabIndex={-1} className="mt-1 text-base font-bold leading-snug outline-none">
            {challenge.prompt}
          </h2>
          <p className="mt-1 text-[12.5px]" style={{ color: C.textSecondary }}>
            {challenge.detail}
          </p>
          <div className="mt-3 grid gap-2">
            {challenge.claims.map((c) => (
              <div
                key={c.id}
                role="group"
                aria-label={c.prompt}
                className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
                style={{ borderColor: C.glassBorder }}
              >
                <span className="text-sm font-semibold">{c.prompt}</span>
                <span className="flex shrink-0 gap-1.5">
                  {([true, false] as const).map((yes) => (
                    <button
                      key={String(yes)}
                      type="button"
                      aria-pressed={guesses[c.id] === yes}
                      onClick={() => setGuesses((g) => ({ ...g, [c.id]: yes }))}
                      className="rounded-full border px-3 py-1 text-[13px] font-bold"
                      style={{
                        borderColor: guesses[c.id] === yes ? C.accentPrimary : C.glassBorder,
                        backgroundColor: guesses[c.id] === yes ? 'rgba(245,165,36,0.08)' : 'transparent',
                      }}
                    >
                      {yes ? 'Yes' : 'No'}
                    </button>
                  ))}
                </span>
              </div>
            ))}
          </div>
          <button
            type="button"
            disabled={!allCalled}
            onClick={onCut}
            className={primary}
            style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
          >
            {challenge.cutLabel}
          </button>
          {onSkip && (
            <button
              type="button"
              onClick={onSkip}
              className="mt-2 w-full py-1.5 text-center text-[13px] underline underline-offset-4"
              style={{ color: C.textSecondary }}
            >
              Skip, let me explore
            </button>
          )}
        </>
      ) : (
        <div aria-live="polite">
          {kicker(right === rows.length ? 'You called it' : `You called ${right} of ${rows.length}`)}
          <h2 id="your-turn-heading" ref={headingRef} tabIndex={-1} className="mt-1 text-xl font-bold outline-none">
            {restored ? 'The plant is back' : 'What really happened'}
          </h2>
          {!restored ? (
            <>
              <ul className="mt-2 grid gap-1.5">
                {rows.map((r) => (
                  <li key={r.id} className="text-[13px] leading-snug">
                    <span className="font-semibold">{r.prompt}:</span>{' '}
                    <span style={{ color: C.textSecondary }}>
                      {r.truth ? 'Yes' : 'No'}, {r.before} → {r.after}. You said {r.guess ? 'yes' : 'no'}.
                    </span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => {
                  onRestore();
                  setRestored(true);
                }}
                className={primary}
                style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
              >
                {challenge.restoreLabel}
              </button>
            </>
          ) : (
            <>
              <p className="mt-2 text-[13px] leading-relaxed" style={{ color: C.textSecondary }}>
                R-100 is back at {formatPlantReadout('r100.tempC', current).text} and the column’s top product at{' '}
                {formatPlantReadout('t101.topPurity', current).text}.
              </p>
              <button
                type="button"
                onClick={() => onDone({ right, total: rows.length })}
                className={primary}
                style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
              >
                Explore the plant
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 4: Wire the plant page**

In `src/components/plant/PlantArena.tsx`:

1. Imports. Replace
   `import { YourTurnSheet } from '@/components/plant/YourTurnSheet';`
   with `import { YourTurnSheet, type YourTurnPhase } from '@/components/plant/YourTurnSheet';`.
   Replace
   `import { PLANT_WALKTHROUGH, PLANT_YOUR_TURN, type PlantStageVocabulary } from '@/data/plant/director-scripts';`
   with
   `import { PLANT_COOLING_CHALLENGE, PLANT_WALKTHROUGH, baselineResult, type PlantStageVocabulary } from '@/data/plant/director-scripts';`.

2. State. Replace

```ts
  // Rendered by the your-turn sheet (Task 6); the walkthrough's end opens it.
  const [yourTurnOpen, setYourTurnOpen] = useState(false);
```

with

```ts
  /** Your turn after the story: predict, watch the cut play out, then the reveal. Null when closed. */
  const [yourTurnPhase, setYourTurnPhase] = useState<YourTurnPhase | null>(null);
  /** The plant before and after the cut, frozen when the follow-up ends. */
  const [yourTurnOutcome, setYourTurnOutcome] = useState<{ before: PlantResult; after: PlantResult } | null>(null);
```

3. `onComplete`. Replace

```ts
    onComplete: () => {
      track('walkthrough_complete', { plant: 'pg' });
      setBeatStage(emptyStage());
      setYourTurnOpen(true);
    },
```

with

```ts
    onComplete: (script) => {
      setBeatStage(emptyStage());
      if (script.id === PLANT_WALKTHROUGH.id) {
        track('walkthrough_complete', { plant: 'pg' });
        setYourTurnPhase('predict');
      } else if (script.id === PLANT_COOLING_CHALLENGE.followUp.id) {
        setYourTurnOutcome({ before: baselineResult(), after: solvePlant(inputRef.current) });
        setYourTurnPhase('reveal');
      }
    },
```

4. `endWalkthrough`. Replace `    setYourTurnOpen(false);` with:

```ts
    setYourTurnPhase(null);
    setYourTurnOutcome(null);
```

5. Directly after the `startWalkthrough` `useCallback`, add:

```ts
  // Your turn: the student has called the effects and cuts the water; the follow-up walks them back.
  const handleYourTurnCut = useCallback(() => {
    if (!walkthroughActiveRef.current) return;
    setYourTurnPhase('watching');
    director.playScript(PLANT_COOLING_CHALLENGE.followUp, 0);
  }, [director]);
```

6. JSX. Replace the whole `{yourTurnOpen && walkthroughActive && ( <YourTurnSheet … /> )}` block with:

```tsx
        {yourTurnPhase && walkthroughActive && (
          <YourTurnSheet
            challenge={PLANT_COOLING_CHALLENGE}
            phase={yourTurnPhase}
            current={result}
            outcome={yourTurnOutcome}
            drawerOpen={drawerOpen}
            onSkip={endWalkthrough}
            onCut={handleYourTurnCut}
            onRestore={() => {
              if (!walkthroughActiveRef.current) return;
              setInput(PLANT_COOLING_CHALLENGE.restore(inputRef.current));
              handleSelectPreset('overview');
            }}
            onDone={() => {
              if (recordWin('walkthrough').first) track('first_win', { source: 'walkthrough' });
              endWalkthrough();
            }}
          />
        )}
```

- [ ] **Step 5: Delete the old feed ×1.25 question**

In `src/data/plant/director-scripts.ts`, delete everything from `export type YourTurnChoice = 'up' | 'same' | 'down';` through the end of `export function answerYourTurn(…) { … }`.

Run: `git grep -n "YourTurnChoice\|YourTurnQuestion\|answerYourTurn\|PLANT_YOUR_TURN\b\|yourTurnOpen" -- src scripts`
Expected: no output.

- [ ] **Step 6: Run the checks to verify they pass**

Run: `npm run validate:walkthrough && npm run validate:stage && npm run validate:events && npm run validate:front-door && npm run test:poison && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/components/plant/YourTurnSheet.tsx src/components/plant/PlantArena.tsx src/data/plant/director-scripts.ts scripts/validate-walkthrough.ts
git commit -m "$(cat <<'EOF'
Plant your-turn sheet: call three effects, cut the water, watch, put it back

Replaces the feed x1.25 flooding question. walkthrough_complete still fires when the
story ends and the first win when the student finishes the your-turn.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 6: Record the voice (check 3)

**Controller only.** This calls Gemini with the user's `GOOGLE_API_KEY`. Do not hand it to a subagent. Never print, echo or log the key, and never `git add` `.env.local`.

**Files:**
- Modify: `scripts/validate-walkthrough.ts` (stronger check 3)
- Regenerate: `src/data/plant/guide-audio-manifest.json`
- Create: `public/audio/guide-plant/plant_molecule_story/stop_0{1..7}_*.wav`, `public/audio/guide-plant/plant_cooling_your_turn/beat_0{1..5}_*.wav`
- Delete: `public/audio/guide-plant/plant_cooling_story/` (six WAVs)

- [ ] **Step 1: Write the failing checks**

In `scripts/validate-walkthrough.ts`, add `import { createHash } from 'node:crypto';` to the top imports. Insert directly after the check `'every step has a manifest entry whose words match the script'`:

```ts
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm run validate:walkthrough`
Expected: FAIL at "no recording is left over…", listing the six `/audio/guide-plant/plant_cooling_story/*.wav`.

- [ ] **Step 3: Remove the old story's recordings**

```bash
git rm -r public/audio/guide-plant/plant_cooling_story
```

- [ ] **Step 4: Generate the voice (controller; network; the user's key)**

```bash
cp C:/Users/Michael/flowsheet/.env.local .env.local
git check-ignore -q .env.local && echo "ignored: ok"
bun scripts/generate-guide-audio.ts --equipment=plant
rm .env.local
```

Expected: `ignored: ok`, then 12 `✓ [PLANT] Wrote /audio/guide-plant/…` lines, then `✓ [PLANT] Guide audio manifest saved (12 beats: 12 generated, 0 reused, 0 caption-only).` If the output says the quota was reached, some steps are saved caption-only. Re-run the same three commands later to fill in the rest (finished steps are reused), and don't commit until no step is caption-only. If `git check-ignore` prints nothing, stop. Do not run the generator, delete the copied file, and tell the user.

- [ ] **Step 5: Run to verify it passes, with no caption-only warning**

Run: `npm run validate:walkthrough`
Expected: PASS, with no `⚠ … captions only` line.

Run: `git status --short`
Expected: the manifest, 12 new WAVs, the 6 deletions and `scripts/validate-walkthrough.ts`. No `.env.local`.

- [ ] **Step 6: Commit**

```bash
git add src/data/plant/guide-audio-manifest.json public/audio/guide-plant scripts/validate-walkthrough.ts
git commit -m "$(cat <<'EOF'
Record the plant story and your-turn voice; check 3 checks text hash and leftovers

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 7 (optional, PR 1 follow-ups): particle shader warm-up and width buckets

Do this only if it drops in cleanly. If either part fights the code, revert that part, note it in the PR body as still open, and move on.

**Files:**
- Modify: `src/lib/three/chemicalParticles.ts` (after `chemicalParticleBudget`)
- Modify: `src/components/three/ChemicalParticles.tsx`
- Modify: `src/components/plant/PlantArena.tsx` (the `viewportWidth` snapshot, around line 192)
- Test: `scripts/validate-stage.ts`

**Interfaces:**
- Produces: `particleWidthBucket(width: number): number`, which returns one representative width per budget band (375, 600, 1440).

- [ ] **Step 1: Write the failing checks**

In `scripts/validate-stage.ts`, insert directly before the final `console.log(\`\n${passed} stage checks passed.\`);`:

```ts
console.log('\nPR 1 follow-ups');
await check('the page re-renders on resize only when the particle budget could change', () => {
  for (const w of [320, 375, 419, 420, 600, 767, 768, 1024, 1440, 2560]) {
    for (const isMobile of [true, false]) {
      for (const isConstrained of [true, false]) {
        assert.equal(
          cp.chemicalParticleBudget({ isMobile, isConstrained, viewportWidth: cp.particleWidthBucket(w) }),
          cp.chemicalParticleBudget({ isMobile, isConstrained, viewportWidth: w }),
          `width ${w}`,
        );
      }
    }
  }
  assert.equal(new Set([320, 375, 419].map(cp.particleWidthBucket)).size, 1);
  const src = fs.readFileSync('src/components/plant/PlantArena.tsx', 'utf8');
  assert.match(src, /particleWidthBucket\(window\.innerWidth\)/);
});
await check('the particle shader is compiled at mount, not on the first step that shows particles', () => {
  const src = fs.readFileSync('src/components/three/ChemicalParticles.tsx', 'utf8');
  assert.match(src, /mesh\.setColorAt\(0, colors\.po\)/);
  assert.match(src, /gl\s*\.compileAsync\(/);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm run validate:stage`
Expected: FAIL (`cp.particleWidthBucket is not a function`).

- [ ] **Step 3: Implement the width bucket**

In `src/lib/three/chemicalParticles.ts`, directly after `chemicalParticleBudget`:

```ts
/** One width per band the budget tells apart, so a resize re-renders only when the budget could change. */
export function particleWidthBucket(width: number): number {
  if (width < 420) return 375;
  if (width < 768) return 600;
  return 1440;
}
```

In `src/components/plant/PlantArena.tsx`, change the import to `import { chemicalParticleBudget, particleWidthBucket } from '@/lib/three/chemicalParticles';` and replace

```ts
  const viewportWidth = useSyncExternalStore(subscribeResize, () => window.innerWidth, () => 1440);
```

with

```ts
  const viewportWidth = useSyncExternalStore(subscribeResize, () => particleWidthBucket(window.innerWidth), () => 1440);
```

- [ ] **Step 4: Implement the shader warm-up**

In `src/components/three/ChemicalParticles.tsx`, change the fiber import to `import { useFrame, useThree } from '@react-three/fiber';`. Insert directly after the `const clockRef = useRef(0);` line:

```tsx
  // Warm the shader at mount: give the mesh its colour attribute now (so the compiled program is
  // the one every step uses) and compile a stand-in when the page is idle. Without this, the first
  // step with particles stalls a phone for a moment while the instanced-colour shader compiles.
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    mesh.setColorAt(0, colors.po);
    let idle = 0;
    const run = () => {
      const scratch = new THREE.Scene();
      const stand = mesh.clone(false);
      stand.visible = true;
      stand.count = 1;
      scratch.add(stand);
      void gl
        .compileAsync(scratch, camera, scene)
        .catch(() => {})
        .finally(() => scratch.clear());
    };
    const start = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(run, { timeout: 2_000 });
      else run();
    }, 1_500);
    return () => {
      window.clearTimeout(start);
      if (idle && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idle);
    };
  }, [gl, scene, camera, colors]);
```

- [ ] **Step 5: Run to verify it passes**

Run: `npm run validate:stage && npm run typecheck && npm run lint`
Expected: PASS. Task 8's browser pass confirms there are no console errors and no stall on stop 1.

- [ ] **Step 6: Commit**

```bash
git add src/lib/three/chemicalParticles.ts src/components/three/ChemicalParticles.tsx src/components/plant/PlantArena.tsx scripts/validate-stage.ts
git commit -m "$(cat <<'EOF'
Particles: warm the shader at mount; resize re-renders only across budget bands

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 8: Full verification, perf budget, the 375 px browser pass, and the PR

**Files:** none changed (fix-ups only if a check fails)

- [ ] **Step 1: Run every check**

```bash
npm run typecheck && npm run lint
for s in walkthrough stage plant cstr column exchanger flash pump camera batcher guides missions front-door events predict week; do npm run validate:$s || break; done
npm run test:poison
```

Expected: every command passes, and `validate:walkthrough` prints no caption-only warning. If `test:poison` needs network access it cannot get, record that in the PR body and continue.

- [ ] **Step 2: Perf budget (ask the user first: heavy job)**

Ask: "Ready to run perf:budget (Playwright, about 3 minutes, makes the laptop lag)?" After a yes:

Start `npm run dev` (port 3001) with `run_in_background`, wait until `http://localhost:3001/plant` answers, then:

```bash
npm run perf:budget
```

Expected: PASS against `scripts/perf-budget.json`, with `home` and `plant` draw calls unchanged (273 and 232). Do **not** run `--write`. Stop the server and kill any leftover `chromium` or `node` children (`tasklist | grep -i chrom`).

- [ ] **Step 3: Browser pass at 375 px (ask the user first: heavy job)**

Ask: "Ready for the 375 px browser pass of the new walkthrough (dev server plus the Browser pane, a few minutes of lag)?" After a yes:

Start the dev server through the preview tool (`npm run dev`, port 3001). Open `http://localhost:3001/plant?perf=1` in the Browser pane, set the viewport to the mobile preset (375 × 812), and reload.

1. Read the perf HUD: `document.querySelector('[data-testid="perf-hud"]').dataset.perf` and note `peakCalls`.
2. Press "▶ Start with Gibbs", with the voice **on** for stop 1 (confirm the recorded voice plays and says "3,120 kilograms per hour"), then mute so the steps advance on the silent clock.
3. On each of the 7 stops:
   - The label count `document.querySelectorAll('[data-testid="stage-label"]').length` matches the script: 1, 2, 3, 2, 3, 2, 2.
   - The caption's numbers equal the labels' numbers (for example 3,120 kg/h on stop 1 in both).
   - A screenshot shows the camera on the right unit (overview, R-100, R-100, E-100, V-102, T-101, overview) and the labels on the right parts.
   - `peakCalls` is at most 3 above step 1.
   - Particles appear on the first stop without a visible stall (Task 7).
4. At "Your turn" the sheet shows three yes/no rows. "Lock in and cut the water" stays disabled until all three are answered. Answer them and press it.
5. The sheet steps aside and the follow-up plays its 5 steps (R-100, E-100, V-102, T-101, overview). On phones the workbench sheet stays closed. At 1440 px the drawer opens on the Operate tab on step 1, and both cooling-water sliders show half.
6. The reveal lists each call with before → after values. "Put the cooling water back" shows R-100 back at 75 °C and the top at 91 %. "Explore the plant" closes the sheet. In the console, `localStorage` holds the walkthrough win, and the network panel shows `walkthrough_complete` once and `first_win` (first time only).
7. Ask Gibbs "why is it hotter?" while a follow-up step plays. The walkthrough pauses, the workbench sheet stays closed, and resuming continues from where it stopped.
8. Reset the viewport to desktop and repeat items 2–6 once at 1440 px.

Fix any mismatch, rerun Step 1 and commit the fix as its own commit. Stop the server and kill leftover Chromium children.

- [ ] **Step 4: Push and open the PR (do not merge)**

```bash
git push -u origin claude/guided-stage-pr2
gh pr create --base main --head claude/guided-stage-pr2 --title "Guided stage PR 2: Follow one molecule, the cooling-water your-turn, recorded voice" --body "$(cat <<'EOF'
Build-order item 2 of docs/superpowers/specs/2026-12-17-guided-stage-and-gibbs-design.md (section 3, checks 1 and 3 for the plant).

- New plant walkthrough "Follow one molecule": 7 stops (the job, R-100 reaction, R-100 heat, E-100, V-102, T-101, your turn), each saying why its unit exists, with live labels and chemicals.
- Every number spoken comes from the live result through the label formatter, so captions and labels round identically (fixes 3117 vs 3,120).
- Check 1: every claim has a solver assertion (src/lib/plant/storyClaims.ts), run by validate:walkthrough and poisoned in test:poison.
- Your turn replaces the feed x1.25 flooding question: call three effects (reactor hotter, more vapour in V-102, column off spec), cut the cooling water, watch the follow-up walk the effects back with live numbers, put the water back. walkthrough_complete and first_win fire as before.
- workbenchTab on plant beats is wired: only a control-change step switches the tab (desktop opens the drawer; phones keep the 3D).
- Check 3: the voice is re-recorded (Gemini, voice Kore); validate:walkthrough checks the text hash, stale entries and orphan WAVs.
- Spec correction: E-100's outlet is above V-102's bubble point at the drum's vacuum (that is why it flashes); the checked claim is that it stays liquid at line pressure and only a small part boils in the drum.

Verified: typecheck, lint, every validator, test:poison, perf:budget, browser pass at 375 px and 1440 px.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

Report the PR URL. Do not merge.

---

## Self-review

**Spec coverage**
- § 3 seven stops, one idea each, why each unit exists: Task 2 (scripts, check on ids and order) and the narration above.
- § 3 stage per stop (flyTo, openUp, labels, chemicals, colourBy): Task 2 beat fields; check 2 (`checkPlantStageScript`) via validate:stage.
- § 3 your turn: predict (Task 5 sheet), make the change (the cut button plays the follow-up, whose step 1 patches), walk back through the same stops with live numbers (Task 3 follow-up built from the old upset beats), restore (Task 5). Replaces feed ×1.25 (Task 5 deletes it).
- § 3 Ask-Gibbs-anywhere: unchanged engine behaviour. Browser pass item 7.
- § 2.2 for scripts: Task 4 (wired, phones keep the 3D).
- § 6 check 1: Tasks 2 and 3 (claims module, `checkPlantStory`, `checkPlantYourTurn`, poison).
- § 6 check 3: Task 2 (words match) and Task 6 (hash, stale, orphans, no caption-only).
- § 6 check 5: unchanged label caps (validate:stage) and Task 8 perf and browser pass.
- User requirements: live-number narration (Task 2 `narrationNumberProblems`); named claims (feed share, 1-in-6 to 1-in-10, E-100 vs bubble point corrected, rise > 80 K, bottoms carry PG); analytics and first win (Task 5 source check); workbenchTab decision (Task 4); audio by the controller without printing the key (Task 6); optional follow-ups (Task 7); perf and browser only after asking (Task 8); housekeeping (Global Constraints, Task 0); PR without merge (Task 8).

**Placeholder scan:** every code step has its code. Every command has its expected output.

**Type consistency**
- `say`, `PLANT_LIMIT_TEXT`, `coolingWaterAt`, `baselineResult`: defined in Task 2 and used in Tasks 3–5.
- `StoryClaim` / `ClaimContext`: Task 2. `PLANT_YOUR_TURN_CLAIMS` reuses them in Task 3.
- `checkScriptClaims` / `narrationNumberProblems` / `walkthroughStates`: Task 2. `checkPlantYourTurn` uses them in Task 3.
- `YourTurnChallenge.followUp` / `restore` / `claims` / `cutLabel` / `restoreLabel` / `prompt` / `detail`: Task 3, used in Task 5.
- `scoreYourTurn` returns `YourTurnRow` with `before` and `after` strings: Task 3, used in Task 5.
- `YourTurnPhase`: Task 5 sheet, used by PlantArena.
- `PLANT_SCRIPT_TABS`: Task 4. The follow-up's `'operate'` is in it.
- Readout keys used in scripts (`r100.poLeftPct`, `r100.adiabaticRiseK` and PR 1's keys) exist after Task 1.
- Part ids used (`r100`, `r100:impellers`, `r100:cooling_jacket`, `r100:feed_diptube`, `e100`, `e100:bundle`, `v102`, `v102:inlet_device`, `v102:mesh_pad`, `t101`, `t101:condenser`, `t101:reboiler`) are all in `plantStageParts()`.
- Highlights are only on r100 and e100 parts (`HIGHLIGHTABLE_UNITS`).
