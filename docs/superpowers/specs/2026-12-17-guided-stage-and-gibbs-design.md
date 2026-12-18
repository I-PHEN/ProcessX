# Guided stage, lab overviews and a smarter Gibbs — design

Date: 2026-12-17 · Status: approved in brainstorming, awaiting written review
Follows: Phase 3 piece 1 ("Start with Gibbs", PR 24). Lecturer mode stays in V4. AR stays Phase 6.

## 1. Why

The current plant walkthrough tells a cooling-water story that does not explain what the plant *is*. Labs have long chapters but no short front door. Gibbs reaches for tools before he thinks: asked "tell me about the plant", he opened the sliders and the chat showed "Reading T-101…". His prompt tells him to call tools immediately, reply "punchy", and read raw telemetry; his camera tool also switches the side panel; the lightest model is tried first.

Goal: every walkthrough gives students direction and the highest educational value, matches the 3D exactly, and Gibbs behaves like a calm senior plant engineer standing next to the student.

## 2. Approach: one shared stage language

One small set of stage actions drives both the recorded walkthroughs (timed to the voice) and Gibbs (as his tools). Anything a walkthrough can show, Gibbs can show in conversation. New lab overviews are scripts, not new code. This extends the existing director engine (`src/lib/arena/useDirectorEngine.ts`, `DirectorBeat` in `src/lib/arena/directorTypes.ts`), which already has `cameraPreset`, `shellMode`, `colorMode`, `targetPartId`, `overlays` and `inputPatch`.

### 2.1 The eight stage actions

| Action | Effect | Status |
|---|---|---|
| `flyTo(unit or view)` | Camera glides to a unit or the whole plant | exists (`cameraPreset`), tidied |
| `openUp(unit, cutaway or glass)` | See inside | exists (`shellMode`) |
| `pointAt(partId)` | Part glows, rest dims | exists (`targetPartId` / `highlightedPartId`) |
| `pinLabel(partId, readout)` | Tag anchored to a part in 3D; its value is a live solver readout, never typed text | **new** |
| `showChemicals(streams)` | Coloured particles in pipes and vessels by chemical (PO orange, water blue, PG green; methanol and light/heavy keys get their own palette entries). Mix follows the solver, so PO visibly turns into PG in R-100 and PO-rich vapour leaves V-102's top | **new, centrepiece** |
| `colourBy(mode)` | Heat-map modes (temperature, conversion, flooding…) | exists (`colorMode`) |
| `changeControl(patch)` | A slider moves by itself and the plant answers | exists (`inputPatch`) |
| `compare()` | Before / now card | exists (baseline pin) |

Rules:
- One step = one idea. A step may combine actions, but all serve one sentence of narration.
- Max 3 pinned labels and one highlighted part per step.
- When a step ends, labels clear and particles fade back to the step's baseline; nothing accumulates.
- Labels read from the solver result through a typed readout key (e.g. `r100.conversion`), formatted by one shared formatter.
- Phones: particle count scales down by screen size and device class; `perf:budget` draw calls unchanged (home 273, plant 232).

`DirectorBeat` gains `labels?: LabelSpec[]` and `chemicals?: ChemicalFlowSpec`. Both are optional so existing scripts keep working.

### 2.2 The side panel is no longer tied to the camera

Flying to a unit never opens the workbench. The workbench opens only when a control is changed (by the student, a script's `changeControl`, or Gibbs after a yes).

## 3. The plant story: "Follow one molecule"

About 3 minutes, 7 stops. Each stop says what happens here and why this unit must exist. The numbers below are baseline values from `solvePlant(BASELINE_PLANT_INPUT)`; on screen they are always live.

| # | Stop | Stage | Narration gist |
|---|---|---|---|
| 1 | The job | Whole plant; chemicals on (orange + blue in, green out) | This plant makes propylene glycol. One reaction: PO + water → PG. Let's follow one PO molecule. |
| 2 | R-100: the reaction | flyTo R-100, openUp, chemicals inside; label conversion (≈ 88 %) | PO meets water with an acid catalyst; about ten minutes of residence time (≈ 625 s) converts nearly nine in ten. A stirred tank keeps every corner the same. |
| 3 | R-100: the heat | colourBy temperature; labels heat released (≈ 960 kW), reactor T (≈ 75 °C); pointAt jacket | The reaction releases nearly a megawatt; left alone it would climb ≈ 95 °C. About two-thirds of the heat warms the cold incoming feed (≈ 630 of 965 kW); the jacket removes the rest (≈ 335 kW). Cold feed is part of the cooling. |
| 4 | E-100: cool it | flyTo E-100, cutaway tubes; labels hot in → out (≈ 75 → 52 °C) | The effluent is too hot for a vacuum step. E-100 brings it to ≈ 52 °C so it does not boil violently in V-102. |
| 5 | V-102: catch leftover PO | openUp V-102; orange vapour leaves the top; label vapour fraction | About one in eight PO molecules did not react. In V-102 the pressure drops and the lightest material (leftover PO, some methanol) flashes off: a cheap first cut. |
| 6 | T-101: separate the product | openUp T-101; light material rises, green falls; label PG (≈ 3,100 kg/h) | The column finishes the job: light leftovers go out the top, PG and water fall to the bottom — the product stream. |
| 7 | Your turn | Whole plant; cooling-water control glows | Everything is linked. Cut the cooling water and predict what happens downstream before you look. |

**Your turn (replaces the current feed ×1.25 flooding challenge):**
1. The student predicts: reactor hotter? More vapour in V-102? Column off spec?
2. They make the change.
3. Gibbs walks the knock-on effects back through the same stops, using live numbers.
4. They restore the cooling water to finish.

The cooling-water upset beats in the current `PLANT_WALKTHROUGH` become the your-turn follow-up script. They are no longer the main story.

Ask-Gibbs-anywhere stays: barge-in pauses, answers in context (`walkthroughStep` in his context), then resumes from the saved offset.

## 4. Lab overviews

Each of the five labs (distillation, heat exchanger, CSTR, pump, flash) gets the same front door:
- one "Start with Gibbs" button on opening the lab;
- 2–3 minutes in 4–5 stops, ending in a your-turn;
- the existing long chapters offered afterwards as **Go deeper**.

The arc is always: what it is for → how it works inside → the one number that matters → the one way it goes wrong.

| Lab | Stops | Your turn |
|---|---|---|
| Distillation | Split by boiling point → trays where vapour and liquid meet → condenser/reflux and reboiler → reflux trade-off (purity vs energy) → flooding | Raise boilup; predict purity and flooding |
| Heat exchanger | Heat between streams that never touch → tubes, shell, baffles → counter- vs co-current → U·A·ΔT → fouling | Add fouling; predict outlet T |
| CSTR | Time and mixing to react → impeller, baffles, jacket → residence time and conversion → heat-generated vs heat-removed curves → runaway | Cut coolant; predict stability |
| Pump | Give liquid pressure → impeller into volute → pump curve meets system curve → affinity laws → NPSH / cavitation | Drop suction level; predict cavitation |
| Flash | One quick split by pressure drop → inlet vane, pool, mesh pad → vapour fraction vs P and T → vapour velocity sets diameter → carry-over | Deeper vacuum; predict vapour fraction and carry-over |

The colour language is shared across labs: chemical colours as in the plant, light/heavy keys in the column and flash drum, hot red and cold blue in the exchanger.

## 5. The new Gibbs

### 5.1 Persona: senior plant engineer
- Calm and plain-spoken.
- 2–4 sentences by default; longer only when asked ("explain properly").
- Why first, then the number.
- Each reply ends with either one quick question back or one offer ("Want me to show you?"), never both.
- Says "the model doesn't cover that" rather than guessing.
- Never reads raw variable names aloud (says "the reactor runs at 75 °C", not "T_R100 = 74.57").

### 5.2 Plant brief instead of a telemetry dump
Built server-side from the solved plant, in words:
- what each unit is doing now and why;
- what is off normal (warnings, alarms);
- what the student changed versus baseline;
- the current walkthrough stop, if any.

The facts come from the same checked claims the scripts use (section 6.1), so story and Gibbs cannot disagree. Numbers appear only with units and sensible rounding.

### 5.3 Tools = stage actions, in three tiers
- **Show** (free use while talking): flyTo, openUp, pointAt, pinLabel, showChemicals, colourBy.
- **Try** (only on explicit request or after an offer the student accepts): changeControl, compare. Every change is reversible with "put it back" (restore the pre-change snapshot).
- **Teach**: ask a check question; play a walkthrough stop ("let me play you the R-100 part").

The workbench-tab parameter is removed from the camera tool. Tier rules are enforced in code, not only in the prompt:
- a `changeControl` call without an accepted offer or explicit request in the last user turn is rejected and returned to the model as "ask first";
- during a paused walkthrough, Try tools are disabled.

### 5.4 Status line
The fixed "Reading T-101…" opening line is removed. While a tool runs, the chat shows a short natural line derived from the actual action ("Looking at the reactor…"), cleared as soon as text streams.

### 5.5 Model
Stays on the free tier.
- Order changes to Flash first, Flash-Lite as fallback.
- A `GIBBS_MODEL_TIER` setting (`free` default, `strong` later) picks the model list without code changes.
- The guest question gate (`src/lib/server/gibbsGate.ts`) is unchanged.

### 5.6 Labs
Every lab's Gibbs gets the same persona, tiers and status line, with its own lab brief and its own stage actions.

## 6. Checks

1. **Claims vs physics.** Each script step's factual claims are listed beside a solver assertion (extending `scripts/validate-walkthrough.ts`). Examples: the feed takes the larger share of heat removal; unreacted PO is between 1-in-6 and 1-in-10; E-100 outlet is below V-102's feed bubble point. A model change that falsifies a claim fails the check.
2. **Stage references are real.**
   - Every unit, part id, label readout key and chemical stream in a script exists in that lab's 3D model and result type.
   - Every `changeControl` value is inside its slider range.
3. **Voice matches text.** The existing audio manifest text-hash check covers the new scripts. Changed narration without re-recording fails.
4. **Gibbs behaviour (advisory).**
   - About 20 typical questions are run against the free model, asserting behaviour, not wording:
     - "tell me about the plant" uses Show tools only and never opens the workbench;
     - "what if I cut the cooling water?" offers before changing;
     - no number in a reply that is absent from the brief;
     - length limits hold.
   - Reported, not deploy-blocking, because model output varies. The tier enforcement in 5.3 is tested deterministically and does block.
5. **Phones stay fast.** `perf:budget` unchanged, plus particle and label caps checked at 375 px.
6. **Hands-on pass per PR.** Play each walkthrough at phone size in the browser and confirm:
   - the camera lands on the right unit;
   - labels sit on the right parts;
   - barge-in pauses and resumes.

## 7. Build order (each its own PR)

1. Stage actions: `pinLabel`, `showChemicals`, camera/workbench decoupling, readout keys, checks 2 and 5.
2. New plant story + your-turn, recorded audio, check 1 for the plant.
3. New Gibbs on the plant: persona, brief, tiered tools, status line, model order and `GIBBS_MODEL_TIER`, checks 4.
4. CSTR and distillation overviews (+ their Gibbs).
5. Heat exchanger, pump and flash overviews (+ their Gibbs).

## 8. Out of scope
- Lecturer mode (V4).
- AR (Phase 6).
- A paid model; only the switch is built.
- Rewriting the existing long chapters; they stay as Go deeper.
- Hydrogen-plant labs (Phase 4/5) will reuse this stage language but are not designed here.
