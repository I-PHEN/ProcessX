# CLAUDE.md

Start every session by reading these files in order:
1. [AGENTS.md](AGENTS.md) — non-negotiable invariants, codebase map, verification commands, and live roadmap status.
2. [docs/industrial-expansion-roadmap.md](docs/industrial-expansion-roadmap.md) — active Batch 1–4 plan (**Batch 1 done; Batch 2 & Batch 3 next; Batch 4 deferred — do not start Batch 4**).
3. [docs/adding-a-machine-block.md](docs/adding-a-machine-block.md) — 4-step workflow for adding new industrial machines on `MachineBlockSpec`.
4. [docs/superpowers/specs/2026-12-17-guided-stage-and-gibbs-design.md](docs/superpowers/specs/2026-12-17-guided-stage-and-gibbs-design.md) — Guided Stage PRs 4–5 design spec (Batch 2).

## Core Guardrails
- **Speed & smoothness #1:** 60 fps desktop / 30 fps steady phones; one persistent WebGL `<Canvas>`; zero `backdrop-filter` blur over animated 3D on mobile/coarse pointers; zero React `setState` inside `useFrame`.
- **Deterministic physics truth:** every walkthrough claim, failure cost, readout, and Gibbs number is computed and checked against the real TypeScript solvers — never hard-coded or hallucinated.
- **Headless validators stay R3F-free:** keep pure `.ts` solver, geometry, and `src/lib/machine/` modules free of React/R3F/DOM imports so Bun CLI validators run cleanly.
- **Windows PowerShell 5.1:** chain with `;` and check `$LASTEXITCODE` (never bash `&&`). Never read, print, or commit `.env*` secrets or touch untracked local hackathon files (`01-home.jpg`..`06-reactor-mission.jpg`, `processx-accessed-hacks.md`, `processx-devpost-story.md`).
