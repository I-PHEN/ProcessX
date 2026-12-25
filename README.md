# ProcessX

**See inside the plant.** ProcessX is an interactive 3D lab for process equipment. You open a distillation column, a heat exchanger or a reactor, change how it runs, and watch the physics respond, with a tutor beside you that explains what you are seeing.

**Live:** [processx-six.vercel.app](https://processx-six.vercel.app)

![The connected plant: R-100 reactor, E-100 cooler and T-101 column on one floor](docs/images/plant.jpg)

## What a student does here

- **Runs real equipment.** Every slider feeds a first-principles solver, and the 3D model is driven by its output. Froth, flooding, weeping, jacket flow, boiling and fouling all appear because the numbers say so.
- **Probes the inside.** Click anywhere inside a unit to drop a pin and read the local temperature, composition or heat flux at that spot. Drop a second pin to see the differences.
- **Completes missions.** Each lab has three short missions: predict what will happen, make the change, then see why. Students leave having tested an idea, not just turned the camera.
- **Asks Gibbs.** A voice and text tutor that runs the simulation before answering, checks its numbers against the result, and quizzes the student with one question at a time.
- **Diagnoses upsets.** Equipment Autopsy hands over a misbehaving unit and asks what went wrong.

![Two probe pins in T-101: tray 6 against tray 12, with temperature and composition differences](docs/images/probe.jpg)

## The equipment

| Unit | Route | What it models |
| --- | --- | --- |
| **T-101** distillation column | `/lab` | Benzene–toluene separation. Stage-by-stage balances with Peng–Robinson K-values, McCabe–Thiele diagram, and tray hydraulics (Fair flooding, downcomer backup, weeping). |
| **E-100** shell-and-tube exchanger | `/lab/heat-exchanger` | Toluene cooled by water. Bell–Delaware shell side, tube-side film coefficients, fouling, counter- and co-current flow, 1 or 2 tube passes, axial temperature profile. |
| **R-100** jacketed CSTR | `/lab/cstr` | Propylene oxide hydrolysis to propylene glycol. Energy balance with multiple steady states (van Heerden), a live dynamic mode, spiral-jacket heat removal, agitation and baffling, PSV relief. |
| **P-100** centrifugal pump | `/lab/pump` | Two pumps on one line. Pump and system curves, suction pressure and cavitation, valves and standby pump. |
| **V-102** vacuum flash drum | `/lab/flash-drum` | Leftover propylene oxide flashed out of the product. Vapour–liquid equilibrium, vacuum, level and foaming. |
| **D-101** gravity decanter | `/lab/decanter` | Glycerol and biodiesel parted by weight alone. Droplet settling, interface level, carry-over and plate fouling. |
| **B-101** steam boiler | `/lab/boiler` | Water-tube boiler. Combustion and excess air, drum level, blowdown, relief and tubes running dry. |
| **K-101** gas compressor | `/lab/compressor` | Centrifugal compressor with real-gas properties (Soave–Redlich–Kwong). Surge, stonewall and recycle. |
| **ST-101** steam turbine | `/lab/turbine` | Blade rows, vacuum, wet steam, the grid and overspeed. |
| **G-101** generator | `/lab/generator` | Load angle, field current, cooling and loss of grip. |
| **CT-101** cooling tower | `/lab/cooling-tower` | Evaporative cooling against the wet-bulb limit, salt, drift and frost. |
| **Connected plant** | `/plant` | R-100 → E-100 → T-101 as one train, with one-click scenarios that show an upset in one unit spreading to the next. |
| **Power station** | `/power` | Boiler, turbine, generator and cooling tower with a city behind them. "Keep the lights on" is a 100-second evening run on the same physics. |

Each unit lab has four modes: **Learn** (a narrated tour), **Explore** (free operation, probe and missions), **Fix** (fault cases: every check, hint and wrong repair costs plant money, and an expert's bill is shown at the end) and **Prove** (say where a gauge will settle, once, then watch the solver answer; the last one is a job). The connected plant has Explore and Fix. There are 66 fault cases across the machines and the plant.

![An E-100 mission: predict, try it, then see why fouling raises the outlet temperature](docs/images/mission.jpg)

## Gibbs, the tutor

Gibbs is designed to stay grounded in the simulation:

- It answers from the live state of the unit the student is looking at, including any probe pins they have placed.
- For a "what if" question it changes the inputs and reruns the solver, so the student sees the answer happen.
- Every number in a reply is checked against the simulation. A reply either shows *Numbers checked against the live simulation* or names the figure it could not confirm.
- It remembers the student's name, recent questions and missed quiz answers **on their own device** (local storage), so it can pick up where they left off. *Forget me* clears it. Nothing about the student is stored on the server.

Gibbs uses Google Gemini through `GOOGLE_API_KEY`. Without a key, every lab still works; only Gibbs and neural voice are off.

## Getting started

Requirements: Node.js 20 or later. [Bun](https://bun.sh) runs the validation scripts and the production server.

```bash
npm install
cp .env.example .env.local   # add GOOGLE_API_KEY to enable Gibbs and voice
npm run dev                  # http://localhost:3001
```

Production build:

```bash
npm run build
npm start                    # serves the standalone build with Bun
```

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `GOOGLE_API_KEY` | For Gibbs and voice | Gemini key used by `/api/tutor` and `/api/tts`. |
| `GOOGLE_TTS_MODEL`, `GOOGLE_TTS_VOICE` | No | Voice model and voice for `/api/tts`. |
| `GEMINI_MODEL`, `GOOGLE_LLM_MODEL` | No | Override the Gibbs model chain. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | No | Share Gibbs rate limits across server instances (Vercel's `KV_REST_API_URL`/`KV_REST_API_TOKEN` also work). Without them, limits are kept in memory per instance. |
| `TRUST_PROXY` | No | Set to `1` only behind a trusted reverse proxy. |
| `NEXT_PUBLIC_SITE_URL` | No | Base URL for social preview images. |

Never commit `.env.local`.

## Checks

```bash
npm run lint
npm run typecheck
npm run validate:column      # solver invariants for each unit
npm run validate:exchanger
npm run validate:cstr
npm run validate:plant
npm run validate:missions    # every mission's claim holds in the solver
npm run test:gibbs           # Gibbs engine: tool rounds, number checks, streaming
```

## How it is built

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · React Three Fiber and drei on three.js · KaTeX for equations · zod at the API boundaries.

The equipment models are procedural: every vessel, tray, tube and nozzle is built in code, so the geometry can respond to the solver (baffle count, tray count, tube passes) without loading meshes. Animation runs in `useFrame` loops with no React re-renders and no per-frame allocations. Visuals follow the solver through short, hardware-like lags so a change reads as the unit settling, not a cut.

```
src/app/                 pages (/, /lab, /lab/[equipment], /plant) and API routes
  api/tutor              Gibbs: streaming, tool calls, number checks, rate limits
  api/simulate, compare  server-side solver runs
  api/tts, stt           voice in and out
src/components/
  three/                 3D stage and equipment models
  arena/                 shared lab shell: HUD, probe panel, missions, captions
  lab/ cstr/ heatExchanger/ plant/   per-unit arenas and workbench panels
src/lib/
  distillation/ heatExchanger/ cstr/ plant/   solvers, schemas, probes, Gibbs prompts
  engine/                Peng–Robinson thermodynamics
  gibbs/                 tutor engine and learner memory
  missions/              mission catalogue and progress
  three/                 shaders, motion helpers, probe maths
src/data/                guide chapters, Prove calls, autopsy cases, provenance
scripts/                 validators and asset generators
```

## Licence

[MIT](LICENSE)
