# Adding a New Industrial Machine Block

ProcessX uses the shared `MachineBlockSpec` contract (`src/lib/machine/blockSpec.ts`) so new industrial equipment (`D-101` Decanter, `B-101` Steam Boiler, `K-101` Gas Compressor, `CT-101` / `RO-101` Utilities) plugs into grounded Gibbs tutoring, Visible Math Receipts, Break-It failure economics, procedural audio, and declarative `PlantPackSpec` graphs without duplicating monolithic workbenches or API routes.

## 4-Step Workflow

1. **Create the pure solver & schema** in `src/lib/<unit>/{schema,solver}.ts` (zero React, R3F, or DOM imports).
2. **Create the block adapter** in `src/lib/machine/blocks/<unit>Block.ts`:
   - Typed ports (`material`, `thermal`, `shaft`, `electrical`)
   - `controls[]` and `readouts[]`
   - At least 3 realistic `stressPresets[]` (Break-It scenarios that deterministically trigger real solver warnings)
   - `evaluateFailures(result)` returning `summarizeFailureConsequences(unitTag, consequences)` with repair USD, downtime hours, interlock state, and operator fix
   - `toAcousticChannels(result)` mapping physical state into `UniversalAcousticChannels` (fed automatically into `PhysicsAudioEngine`)
3. **Register it** in `src/lib/machine/registry.ts` inside `MACHINE_BLOCK_REGISTRY`.
   - `/api/tutor` automatically discovers the registered block via `getUniversalGibbsHandler(slug)` — **no route edits needed**.
   - Add the lab's guided story (`src/data/<unit>/overview.ts`) to `STORY_BY_SLUG` there, so Gibbs can point at parts, play a stop, and leave a paused story alone. The shared lab screen tells him which stop is paused.
   - Write each part's plain note in `src/data/<unit>/partNotes.ts`: the name a person would use, one sentence without numbers, and which live value to read. The parts bar, the card and Gibbs all use it.
   - Give every camera preset except `overview` and `teardown` its `partIds`: the parts its button lights, the one it is named after first. `npm run validate:parts` fails on a missing part, one out of view, a tag or abbreviation in a name, or a reading that breaks in a failure.
   - Write five calls and one job for Prove in `src/data/<unit>/prove.ts` (`src/lib/prove/types.ts`): something changes, the student marks where one gauge settles, once, and the solver answers. Pass every number through `n`; put the reason's claim in `holds`. `npm run validate:prove -- --print` shows each one with its real numbers and fails on a typed number, a false reason, an answer that leaks, a mark that would score without being moved, or a situation the lab already shows in its story, episodes, missions or fault cases. Ask something new: two changes that pull against each other work well.
   - Write the fault cases in `src/data/<unit>/fix.ts` (`src/lib/fix/types.ts`): a story that does not name the culprit, three suspects, and for each innocent one the machine as it would be had they done it (`wouldBe`). The costs, the clues and the expert's route follow from the solver. `npm run validate:fix -- --print` shows them, and fails on a case that cannot be reasoned out, a repair that does not work, or a way to beat the expert.
   - Add the story, camera presets, notes, Prove and Fix sets and spatial targets to `src/data/labOverviews.ts`. `validate:blocks` fails on any `cameraPresets` or `partIds` entry the lab does not have.
4. **Describe the lab** in `src/components/<unit>/<Unit>LabArena.tsx` with `defineMachineLab({...})` and render `<MachineLab spec={...} />` (`src/components/arena/MachineLab.tsx`). About 100 lines gives the whole screen: controls, camera, story, Gibbs, probe, sound, missions, fault cases, Prove and part inspector. Never copy another lab's screen.
   - Write the workbench (sliders and charts) and render `<FailureConsequencePanel />` in its Operate tab inside `mode === 'lab'`, importing only that unit's own `<unit>Block.ts` to keep per-route bundles lean.
   - Add the 3D cutaway model under `src/components/three/models/`.
   - `src/components/decanter/` is the smallest full example.

## Standing in a Plant

A block describes a lab. To join the machine to others, give it a plant unit as well:

1. **Its fluid** must be in `src/lib/fluids/registry.ts`, with a stated range, sources and enthalpy zero, checked against a published table in `scripts/validate-fluids.ts`.
2. **Its unit** goes in `src/lib/plantEngine/units/<unit>.ts` and gets one line in `units/registry.ts`. Use the block's slug and port names. Wrap the lab's solver; never copy it. Read only the inlet streams and the settings. Return every outlet stream, and every kilowatt through a named port (positive enters). Throw `UnitRefusal` with a plain sentence where the machine cannot run.
3. **A plant** is a `PlantPackSpec`: units, connections, `feeds`, and one `loopStarts` guess per loop. `solvePack(pack)` returns `solved` only when every loop has settled and mass and energy close. `packs/steam.ts` is the smallest example.

## Verify

```powershell
npm run validate:blocks
npm run validate:parts
npm run validate:prove
npm run validate:fix
npm run validate:fluids   # when it joins a plant
npm run validate:engine   # when it joins a plant
npm run typecheck
```

`validate:blocks` proves every registered block has a healthy `'normal'` baseline (`$0` repair, `0 h` downtime), every `stressPreset` triggers a real `'trip'` or `'damage'` state with positive repair/downtime cost, acoustic channels remain strictly clamped, `PlantPackSpec` port typing passes, and `UniversalGibbsAdapter` enforces Try gates and labeled Math Receipts.

## Air-Gapped Local LLM Mode (Ollama)

For on-premise factory training without cloud keys, set:

```text
GIBBS_LLM_PROVIDER=ollama
GIBBS_OLLAMA_URL=http://localhost:11434/v1
GIBBS_OLLAMA_MODEL=qwen2.5:14b
```

Optional: `GIBBS_OLLAMA_API_KEY` for authenticated OpenAI-compatible gateways. When unset, Gibbs defaults to Gemini cloud (`GOOGLE_API_KEY`). Every numeric claim is still deterministically verified against the live TypeScript solver in both modes.

Last, open the lab to visitors: add its arena to `src/components/lab/LabRoutes.tsx` (each lab is its own download) and its loading line to `src/app/lab/[equipment]/page.tsx`. `src/lib/machine/partCatalog.ts` and `src/lib/arena/episodes.ts` write most of the parts and guide for you; `src/lib/coolingTower/` is the newest example.
