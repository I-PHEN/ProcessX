# V3 Phase 3: the comeback loop

Date: 2026-12-16 · Status: draft for review · Owner: I-PHEN

## 1. The promise

A student opens ProcessX to **build intuition for the equipment and equations in their courses**, mainly by
predicting what a real plant will do and then seeing the truth. That intuition helps them pass. Every part of
this phase serves that promise. The phase does not try to feel like a game: no coins, no lives, no cartoon rewards.

The phase also **captures users**: newcomers get a clear first experience, a first win, a reason to sign in, and a
reason to install the app. People who are signed in never see the landing story again.

Evidence behind the choices is in `docs/research/` (learning design, comeback loop, returning home). The main
findings used here:

- **Predicting before seeing the answer** is the strongest learning move available: guess, then reveal, then explain why.
- **A guided example before free exploration** beats "figure it out". Students left alone in a sandbox mostly spin the camera.
- **Forgiving weekly goals** keep people coming back better than fragile daily streaks.
- **Personal weekly reports** bring students back; generic reminders fade within about four weeks.

## 2. Decisions so far

| Topic | Decision |
|---|---|
| Lecturer mode / classes | **Moved to V4.** The weekly topic follows a fixed rotation instead. |
| First thing in a lab | One button, **"Start with Gibbs · 3 min"**, with a small "Skip, let me explore" link |
| What the 3 minutes are | **One story through the whole plant**: the cooling water weakens, and Gibbs follows the effect downstream and fixes it |
| The daily habit | **Daily Predict**: 3 predictions a day, about 3 minutes |
| Daily Predict reveal | Leads with the **graph** (your guess against the truth); the 3D replay and the equation sit right under it |
| Weekly goal | The student's own goal: **1, 3 or 5 days** a week (default 3) |
| Weekly report | **Monday email + in-app week card + a shareable WhatsApp week card** |
| Notifications | **Only real news**: streak at risk (once a week), a real alarm on your plant. At most 1 a day; each one can be switched off |
| When to ask for sign-in | **Right after the first win** (walkthrough result or first Daily Predict result). Guests get a few free Gibbs questions a day; after that, asking Gibbs brings up sign-in |
| When to ask for install | **Right after sign-in**; once more on the third signed-in visit; then only in the Me page |
| Returning guest (never signed in) | Sees the **hero**, with the existing "Your plant · running since you left" card, which also invites sign-in |
| Signed in, or opening the installed app | Lands on **Home**, never the hero |
| Home layout | **"Today first"**: today's prediction at the top, your plant as a picture below, bottom bar Home · Plants · Me. Nothing else |
| Visiting another plant | A **Plants** page: whole plants (a new one marked NEW) on top, single-unit labs below |

## 3. Build order

Each piece is its own build plan and its own PR, and goes live before the next. Pieces 1 and 3 touch different parts
of the app, so they can be built at the same time.

| # | Piece | Depends on |
|---|---|---|
| 1 | Start with Gibbs on the plant (and our own visit counting) | nothing |
| 2 | Front door and capture | piece 1's first-win signal |
| 3 | Daily Predict | nothing (Home shows it once piece 2 lands) |
| 4 | The weekly loop | pieces 2 and 3 |

---

## 4. Piece 1: Start with Gibbs on the plant

### 4.1 What the student sees

1. **Arrive.** On a first visit to `/plant`, the plant turns slowly behind a bottom sheet:
   "See what happens when the cooling water fails." · **▶ Start with Gibbs · 3 min** · *Skip, let me explore*.
   The tap also unlocks audio (browsers block sound until the first tap).
2. **Walkthrough.** Recorded Gibbs voice with captions. Each step moves the camera to a unit, changes the live
   simulation, and shows the number that matters with a small live readout. Controls: pause, **🎙 Ask Gibbs**, captions.
3. **Ask Gibbs.** Pauses the script. Gibbs answers live, knowing which step the student is on. Then the script
   resumes from the same word. Guests get a few free questions a day (the existing Gibbs gate,
   `src/lib/server/gibbsGate.ts`); past that, the sign-in sheet appears, which is an early capture moment, and the
   walkthrough waits for them.
4. **Your turn.** One prediction on the same plant, as a bottom sheet with three choices. "Lock in and run it" applies
   the change live, so the student watches the truth arrive.
5. **First win.** The result ("You said X. It went from A to B. Here's why ▸"), then piece 2's sign-in ask.
6. **Explore.** The plant is theirs. A "Start with Gibbs" button stays in the toolbar to replay.

### 4.2 The story (numbers from the real solver, `solvePlant`, baseline input)

The cooling-water header that feeds both the R-100 jacket and E-100 drops to half:

| Step | Unit | What happens | Baseline → story |
|---|---|---|---|
| 1 | Overview | "This plant makes propylene glycol. Cooling water feeds two units…" | — |
| 2 | R-100 | Less heat leaves the jacket, so it runs hotter; hotter reacts faster and makes more heat | 74.6 → 83.4 °C (limit 82); conversion 0.876 → 0.931 |
| 3 | E-100 | Less cooling water, so the product leaves hotter | S-3 52.0 → 63.9 °C (limit 55) |
| 4 | V-102 | A hotter feed flashes more vapour | vapour 3.3 → 5.5 mol % |
| 5 | T-101 | The column now gets a lighter, hotter feed; the top product goes off spec | x_D 0.913 → 0.860 (limit 0.88) |
| 6 | Fix | Gibbs restores the header and the plant recovers | back to baseline |

Column flooding barely moves in this story (0.706 → 0.702), so the story uses top purity, not flooding.

**Your turn** uses a change with a clear answer from the solver. Candidate: "The feed flow goes up 25 %. What happens to
the column's flooding?" (0.706 → 0.768, up). The final question is chosen during planning, and its answer is always
computed, never typed.

### 4.3 How it is built

- Reuses the existing **Director engine** (`src/lib/arena/useDirectorEngine.ts`, `directorTypes.ts`): beats with
  `inputPatch`, camera presets, recorded audio from `scripts/generate-guide-audio.ts` (Gemini TTS, voice Kore),
  captions, barge-in pause and exact resume. The plant page gets a `DirectorScript<PlantInput, PlantResult>`.
- Every narrated number is built from the solver result (`buildNarration`), never hard-coded.
- **New check `validate:walkthrough`**: runs each beat through `solvePlant` and fails if a narrated direction or
  limit crossing is no longer true (the same idea as `validate:missions`).
- The first-visit UI tour (`GuidedTour`) **stops opening by itself**; it stays on the "?" button. The walkthrough's last
  step points out the controls instead.
- On phones: captions on by default; the walkthrough uses the camera presets already tuned for tall screens (PR 23).
- Shown automatically once per plant per device (`processx.walkthrough.v1` in localStorage, keyed by plant id).

### 4.4 Our own visit counting (the Phase 3 gate)

The V3 plan's gate for this phase is: **the day-7 return rate is tracked for every new visitor**. No outside trackers.

- A random visitor id in localStorage (`processx.vid.v1`), not linked to a person until they sign in.
- `POST /api/events` with a small fixed list of event names: `first_open`, `return_visit`, `walkthrough_start`,
  `walkthrough_complete`, `ask_gibbs`, `first_win`, `signin_prompt_shown`, `signed_in`, `install_prompt_shown`,
  `installed`, `predict_complete`, `week_goal_met`, `push_opt_in`, `push_opt_out`.
- Stored in a new `event` table (migration `0004`); rate-limited per visitor; no IP addresses or user agents stored.
- A small script `npm run stats:day7` prints the day-7 return rate by first-visit week.

---

## 5. Piece 2: front door and capture

### 5.1 Who lands where

| Who | Where |
|---|---|
| First-time visitor | Hero (`/`) |
| Returning guest | Hero, with the "Your plant · running since you left" card (which also says "Sign in to get your own Home") and a "Today's prediction · 3 min" link |
| Signed in (browser) | `/` redirects to **`/home`** |
| Installed app | Opens on `/home` (`start_url` changes from `/?source=app` to `/home?source=app`) |

- Sign-in sets a small non-secret cookie `px_home=1` (and sign-out clears it). A Next.js proxy (`src/proxy.ts`)
  redirects `/` to `/home` when the cookie is present, so the hero never flashes.
- `/home` checks the real session on the client; if it has expired, it clears the cookie and sends the visitor to `/`.
- "Watch the intro" on the Me page still opens the hero story for anyone who wants it.

### 5.2 Home ("Today first")

Only two things, plus the bottom bar:

1. **Today card** (big): today's topic and first question, one button "Predict". After today's three are done it
   becomes "Done for today · see you tomorrow" with the result squares.
2. **Your plant** (picture): the poster of their plant with one status line ("Running · 1 alarm waiting"). Tap → `/plant`.
3. Above both, a single line: "Hi Ama" and the week dots ("2 of 3 days this week").
4. **Bottom bar:** Home · Plants · Me.

Home must load fast on weak phones: no 3D on Home; the plant is a still picture.

### 5.3 Plants page

- **Whole plants:** the PG plant ("Yours · running day 4"), and later the hydrogen plant marked **NEW**.
- **Single units:** picture tiles for R-100, E-100, V-102, T-101, P-100 (existing lab cards).
- Opening a plant for the first time starts its "Start with Gibbs" walkthrough.

### 5.4 Me page

Name and sign-out · weekly goal (1 / 3 / 5) · notifications (each switch) · "Install ProcessX" (if not installed) ·
"Watch the intro" · feedback.

### 5.5 Sign-in sheet (after the first win)

Shown once, right after the first win (walkthrough or first Daily Predict result), if not signed in:
"Save your plant and your streak · 10 seconds, no password" · Google · passkey · email link · Not now.
Reuses the existing account panel methods. "Not now" is remembered; the ask comes back after the *next* win, at most
three times in total.

### 5.6 Install sheet (after sign-in)

- **Android / desktop Chrome / Edge:** capture `beforeinstallprompt`; one **Install ProcessX** button.
- **iPhone / iPad Safari:** two picture steps (Share → Add to Home Screen).
- **In-app browsers** that cannot install (some WhatsApp, Instagram or Facebook browsers): "Open in Chrome / Safari to
  install" with a copy-link button.
- Hidden when already installed (`display-mode: standalone`).
- Frequency: right after sign-in; once more on the third signed-in visit; then only on the Me page.

---

## 6. Piece 3: Daily Predict

### 6.1 The flow (about 3 minutes)

Three questions on this week's topic. Each: **predict → reveal → why**.

1. **Predict.** One clear change ("Cooling water flow doubles"), one thing to predict. Answer by dragging the end of a
   line on a small graph (numbers) or picking a direction (up / same / down). Then a confidence tap (guess / fairly / very).
2. **Reveal.** Leads with the **graph**: the real curve draws in over the student's guess, with both end values.
   Under it: **"See it in 3D"** (a short replay on that unit) and the **equation** with the term that drove the change
   highlighted (for example ΔT_lm in Q = U·A·ΔT_lm).
3. **Why.** Two or three sentences, then one optional Gibbs follow-up question (counts against the same Gibbs limits).
4. **Result.** Three squares (green close, yellow near, red off), with no answers in them, so sharing never spoils it.
   "Share my result" (WhatsApp text plus squares), accuracy this week, the week dots, and "31 students played today".

### 6.2 Same for everyone, every day

- The day key is the UTC date (Ghana is on UTC), like the existing shift of the day.
- **Topic rotation**, one topic per week, in semester order: heat transfer → reactors → separations → fluid flow →
  repeat. (Lecturer-set topics come with lecturer mode in V4.)
- Daily Predict lives at its own route, **`/predict`**, open to everyone. Signed-in users reach it from Home's
  Today card. Guests reach it from a small "Today's prediction · 3 min" link on the hero (next to the "Your plant"
  card), and from shared result links.
- Guests can play; results stay on the device. The first result triggers the sign-in sheet (piece 2).

### 6.3 Where the questions come from

- Each question is a **template** over the real solvers: a starting state, a change, the quantity to predict, the
  equation, and the "why" text. The true answer is always **computed by the solver**, never typed.
- One template makes several variants (different factor or variable), so about 25 templates cover a 4-week rotation
  (84 questions) without repeats.
- **New check `validate:predict`** runs every scheduled question for the next 8 weeks through the solver and fails if
  an answer is missing, out of range, or contradicts its "why" text.
- Scoring bands are set per template (for example within 2 °C = green, within 5 °C = yellow).

### 6.4 Stored

- Signed in: a `predict_result` table (user, day, question index, guess, truth, score band, confidence).
  Migration `0005`.
- The "N students played today" count is a plain count of today's results. A school name is shown only when at least
  10 players share the same university email domain.

---

## 7. Piece 4: the weekly loop

### 7.1 Weekly goal and streak

- The goal is the student's own: 1, 3 or 5 days a week (default 3). It is asked once, after their second day played,
  and can be changed on the Me page.
- **A day counts** when they finish Daily Predict, a shift of the day, or a walkthrough.
- **The streak counts weeks**, not days: consecutive weeks that met the goal. It is forgiving: one missed week every
  4 weeks is covered automatically ("streak saved").
- Weeks run Monday to Sunday, UTC.

### 7.2 Monday report

- **Email** every Monday about 07:00 UTC to signed-in users who played last week: their days against the goal, their
  accuracy and its change, the topic they did best and worst on, this week's topic, and one button "Open today's
  prediction". Sent through the existing mailer (Gmail SMTP for now; Resend once a domain exists).
  - Gmail allows about 500 emails a day, which is enough for the first months. The job sends in small batches and
    records each send so it never doubles.
  - Every email has a one-click unsubscribe link (required, and switchable on the Me page).
  - Triggered by a Vercel cron job (the free plan allows one daily cron; it does nothing except on Mondays).
- **In-app week card** on the first open of the week: the same content, plus **"Share my week"**, a picture card
  made with `next/og`, sized for WhatsApp.

### 7.3 Notifications (opt-in)

- Web push, offered on the Me page and after the first week card. On iPhone, push only works for the installed app,
  which is one more reason given for installing.
- Only two kinds:
  - **Streak at risk:** at most once a week, when the goal can still be met and is not yet met (for example on Saturday).
  - **Real alarm on your plant:** when the living plant raises a new alarm while they are away.
- At most one notification a day in total. Each kind has its own switch. Every opt-in and opt-out is counted (§ 4.4).

---

## 8. Out of scope for this phase

- Lecturer mode, classes, assigning, lecturer-set topics, projector Teach view, lab-session worksheets (V4).
- Hydrogen plant (Phase 5) and new unit labs (Phase 4). The Plants page is built to list them when they arrive.
- AR (Phase 6).
- Leaderboards or anything that ranks students against each other.

## 9. Risks and how they are handled

| Risk | Handling |
|---|---|
| Story numbers drift when the solver changes | `validate:walkthrough` and `validate:predict` fail the build |
| Recorded audio goes stale when a narration changes | The audio manifest stores a text hash; the generator re-records only changed lines, and the engine falls back to captions only if audio is missing |
| Gibbs live answers cost money | The existing Gibbs gate: a few free questions a day per device and address, then sign-in, then a daily limit per user |
| Gmail sending limit | Batches, a send log, and the switch to Resend once a domain exists |
| Weak phones | Home has no 3D; the plant page uses the PR 23 phone fixes; captions on by default |
| Visitors in browsers that cannot install | Detect them and show "Open in Chrome / Safari" instead of a broken button |

## 10. How we know it worked

- **Gate (from the V3 plan):** day-7 return rate is measured for every new visitor (piece 1).
- **Signals to watch after each piece:** walkthrough completion rate, sign-in rate after the first win, install rate
  after sign-in, Daily Predict completion, weekly goal met rate, email unsubscribe rate, push opt-out rate.
