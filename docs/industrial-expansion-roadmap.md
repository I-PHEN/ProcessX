# ProcessX — Industrial Expansion Roadmap (Batches 1–4)

Concise handoff guide for agents implementing the next batches. Read [AGENTS.md](../AGENTS.md) for invariants, codebase map, and verification commands.

## Guiding Principles
1. **Speed & smoothness are #1** — target 60 fps on desktop and a steady 30 fps cadence on phones. Keep one persistent WebGL `<Canvas>`, zero `backdrop-filter` blur over animated 3D on mobile/coarse pointers, and zero React `setState` inside `useFrame`.
2. **Deterministic physics truth** — every walkthrough claim, pinned readout, failure consequence, and Gibbs numeric claim must be computed and checked against the real TypeScript solvers, never hard-coded or hallucinated.
3. **Every feature connects to the bigger picture** — build reusable industrial capabilities aimed at real operator training and digital twins (starting with the Ghana Biodiesel Partner #1 reuse map in [processx-master-vision.pdf](processx-master-vision.pdf)), without isolated gimmicks or trying to build everything at once.

---

## Batch 1 — Done (`2659e70`, `66d3275`)
1. **Mobile pointed-part overlap fix** across all 5 unit labs (`SpatialCallout.tsx` anchor-dot-only on `< 768px`, `inspectorOpen` bottom framing inset in `ModelStage.tsx` / `PersistentStageProvider.tsx`, compact `30dvh` collapsible `*Inspector.tsx` sheets with inline `Ghost` & `Isolate` toggles).
2. **Legacy directory cleanup** (removed `src/lib/agent`, `src/lib/engine`, `src/lib/flowsheet`; relocated active thermo & colormap modules into `src/lib/distillation/thermo/` and `src/lib/three/colormaps.ts`).
3. **Shared Industrial Block Contract (`src/lib/machine/`):**
   - `MachineBlockSpec`, typed ports (`material` / `thermal` / `shaft` / `electrical`), `PlantPackSpec` graph validator (`validatePlantPackGraph`), `UniversalAcousticChannels` → `PhysicsAudioEngine` mapper, and `UniversalGibbsAdapter` auto-discovered by `/api/tutor`.
   - Optional air-gapped Ollama/OpenAI-compatible backend (`GIBBS_LLM_PROVIDER=ollama`, `GIBBS_OLLAMA_URL`, `GIBBS_OLLAMA_MODEL`) in `src/lib/gibbs/engine.ts`.
   - All 5 live units wrapped in `src/lib/machine/blocks/{pump,cstr,distillation,heatExchanger,flash}Block.ts`.
   - Zero-blur `<FailureConsequencePanel />` with 1-tap Break-It presets & live repair $/downtime across all 5 unit workbenches.
   - Verified by `npm run validate:blocks` and documented in [adding-a-machine-block.md](adding-a-machine-block.md).

---

## Batch 2 — Next: Grounded Single-Unit Walkthroughs (Guided Stage PRs 4–5)
Build on [2026-12-17-guided-stage-and-gibbs-design.md](superpowers/specs/2026-12-17-guided-stage-and-gibbs-design.md) (PRs 1–3 are already shipped on `/plant`).

Goal: make single-equipment walkthroughs across `T-101`, `E-100`, `R-100`, `P-100`, and `V-102` (and ready for Batch 3 machines) genuinely engaging, grounded, and clear:
- **Teardown & anatomy (`explode`):** Gibbs opens the unit with `explode` to name and tour each internal part in context.
- **Spotlight focus (`ghost` / `isolate` + `pointAt`):** While explaining how each component works, Gibbs ghosts surrounding casing/parts so the active part stands out clearly and explains its exact physical function.
- **Live pinned readouts (`pinLabel`) & Break-It prediction:** Pin real solver values onto 3D anchors (following the `stageReadouts` / `stageAnchors` pattern), step through a safe fault/stress moment (or ask the learner to predict what breaks next), and verify every spoken/written claim deterministically (`storyClaims` + `validate:stage` / `validate:walkthrough`).
- **Guardrails:** Keep Show / Try / Teach tool boundaries (code-enforced Try gate), mobile-safe callout framing, and 30 fps phone smoothness.

---

## Batch 3 — After Batch 2: New Reusable Industrial Machines on `MachineBlockSpec`
Expand ProcessX beyond strictly chemical engineering into broader industrial operations using the 4-step workflow in [adding-a-machine-block.md](adding-a-machine-block.md). Reuse `MachineBlockSpec`, `<FailureConsequencePanel />`, `UniversalAcousticChannels`, and `/api/tutor` auto-discovery instead of duplicating monolithic workbenches or API routes.

- **P0:**
  - *(Done)* `D-101` Gravity Decanter / Phase Separator at `/lab/decanter` (biodiesel over glycerol: Stokes settling with a plate pack, emulsion band, interface level control; `npm run validate:decanter`). Captions only until its story is recorded with `npm run generate:overview-audio`; Lab and Quiz modes, no Autopsy cases yet.
  - Biodiesel Reaction Pack (reusing `R-100`, `E-100`, `P-100`, `V-102` alongside `D-101`)
- **P1:**
  - `B-101` Industrial Steam Boiler — **Done**: D-type water-tube, `src/lib/boiler/`, `/lab/boiler`, four Break-It presets (low water, scaled tubes, blocked relief, starved burner), scale story. Left for later: story voice recording, lab card picture, Autopsy cases, spatial probe. Plan: [2026-12-23-batch-3-boiler-lab.md](superpowers/plans/2026-12-23-batch-3-boiler-lab.md)
  - `K-101` Centrifugal Gas Compressor — **Done**: `src/lib/compressor/`, `/lab/compressor`, all four modes, four Break-It presets (surge, blocked strainer, stonewall, motor overload). Its ports carry whole gas streams (`result.streams`), ready for the solver that joins machines. Left for later: lab card picture, `perf:budget` entry.
- **P2:**
  - `CT-101` Cooling Tower / `RO-101` Reverse Osmosis Utility Skid (plant-wide industrial utilities)

**Done criteria per new machine:**
- Pure headless solver & schema under `src/lib/<unit>/` (zero React/R3F/DOM imports).
- Block adapter under `src/lib/machine/blocks/<unit>Block.ts`, registered in `src/lib/machine/registry.ts`.
- At least 3 real Break-It stress presets passing `npm run validate:blocks` (normal baseline `$0` / `0 h`, every preset triggers real `trip` or `damage` with positive repair cost/downtime and clamped audio).
- Procedural 3D cutaway under `src/components/three/models/` respecting `perf:budget`.
- Grounded Gibbs + Autopsy/Walkthrough integration.

---

## Batch 4 — Deferred (Do NOT Start Yet)
Wait until explicitly requested after Batches 2 and 3 ship:
- Customer #1 (Ghanaian Biodiesel Partner) declarative JSON `PlantPack` deployment.
- On-premise air-gapped Ollama factory employee-training rollout.
- AI P&ID / SOP intake pipeline with CI physics proof gate.
