# The four modes, the parts bar and "ask about this part"

Written 2026-12-24 from the code and the live site at `b692336` (`main` = `guided-stage-labs`). **Piece A is built** (branch `claude/modes-and-parts-d5efbe`), with the exchanger's story wired in early from piece E, because without it that lab would have had no welcome. It is a plan to argue with, not a spec to obey. Items marked **Decide** are Michael's to settle before they are built.

## Where we are

Vision filter (docs/processx-master-vision.pdf, last page): does it strengthen the reusable engine, deepen physics-verified truth, or bring a real user closer? Everything here goes into the shared screen `src/components/arena/MachineLab.tsx`, so each new machine gets it for free.

| Lab | Story | Guide chapters | Missions | Autopsy cases | Quiz |
|---|---|---|---|---|---|
| Reactor (own screen) | yes | 6 | 3 | 6 | 8 |
| Column (own screen) | yes | 6 | 3 | 6 | 8 |
| Heat exchanger (own screen) | recorded, **not wired into the lab** | 4 | 3 | 4 | 5 |
| Pump (shared) | yes | 5 | 4 | 7 | 7 |
| Flash drum (shared) | yes | 4 | 4 | 6 | 6 |
| Decanter (shared) | yes | **0** | **0** | **0** | 4 |
| Boiler (shared) | yes | **0** | **0** | **0** | **0** |

A mode tab appears only when its content exists. That is why the decanter shows Lab and Quiz, and the boiler only Lab. Their machine, physics and story are finished; the teaching content was never written.

## What each mode does, and what it lacks

**Guide (meant to teach).** Chapters played as narrated tours.
- It competes with "Start with Gibbs", which does the same job better. A student has two ways to be taught and no reason to pick either.
- Chapter titles are textbook headings ("TEMA-AES Exchanger Anatomy").
- It plays in the old boxed player, not the film-like one. The reactor, column and exchanger chapters use the old Google voice, and 27 of their 53 steps have no recording. The pump and flash drum chapters have none at all.

**Lab (meant for free play).**
- Its three best things are hidden: missions (small pill), Break-It (inside the workbench) and the probe.
- After "Skip, let me explore" there is no purpose on screen.

**Autopsy (meant for diagnosis).** The most original mode, and the closest to real operator training.
- Clues are revealed by pressing a button. The student does not investigate with the probe, the sound or the gauges.
- Only the pump and flash drum make the student name the culprit. The others just reveal it.
- Nothing is at stake: no clock, no cost running, though every machine block already computes repair cost and downtime.
- Solved cases are forgotten when the page closes.

**Quiz (meant to prove learning).** The weakest.
- Multiple choice beside a 3D machine it hardly uses.
- Clicking every option until one turns green still counts as completed.
- Progress is forgotten when the page closes.
- Leaving the quiz leaves the machine at the quiz's settings, so Lab opens on a machine that looks broken. (Guide and Autopsy need the same check.)

**What is missing overall:** the four do not lead anywhere. A student cannot tell what order they come in, what they have finished, or what to do next.

## Proposal: one path, four jobs

Learn it, play with it, fix it, prove it. Same four in every lab, same order, with a tick when done and one "next" suggestion.

1. **Learn** (was Guide). The story is episode 1; the chapters become short episodes in the same player and voice, retitled as questions ("Why does it rattle?"). One way to be taught.
2. **Explore** (Lab). Sliders, Break-It, probe and Gibbs. Missions come forward as "Try this" with one suggestion at a time.
3. **Fix** (Autopsy). The machine is already failing and money is running out, using the block's own cost. The student looks for clues with the probe, gauges and sound, names the culprit, fixes it, and watches it recover. The score is how much the plant lost.
4. **Prove** (Quiz). No multiple choice for its own sake: "what will happen?" is called once, then the machine shows the answer; or a task such as "bring it back into spec", checked by the solver. First answer counts. Saved.

**Decided 2026-12-24:** the names are Learn / Explore / Fix / Prove (built; the ids in code and links stay guide / lab / autopsy / quiz, names in `src/lib/arena/modes.ts`; "autopsy" stays the word for a single case).

**Decided 2026-12-24:** Prove replaces multiple choice. Built for all seven labs: five calls and one job each (`src/data/*/prove.ts`, `src/lib/prove/`, `ProveCard.tsx`). The first answer is kept in the browser, not yet in the account. Leaving Prove puts the machine back. The boiler and decanter lessons are merged (pieces B and C). No Prove item repeats what its lab already shows: 25 that did were replaced, and `validate:prove` now fails on a new one (`scripts/lib/lessonSituations.ts`).

**Decided 2026-12-24:** in Fix, money follows what the student does, not a clock. Built for all seven labs (`src/lib/fix/`, `src/data/*/fix.ts`, `FixPanel.tsx`), 41 cases:
- Reading a part takes 10 minutes, opening the machine 3 hours, a hint 1 hour, each at the lab's hourly loss (a stated estimate). Changing a good part costs the repair and downtime its machine block gives. Naming the culprit without clearing the others sends the crew to clear them, at half as much again.
- A part clears a suspect when it moved another way from a good day (higher, lower, the same) than it would have, had they done it. Both come from the solver. The expert's route is the cheapest set of parts that clears everyone else, and `validate:fix` proves that no way of playing beats it.
- The first case in each lab is free. Solved cases and best cost are kept in the browser, not yet in the account.
- Every mode has its own machine (`src/lib/arena/modeMachine.ts`), which replaced three separate rules.
- The connected plant's four cases still use their old panel.

## The parts bar (agreed problem: "I don't know what I am looking at")

Today a bar button only moves the camera. Nothing lights up, nothing is named, and labels carry tags ("Vacuum & PV-105").

- Tapping a part **ghosts everything else, lights that part and names it** with one plain sentence from its `components.json` summary and one live reading.
- **Ghost, not isolate.** A faint machine around it shows where the part sits; isolating a valve leaves a valve floating in the dark. Isolate stays as a button for those who want it.
- Tapping the same button again, or Overview, brings the machine back.
- Each button names real parts, never a tag: "Vacuum valve", not "Vacuum & PV-105". A button that covers several parts lists them (`CameraPreset.partIds: string[]`), so the models must light a set, not one id. Today every model takes one: `const focusId = highlightedPartId ?? selectedPartId`.
- `validate:blocks` / `validate:overviews` should fail on a bar button whose parts do not exist, are off screen in its view, or whose label contains a tag.

## "Ask Gibbs about this part" (good idea, with four rules)

- A small bubble at the part: "Ask Gibbs about the plate pack". It fades after about 5 seconds, and stays while pointed at.
- **It answers at once without AI:** the first tap speaks the part's own checked note in Gibbs' voice (our voice, no AI call) with its live reading, then offers the microphone for more. This matters because the AI allowance is about 20 calls a day until Adaption is connected.
- **Never in Autopsy or Quiz.** There it would give the answer away.
- **Never while a story, talk or answer is on screen**, and it stops appearing by itself once the student has used it a few times.
- Tapping a part today already opens a callout **and** an inspector. The bubble must replace the callout's "Ask Gibbs", not become a third box. On a phone, one box at most.

## One solid welcome

- Today "Skip, let me explore" is followed at once by a four-step tour: two prompts in a row. Seen on the live flash drum.
- It appears only in Lab mode, so it can also pop up later when a student clicks the Lab tab.
- Make it one welcome, once per lab, as soon as the 3D is ready, in any mode: **Walk me through (2 min)** or **Let me explore**. No tour after it; the tour stays behind the "?".
- If they explore, one line says where the story went, and "Start with Gibbs" stays.

## Building it in parallel

| Piece | Owns | Needs |
|---|---|---|
| **A. Parts bar, bubble, one welcome** | `MachineLab.tsx`, `ArenaBottomDock.tsx`, `SpatialCallout.tsx`, `PartInspector.tsx`, `LabOverviewLayer.tsx`, `useLabOverview.ts`, `EquipmentArenaShell.tsx`, the 7 `presets.ts`, the models' focus lines | nothing: start first |
| **B. Boiler content** | `src/data/boiler/*` (new files), a boiler entry in `src/lib/missions/catalog.ts` | formats as they are today |
| **C. Decanter content** | `src/data/decanter/*` (new files), a decanter entry in the catalogue | formats as they are today |
| **D. The four modes** | mode names and order, saved progress, the shared fault-case panel (today copied into every workbench), Prove, restoring the machine on leaving a mode | the **Decide** answers, and A merged |
| **E. Reactor, column and exchanger onto the shared screen**, wiring in the exchanger's story | their three `*LabArena.tsx` | A and D merged |

B and C both add to `src/lib/missions/catalog.ts`; put each machine's missions in its own file and re-export, so they do not touch the same lines. Content targets per machine: 4 missions, 5 or 6 fault cases, 4 short episodes, 6 Prove items. Every claim is checked by the solver (`validate:missions`, `validate:guides`, the lab's own validator).

## Rules that still hold

- 60 fps desktop, 30 fps phones; one `<Canvas>`; no `setState` in `useFrame`; no `backdrop-filter` over 3D on phones.
- Every number comes from the solvers. Gibbs says names, never tags, in one male American voice (`am_puck`); never the browser's speech API.
- Stories must grip. Not "this unit does X", but "35 %. Exactly what it said before."
- Michael wants argument, not agreement: recommend, say why, cut what adds no real value.

## Practical notes

- Merging or pushing to `main` deploys the live site: only when Michael says so. Pushing a branch builds a private preview by itself.
- The Google key is on the free plan: about 20 calls a day for the good model, shared with the live site. Use stand-ins for `/api/tutor` and `/api/talk` when testing. The `[gibbs]` and `[talk]` log lines name the limit that ran out.
- Recording stories: `bun scripts/generate-guide-audio.ts --equipment=overviews` or `=plant`. It needs the Paradee install in `local-voice-test/paradee` of the `b2-proto` worktree (git-ignored, 306 MB), so record there.
- Timing checks (`validate:plant`, `living`, `cstr`, `tanks`) fail when the laptop is busy. Run them alone.
- Lab card pictures for the decanter and boiler need a capture run that slows the laptop. Ask first.

## Parked, in order

1. Connect Adaption (thinking) and Cloudflare (hearing) once Michael has the keys. It would remove the 20-a-day limit.
2. The solver that joins machine blocks, proven against today's plant; then biodiesel described as data.
3. A small hero change: keep "See inside the plant", drop "chemical engineering lab".
4. Plant, then machine, then part as one path everywhere, with machines grouped by job (move, heat, react, separate, store) and search. Build at about ten machines.
5. A real phone, a real microphone, and Airplane Mode in Chrome.
