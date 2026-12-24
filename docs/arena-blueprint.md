# ProcessX 3D Equipment Arena Blueprint

This document locks in the canonical 5-zone interface contract, bottom dock layout, equipment registry, and WebXR invariants so every future unit operation (starting with **E-100 Shell & Tube Heat Exchanger**) reuses the exact same ProcessX UX grammar.

---

## 1. Canonical 5-Zone Arena Layout

Every equipment lab renders inside `EquipmentArenaShell` (`src/components/arena/EquipmentArenaShell.tsx`):

1. **Full-Bleed 3D Stage (`stageSlot`)**
   - Backed by `ModelStage` (`src/components/three/ModelStage.tsx`), `RoomEnvironment` PMREM lighting, `OrbitControls`, `CameraRig`, and direct click/hover part picking.
2. **Top Header (`ArenaHeader` — `src/components/arena/ArenaHeader.tsx`)**
   - **Left:** Back link to `/`, `ProcessXMark`, `"ProcessX"`, equipment tag pill (e.g. `T-101`, `E-100`), and `telemetrySlot` (single-row live process KPIs + spec badge).
   - **Center:** 4-mode pill switcher: `GUIDE | LAB | AUTOPSY | QUIZ`.
   - **Right:** `WORKBENCH` drawer toggle (with optional warning/delta badge), `ECO` low-power 60 FPS toggle, and `ThemeToggle`.
3. **Upper-Left Principle Aids Bar (`ArenaPrincipleAidsBar` — `src/components/arena/ArenaPrincipleAidsBar.tsx`)**
   - Shell display modes: `ASSEMBLED | CUTAWAY | GLASS`.
   - Equipment colormap selector (`colorModeOptions`: e.g. `REAL`, `BENZENE %` / `LMTD PROFILE`, `TEMP °C`).
   - Diagnostic toggles: `FLOW`, `HEAT`, `ISOLATE`, expandable `TEARDOWN` slider + presets (`teardownConfig`), and `BASELINE ↔ CURRENT` comparison flip when a baseline is pinned.
4. **Left Floating Inspector (`inspectorSlot`)**
   - Inspects the currently selected 3D subassembly (`tag`, `title`, `summary`, `detail`, `equation`, linked telemetry, provenance citations, `"Ask Gibbs"` button).
   - Collapses cleanly to a floating `INSPECTOR` pill at `left-3 top-[142px]`.
5. **Right Docked Workbench Drawer (`workbenchSlot`)**
   - Mode-driven drawer (`GUIDE` chapters, `LAB` operate sliders + 2D engineering chart + 3-tier provenance drawer, `AUTOPSY` fault diagnosis & rescue, `QUIZ` mastery challenges).
6. **Bottom Center Dock (`ArenaBottomDock` — `src/components/arena/ArenaBottomDock.tsx`)**
   - **Always preserved across every equipment lab**, centered across the free canvas (`left-3`, `lg:right-[396px]` when drawer is open, `right-3` when closed):
     - `copilotSlot` (**Gibbs**: one button to talk, a pencil to write. A talk runs until the student ends it; `useTalking()` tells every other bar to step aside).
     - **Camera Preset Rail** (`cameraPresets`, `activePresetId`, `onSelectPreset`) stacked directly below the copilot bar.

---

## 2. File Map & Contracts

- `src/lib/arena/types.ts` — Shared `ArenaMode`, `ArenaColorOption`, `ArenaTeardownConfig`, and `EquipmentCatalogEntry`.
- `src/lib/arena/equipmentRegistry.ts` — Canonical registry powering Cover Equipment Bay and `/lab/[equipment]` routing.
- `src/components/arena/EquipmentArenaShell.tsx` — Root 5-zone frame.
- `src/components/arena/ArenaHeader.tsx` — Top bar.
- `src/components/arena/ArenaPrincipleAidsBar.tsx` — Upper-left viewport diagnostic controls.
- `src/components/arena/ArenaBottomDock.tsx` — Bottom copilot + camera rail dock.
- `src/components/arena/EquipmentPreviewPage.tsx` — Architectural preview page for upcoming/roadmap equipment routes.
- `src/app/lab/page.tsx` & `src/app/lab/[equipment]/page.tsx` — Keeps `/lab` and `/lab?mode=*` working directly while routing `/lab/distillation` and upcoming units cleanly.

---

## 3. Recipe to Plug In Component #2 (`E-100` Shell & Tube Heat Exchanger)

1. **Deterministic Solver (`src/lib/heatExchanger/`)**:
   - Implement `schema.ts`, `solver.ts` (LMTD, ε-NTU, Bell–Delaware/Kern shell & tube ΔP, fouling factor $R_f$), `invariants.ts`, `compare.ts`, and `knowledge.ts`.
   - Mirror `scripts/validate-column.ts` & `scripts/poison-test.ts` with a heat-exchanger grid sweep and poison suite.
2. **3D Rig (`src/components/three/models/_v2/ShellAndTube.tsx` → `ModelStage.tsx`)**:
   - Wire `ShellAndTube` into `ModelStage.tsx` under `model.component === 'shell-and-tube'` and drive tube temperature/fouling colormaps, `FLOW`/`HEAT` overlays, `ISOLATE`, and `TEARDOWN` from the live solver state.
3. **Catalogs (`src/data/heat-exchanger/`)**:
   - Author `components.json`, `provenance.json`, `guide-chapters.json`, `autopsy-cases.json` (fouling, baffle bypass, plugged tubes, reversed flow), and `quiz-items.json`.
4. **Arena Component (`src/components/heatExchanger/HeatExchangerLabArena.tsx`)**:
   - Wrap inside `<EquipmentArenaShell>`, supplying:
     - `HeatExchangerTelemetryStrip` (`Q`, `LMTD`, `U`, `ΔP_shell`, `ΔP_tube`)
     - `colorModeOptions` (`REAL`, `TEMP °C`, `FOULING / U`) and exchanger `teardownConfig`
     - Exchanger `WorkbenchDrawer` with Operate sliders + axial $T(z)$–$Q$ profile chart + Provenance
     - `ComponentInspector` + `GibbsVoiceBar` with exchanger tool declarations
5. **Activate Route**:
   - Flip `heat-exchanger` in `src/lib/arena/equipmentRegistry.ts` to `status: 'live'`, `availableInLab: true`, and render `<HeatExchangerLabArena />` in `src/app/lab/[equipment]/page.tsx`.

---

## 4. WebXR / VR Readiness Invariants

- **True 1:1 metric scale** (`1 Three.js unit = 1 m`) on every 3D rig (already enforced in `DistillationColumn.tsx` and `_v2/ShellAndTube.tsx`), paired with an optional tabletop/life-size scale switch.
- **State decoupled from 2D DOM**: solver state, selected part, overlays, and Gibbs actions live in React/client state independent of DOM overlays so VR diegetic panels (`@react-three/uikit`) can bind to the same callbacks.
- **Voice-first Gibbs**: already hands-free (`GibbsVoiceBar` + `/api/talk` + `/api/tutor`), eliminating VR keyboard friction.
- **Stereo 72–90 Hz budget**: keep using `InstancedMesh` for repetitive hardware (trays, tubes, bolts) and reuse the `ECO` (`lowPower`) profile for mobile VR headsets (`@react-three/xr`).
