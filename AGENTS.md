# ProcessX — Agent Handoff & Engineering Guide

> Keep this file short, factual, and up to date as batches ship. Any coding agent (Antigravity, Claude Code, Codex, Cursor) should read this first before editing code.

## 1. What ProcessX Is
Browser-native, offline-capable 3D process plant & digital-twin engine with first-principles TypeScript solvers (~0.2 ms locally), procedural 3D cutaways, Equipment Autopsy fault drills (33 cases), server-replayed Shift of the Day (5 drills), Daily Predict (24 questions), and **Gibbs** — a voice-first engineering tutor whose numbers are deterministically verified against the live physics solvers.

- **Live production URL:** `https://processx-six.vercel.app` (Vercel; Neon Postgres, Better Auth passkey/Google/Gmail email-link, Gemini API + TTS).
- **Strategy & roadmaps:**
  - Master vision & SlayHacks/AccessED/CYAC strategy: `docs/processx-master-vision.pdf`
  - Industrial expansion & batch roadmap (Batch 1 done; Batch 2–3 next; Batch 4 deferred): `docs/industrial-expansion-roadmap.md`
  - Adding new machine blocks: `docs/adding-a-machine-block.md`
  - Guided stage & smarter Gibbs design spec: `docs/superpowers/specs/2026-12-17-guided-stage-and-gibbs-design.md`
  - Phase 3 comeback loop spec: `docs/superpowers/specs/2026-12-16-phase-3-comeback-loop-design.md`

## 2. Non-Negotiable Invariants
1. **Speed & smoothness are #1** — never trade 60 fps (desktop) or 30 fps steady cadence (phones) for visual fluff.
   - Keep one persistent WebGL `<Canvas>` (`src/components/three/PersistentStageProvider.tsx`).
   - Zero runtime shader recompiles: allocate materials/geometries once in `useMemo` (with `useSafeDispose`); animate via uniforms or `InstancedMesh` matrices in `useFrame`.
   - Zero React `setState` inside `useFrame`.
   - No live `backdrop-filter` blur over animated 3D on mobile/coarse pointers (`.px-plant-arena` in `src/app/globals.css`).
   - Respect `perf:budget` draw-call and triangle budgets.
2. **Deterministic physics truth** — every mission answer, Daily Predict answer, Shift of the Day score, walkthrough claim (`storyClaims.ts`), and Gibbs numeric claim (`src/lib/gibbs/engine.ts`) is computed/checked against the real TypeScript solvers, never hard-coded or hallucinated.
3. **Headless validators must stay R3F-free** — pure Three.js geometry helpers imported by `src/lib/three/pipingKit.ts` live in pure `.ts` modules (e.g., `src/lib/three/flangeGeos.ts`), never in React/R3F `.tsx` files, so Bun CLI validators never pull `@react-three/fiber`.
4. **Windows PowerShell 5.1 shell note** — use `;` and `$LASTEXITCODE`, never bash `&&` chaining. Never read, print, or commit `.env*` secrets.

## 3. Codebase Map
- **Routes (`src/app/`):**
  - `/` (hero cover; `src/proxy.ts` redirects signed-in `px_home=1` users straight to `/home` unless `/?intro=1`)
  - `/home` (one next step, today, news from your plant), `/labs` (two plants and every machine; `/plants` leads here), `/me`, `/predict`, `/plant`, `/power` ("Keep the lights on": steam power station and a 100-second evening game), `/lab` (`T-101`), `/lab/[equipment]` (`distillation`, `heat-exchanger`, `cstr`, `pump`, `flash-drum`, `decanter`, `boiler`, `compressor`, `turbine`, `generator`, `cooling-tower` — all unlocked with `access: 'free'`)
  - APIs (`src/app/api/`): `/api/tutor`, `/api/tts`, `/api/talk`, `/api/feedback` (`POST` + secret-protected `GET`), `/api/owner` (owners only), `/api/events`, `/api/predict`, `/api/account/*`, `/api/cron/daily`
- **Physics solvers & plant modules (`src/lib/`):**
  - `distillation/` (incl. `thermo/{species,pr,thermo}.ts`), `heatExchanger/`, `cstr/`, `pump/`, `flash/`, `decanter/` (D-101, not part of the plant train), `plant/` (connected train + tank farm + living plant + Shift of the Day + guided stage `stageAnchors.ts`, `stageReadouts.ts`, `stageChemicals.ts`, `storyClaims.ts`)
  - `boiler/` (B-101 water-tube boiler: IAPWS steam, combustion, furnace, drum, tube metal, trips; `layout.ts` drives the 3D; not part of the plant train)
  - `compressor/` (K-101 gas compressor: `gas.ts` real-gas properties on their own, `map.ts` performance curve, `surge.ts` Greitzer cycle, `solver.ts` steady state; not part of the plant train)
  - `turbine/` (ST-101: Stodola flow, row-by-row expansion, governor and overspeed), `generator/` (G-101: load angle, grip, pole slip, heat), `coolingTower/` (CT-101: draught, packing, salt and crust, frost): the power station's three machines as labs of their own, not part of the station's solver. `npm run validate:power-labs`
  - `machine/partCatalog.ts` (`definePartCatalog`: one table gives a lab its parts, anchors and notes) and `arena/episodes.ts` (guide episodes from plain data): start here for the next machine
  - `machine/` (`blockSpec.ts`, `acousticChannels.ts`, `gibbsAdapter.ts`, `registry.ts`, `blocks/{pump,cstr,distillation,heatExchanger,flash,decanter,boiler,compressor,turbine,generator,coolingTower}Block.ts`) — shared industrial block contract, Break-It failure economics, `PlantPackSpec` graph validator, universal audio channels, and auto-discovered Gibbs adapter (see `docs/adding-a-machine-block.md`)
  - `fluids/` — shared fluid library: `water` (IAPWS-IF97 water and steam to 800 °C, 1000 bar, refused near the critical point), `po-hydrolysis` (the PG plant's mixture), `benzene-toluene` (the column lab's Peng-Robinson). Every fluid states its range, sources and enthalpy zero, and throws `OutOfRangeError` outside it
  - `plantEngine/` — solves a plant written as data (`PlantPackSpec`): `stream.ts`, `unit.ts` (what a machine must provide), `graph.ts`, `solve.ts`, `units/` (PG machines, B-101, plain turbine, condenser, pump, mixer...), `packs/` (PG plant, Rankine cycle, boiler house). `/plant` still uses `solvePlant`. Design: `docs/superpowers/plans/2026-12-24-plant-engine.md`
  - `power/` — the steam power station: `air.ts` (moist air, cooling tower), `station.ts` (steady 40 MW cycle on the plant engine), `evening.ts` (the game: drum, governor, swing equation, district shedding, trips; seeded), `runner.ts`, `share.ts`, `live.ts` (one object the 3D reads every frame, written in place), `layout.ts`. Design: `docs/superpowers/plans/2026-12-25-power-plant.md`
  - `home/` — `nextStep.ts` (Home's one card), `labsView.ts` (which machines each Labs filter shows; a new plant or machine goes here), `carryOn.ts`, `totals.ts`. Pure rules, checked by `validate:front-door`. Home must not load a solver
  - `gibbs/engine.ts` — shared Gemini / optional Ollama OpenAI-compatible tool loop, deterministic number checker & catch-and-rewrite verifier
  - `arena/equipmentRegistry.ts` — live lab catalog (`T-101`, `E-100`, `P-100`, `R-100`, `V-102`, `D-101`, `B-101`, `K-101`, `ST-101`, `G-101`, `CT-101`)
  - `three/` — `cameraGuard.ts` (with `cacheColliderBoxes` + `maxEyeY` + no-snap clamp), `pipingKit.ts`, `flangeGeos.ts`, `colormaps.ts`, `chemicalParticles.ts`, `staticBatcher.ts`, `studioEnvironment.ts`
- **3D stage & models (`src/components/three/`):** `ModelStage.tsx`, `PersistentStageProvider.tsx`, `StageCameraGuard.tsx`, `models/{PlantBay,CentrifugalPump,CstrReactor,DistillationColumn,ShellAndTube,FlashDrum,GravityDecanter,SteamBoiler,GasCompressor,TankFarm,Piping}.tsx`, `models/power/` (station, river and night city; always dark, own sky, no yard; and `SteamTurbine`, `ElectricGenerator`, `CoolingTower` for their labs, on `labKit.tsx`)
- **Gibbs UI:** `src/components/lab/GibbsVoiceBar.tsx`, `src/components/arena/CinematicCaptionOverlay.tsx`
- **Feedback & the owner's page:** `src/lib/feedback/` (rules, the "just finished" moment raised by `useLabOverview` and `useFix`), `FeedbackAsk.tsx` (one question after a story or Fix case, in `ArenaBottomDock`), `FeedbackModal.tsx` (the short form). `/owner` and `/api/owner` answer 404 unless the signed-in, verified email is in `OWNER_EMAILS`; `src/lib/owner/` holds the rules and the weekly email, `src/lib/server/{owner,ownerStats,ownerReport,feedbackStore}.ts` the rest. Its dot plot (who used which feature, day by day) is `FeatureUse.tsx` on `src/lib/owner/use.ts`: a new feature gets a line in `FEATURES` and an event in `src/lib/analytics/events.ts`. What a hand repeats goes through `trackOnce`. Design: `docs/superpowers/specs/2027-01-02-owner-dot-plot-design.md`. Played by `scripts/playtest/owner.mjs`
- **Offline PWA:** `public/sw.js` v2 (True Offline Airplane Mode — Cache-First static/PMREM/chunks, Network-First pages, `PX_WARM_OFFLINE` idle warmer, `public/offline.html`)

## 4. Verification Commands
Run the relevant checks before every commit:
- Typecheck & lint: `npm run typecheck`, `npx eslint <changed-files>`
- Core validators (suites in `scripts/validate-*.ts`):
  - `npm run validate:blocks`, `npm run validate:parts`, `npm run validate:prove`, `npm run validate:fix`, `npm run validate:stage`, `npm run validate:audio`, `npm run validate:offline`, `npm run validate:walkthrough`, `npm run validate:piping`, `npm run validate:camera`
  - `npm run validate:fluids`, `npm run validate:power`, `npm run validate:power-labs`, `npm run validate:engine` (the PG plant from data against `solvePlant`, and steam cycles against textbooks)
  - `npm run validate:plant`, `npm run validate:pump`, `npm run validate:tanks`, `npm run validate:cstr`, `npm run validate:exchanger`, `npm run validate:column`, `npm run validate:flash`, `npm run validate:decanter`, `npm run validate:boiler`, `npm run validate:compressor`, `npm run validate:overviews`
  - `npm run validate:feedback` (with `TEST_DATABASE_URL` it also plays the routes, the owner's numbers and the weekly email)
  - `npm run validate:front-door`, `npm run validate:accounts`, `npm run validate:predict`, `npm run validate:week`, `npm run validate:living`, `npm run validate:missions`, `npm run validate:guides`
- Gibbs & security tests: `npm run test:gibbs`, `npm run test:poison`, `npm run perf:budget`

## 5. Active Unified Roadmap Status
- **Stage 0 (Done — pushed):** Rebased `main` cleanly onto `origin/main` (PRs #29 & #30), committed feedback reader + vision/research docs.
- **Stage 1A (Done — `3f77758`):** Unlocked `P-100` & `V-102`, removed dead `vr-bay` stub, fixed `P-100` eccentric reducer (`AXIS_Y`), `riserB`, discharge throat, flange faces, `P100_PLANT_SCALE = 1.25` & tighter `/lab/pump` presets, ported remaining `claude/plant-phone-smooth` optimizations, fixed `validate:stage` under Bun via `flangeGeos.ts`.
- **Stage 1B (Done — SlayHacks Dec 22–25):**
  1. *(Done)* Visible Gibbs Math Receipt + Guided Stage PR 3 (clickable solver-truth receipt + catch-and-rewrite pill across all 6 Gibbs endpoints; Flash-first + `GIBBS_MODEL_TIER` switchability; plant Gibbs persona, word brief, code-enforced Show/Try/Teach tools, natural status line).
  2. *(Done)* Procedural Physics Audio + Deep Gibbs UI Integration (calibrated zero-asset Web Audio synth verified in headless Chromium via `AnalyserNode` for `P-100` cavitation gravel, `T-101` flooding chug/weeping, `R-100` boiling rumble + PSV shriek, `/plant` focus-weighted mix; auto-ducked under Gibbs; shared `src/lib/gibbs/environment.ts` gives Gibbs full screen + acoustic awareness and direct control over audio, Full View, workbench/inspector, baseline compare, mode switching, and `P-100`/`V-102` `isolate`/`ghost`/`flow`/`heat`/`pidTags` parity across all 6 arenas).
  3. *(Paused & removed)* Tabletop AR for `T-101` was removed cleanly because budget gyro-less phones (e.g. Galaxy A03s) cannot run true environment-locked 6DoF SLAM in WebXR. Revisit natively on ARCore/LiDAR hardware (or WebXR VR for Quest) in Stage 3/4.
  4. *(Done)* Mobile & Unit-Lab Polish: 2-row responsive `<header>` in `ArenaHeader.tsx` (eliminating phone overlap over Back/Switcher & mobile drawer offsets), unified open-air plant yard + wide `PLANT_HALL` panning bounds across all 5 unit labs in `ModelStage.tsx` (fixing `T-101` wall/ceiling panning glitches), `px-plant-arena` live-blur removal on `EquipmentArenaShell.tsx` + `.backdrop-blur-md`/`sm`, `isLowEndMobile` DPR scaling (0.82 initial, auto step-down to 0.72), `IdleShaderPrecompile` + `FrameCadenceGovernor` enabled for all labs, and lighter `DistillationColumn` particle counts under `lowPower`.
- **Stage 1C (Done):** True Offline Airplane Mode (`public/sw.js` v2 with Cache-First static/PMREM/chunk caching, Network-First route caching, RSC-safe offline fallback, idle `PX_WARM_OFFLINE` warming in `ServiceWorkerRegister.tsx`, updated `public/offline.html` with cached lab pills, zero-blur `OfflineStatusPill`, offline-aware Gibbs messaging, and `validate:offline` suite covering SW + `/api/week/card` 1080×1080 PNG verification).
- **Stage 2 (In progress — Post-Dec 25):**
  1. *(Done)* Mobile Pointed-Part Overlap Fix across all 5 unit labs (`SpatialCallout.tsx` anchor-dot-only on `< 768px`, `arenaFrameInsets` `inspectorOpen` bottom inset shifting framing above compact `30dvh` collapsible `*Inspector` sheets with inline `Ghost`/`Isolate` toggles, hiding `ArenaBottomDock` behind mobile inspector).
  2. *(Done)* Legacy directory cleanup: relocated active thermo & colormap modules into `src/lib/distillation/thermo/` and `src/lib/three/colormaps.ts`; deleted dead `src/lib/agent/gemini.ts` and `src/lib/engine/flash.ts` and removed `src/lib/agent`, `src/lib/engine`, `src/lib/flowsheet`.
  3. *(Done)* Shared Industrial Block Contract (`MachineBlockSpec` in `src/lib/machine/`): typed `material`/`thermal`/`shaft`/`electrical` ports, `PlantPackSpec` graph validator, `UniversalAcousticChannels` → `PhysicsAudioEngine` mapper, `UniversalGibbsAdapter` with auto-discovery in `/api/tutor` + optional Ollama/OpenAI-compatible backend (`GIBBS_LLM_PROVIDER=ollama`), all 5 live units wrapped in `src/lib/machine/blocks/`, zero-blur `<FailureConsequencePanel />` with 1-tap Break-It presets & live repair $/downtime readout across all 5 workbenches, `validate:blocks` suite, and `docs/adding-a-machine-block.md`.
  4. *(Done)* `D-101` Gravity Decanter lab, the first Batch 3 machine: solver, block with 4 Break-It presets, 3D cutaway, guided story (captions only until recorded) and Gibbs through the universal adapter, which now follows a paused story and shares the `labStage.ts` tools. `validate:blocks` fails on camera views or part ids a lab does not have.
  5. *(Done)* `B-101` Steam Boiler lab at `/lab/boiler` on `MachineBlockSpec`: Explore mode only, scale story, no lab card picture yet.
  6. *(Done)* Parts bar in all 7 labs: tapping a part lights it, ghosts the rest and names it (`src/lib/arena/usePartSpotlight.ts`, `PartCard.tsx`, `src/data/*/partNotes.ts`), with a short-lived "Ask Gibbs about this part" that needs no AI. One welcome per lab, no tour after it; `E-100`'s story is wired in. Plan for the four modes: `docs/superpowers/plans/2026-12-24-modes-and-parts.md`.
  7. *(Done)* `K-101` Gas Compressor lab at `/lab/compressor`, all four modes: surge as a real cycle in time, with its own sound channels (`surgeThump`, `rotorWhine`). Story recorded; no lab card picture and no `perf:budget` entry yet.
  8. *(Done)* `ST-101` Steam Turbine, `G-101` Generator and `CT-101` Cooling Tower labs, all four modes, stories recorded, reached from `/power` too. Drawn card art in `globals.css`; no captured pictures yet. Every lab is now its own download (`src/components/lab/LabRoutes.tsx`): add a new lab there.
  9. *(Done)* Own feedback in the database, the private `/owner` page with its dot plot, and a Monday email to the owner. Needs `OWNER_EMAILS` in Vercel (and `CRON_SECRET` for the email).
  10. *(Next)* Set Vercel `CRON_SECRET` & `VAPID_*` + custom domain, AccessED submission, vertical clips, Biodiesel Partner #1 call, Guided Stage PRs 4–5 (`explode` → `ghost` → `pointAt`).
- **Stage 3 (Jan–Feb 28, CYAC 2027):** Guided Stage PRs 4–5, Biodiesel Line #1 reusable JSON pack + 3 real Autopsies, Ollama on-prem LLM adapter, iPhone AR (App Clip + USDZ fallback) & lightweight Plant AR, Control Room view, 30–100 student pilot.
- **Stage 4 (March 2027+):** Compressor/Absorber/PFR + Gas Plant, Classes w/ join codes (V4), AI P&ID/SOP intake, ESP32/SCADA live deltas.
