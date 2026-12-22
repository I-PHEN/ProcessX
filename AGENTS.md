# ProcessX — Agent Handoff & Engineering Guide

> Keep this file short, factual, and up to date as batches ship. Any coding agent (Antigravity, Claude Code, Codex, Cursor) should read this first before editing code.

## 1. What ProcessX Is
Browser-native, offline-capable 3D process plant & digital-twin engine with first-principles TypeScript solvers (~0.2 ms locally), procedural 3D cutaways, Equipment Autopsy fault drills (33 cases), server-replayed Shift of the Day (5 drills), Daily Predict (24 questions), and **Gibbs** — a voice-first engineering tutor whose numbers are deterministically verified against the live physics solvers.

- **Live production URL:** `https://processx-six.vercel.app` (Vercel; Neon Postgres, Better Auth passkey/Google/Gmail email-link, Gemini API + TTS).
- **Strategy & roadmaps:**
  - Master vision & SlayHacks/AccessED/CYAC strategy: `docs/processx-master-vision.pdf`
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
  - `/home`, `/plants`, `/labs`, `/me`, `/predict`, `/plant`, `/lab` (`T-101`), `/lab/[equipment]` (`distillation`, `heat-exchanger`, `cstr`, `pump`, `flash-drum` — all 5 unlocked with `access: 'free'`)
  - APIs (`src/app/api/`): `/api/tutor`, `/api/tts`, `/api/stt`, `/api/feedback` (`POST` + secret-protected `GET`), `/api/events`, `/api/predict`, `/api/account/*`, `/api/cron/daily`
- **Physics solvers & plant modules (`src/lib/`):**
  - `distillation/`, `heatExchanger/`, `cstr/`, `pump/`, `flash/`, `plant/` (connected train + tank farm + living plant + Shift of the Day + guided stage `stageAnchors.ts`, `stageReadouts.ts`, `stageChemicals.ts`, `storyClaims.ts`)
  - `gibbs/engine.ts` — shared Gemini tool loop, deterministic number checker & catch-and-rewrite verifier
  - `arena/equipmentRegistry.ts` — live lab catalog (`T-101`, `E-100`, `P-100`, `R-100`, `V-102`)
  - `three/` — `cameraGuard.ts` (with `cacheColliderBoxes` + `maxEyeY` + no-snap clamp), `pipingKit.ts`, `flangeGeos.ts`, `chemicalParticles.ts`, `staticBatcher.ts`, `studioEnvironment.ts`
  - *(Legacy unused dirs queued for Stage 2 cleanup: `src/lib/agent`, `src/lib/engine`, `src/lib/flowsheet`, `src/lib/plants` — do NOT delete `src/lib/design/tokens.ts`, which `ThemeToggle.tsx` and arena UI import.)*
- **3D stage & models (`src/components/three/`):** `ModelStage.tsx`, `PersistentStageProvider.tsx`, `StageCameraGuard.tsx`, `models/{PlantBay,CentrifugalPump,CstrReactor,DistillationColumn,ShellAndTube,FlashDrum,TankFarm,Piping}.tsx`
- **Gibbs UI:** `src/components/lab/GibbsVoiceBar.tsx`, `src/components/arena/CinematicCaptionOverlay.tsx`
- **Offline PWA:** `public/sw.js` (currently shell-only; Stage 1C upgrades to full precache Airplane Mode)

## 4. Verification Commands
Run the relevant checks before every commit:
- Typecheck & lint: `npm run typecheck`, `npx eslint <changed-files>`
- Core validators (21 suites in `scripts/validate-*.ts`):
  - `npm run validate:stage`, `npm run validate:audio`, `npm run validate:ar`, `npm run validate:walkthrough`, `npm run validate:piping`, `npm run validate:camera`
  - `npm run validate:plant`, `npm run validate:pump`, `npm run validate:tanks`, `npm run validate:cstr`, `npm run validate:exchanger`, `npm run validate:column`, `npm run validate:flash`
  - `npm run validate:front-door`, `npm run validate:accounts`, `npm run validate:predict`, `npm run validate:week`, `npm run validate:living`, `npm run validate:missions`, `npm run validate:guides`
- Gibbs & security tests: `npm run test:gibbs`, `npm run test:poison`, `npm run perf:budget`

## 5. Active Unified Roadmap Status
- **Stage 0 (Done — pushed):** Rebased `main` cleanly onto `origin/main` (PRs #29 & #30), committed feedback reader + vision/research docs.
- **Stage 1A (Done — `3f77758`):** Unlocked `P-100` & `V-102`, removed dead `vr-bay` stub, fixed `P-100` eccentric reducer (`AXIS_Y`), `riserB`, discharge throat, flange faces, `P100_PLANT_SCALE = 1.25` & tighter `/lab/pump` presets, ported remaining `claude/plant-phone-smooth` optimizations, fixed `validate:stage` under Bun via `flangeGeos.ts`.
- **Stage 1B (Done — SlayHacks Dec 22–25):**
  1. *(Done)* Visible Gibbs Math Receipt + Guided Stage PR 3 (clickable solver-truth receipt + catch-and-rewrite pill across all 6 Gibbs endpoints; Flash-first + `GIBBS_MODEL_TIER` switchability; plant Gibbs persona, word brief, code-enforced Show/Try/Teach tools, natural status line).
  2. *(Done)* Procedural Physics Audio + Deep Gibbs UI Integration (calibrated zero-asset Web Audio synth verified in headless Chromium via `AnalyserNode` for `P-100` cavitation gravel, `T-101` flooding chug/weeping, `R-100` boiling rumble + PSV shriek, `/plant` focus-weighted mix; auto-ducked under Gibbs; shared `src/lib/gibbs/environment.ts` gives Gibbs full screen + acoustic awareness and direct control over audio, Full View, workbench/inspector, baseline compare, mode switching, and `P-100`/`V-102` `isolate`/`ghost`/`flow`/`heat`/`pidTags` parity across all 6 arenas).
  3. *(Done)* Grounded Spatial Tabletop AR for `T-101` cutaway (`src/lib/ar/{arPhysics,arEnvironmentLight,arSpatialProbe,visualInertialTracker,t101ArConfig,useWebXrArSupport}.ts`, lazy code-split `T101ArCanvas.tsx`, zero-blur `T101ArOverlay.tsx`, `playSkidLandingThud` in `physicsAudio.ts`): WebXR ARCore hit-test + `light-estimation`, plus Visual-Inertial Planar Surface Tracking (accelerometer gravity lock + 2-level pyramidal LK optical flow + 4-DOF RANSAC plane solver + keyframe NCC anchor re-lock) for non-ARCore phones such as Samsung Galaxy A03s; rigid-body gravity drop settling + elastomeric pad compression + cantilever sway + landing thud; real directional `<shadowMaterial>` catcher + dynamic contact AO; adaptive room photometric lighting; flooding hydraulic shudder; 10 Hz center-screen Aim-to-Probe X-ray scanner with 3D probe beacons & proximity Auto-X-Ray; `validate:ar` suite.
  4. *(Done)* Mobile & Unit-Lab Polish: 2-row responsive `<header>` in `ArenaHeader.tsx` (eliminating phone overlap over Back/Switcher & mobile drawer offsets), unified open-air plant yard + wide `PLANT_HALL` panning bounds across all 5 unit labs in `ModelStage.tsx` (fixing `T-101` wall/ceiling panning glitches), `px-plant-arena` live-blur removal on `EquipmentArenaShell.tsx` + `.backdrop-blur-md`/`sm`, `isLowEndMobile` DPR scaling (0.82 initial, auto step-down to 0.72), `IdleShaderPrecompile` + `FrameCadenceGovernor` enabled for all labs, and lighter `DistillationColumn` particle counts under `lowPower`.
- **Stage 1C (Next):** True Offline Airplane Mode (`public/sw.js` precache), share-card verification, CI/benchmark proof assets & submission.
- **Stage 2 (Post-Dec 25):** Prune legacy FlowSheet dirs, set Vercel `CRON_SECRET` & `VAPID_*` + custom domain, AccessED submission, vertical clips, Biodiesel Partner #1 call.
- **Stage 3 (Jan–Feb 28, CYAC 2027):** Guided Stage PRs 4–5, Biodiesel Line #1 reusable JSON pack + 3 real Autopsies, Ollama on-prem LLM adapter, iPhone AR (App Clip + USDZ fallback) & lightweight Plant AR, Control Room view, 30–100 student pilot.
- **Stage 4 (March 2027+):** Compressor/Absorber/PFR + Gas Plant, Classes w/ join codes (V4), AI P&ID/SOP intake, ESP32/SCADA live deltas.
