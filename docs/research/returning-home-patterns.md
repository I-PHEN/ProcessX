# Returning-user home: patterns for ProcessX's "second front door"

Research note, December 2026. Context: V3 plan says a first-time visitor sees the hero; a signed-in engineer skips it and lands on their own plant (today's shift, alarms waiting, where they stopped). Sign-in stays optional and is offered at moments of value, never as a wall.

**One-line answer:** The hero is for strangers, and the home is for people who already know the app. Strong products give the home one big "continue" card, one small daily hook, and a calm progress view. They route people with a server-side check so the wrong page never flashes, and they ask for an account only once there is something worth saving.

---

## (a) Patterns worth borrowing

### 1. One dominant "continue" card above everything else
- **Brilliant:** The middle of the home screen is a "Pick up where you left off" card showing the course, level, lesson and progress, with a single Continue button. Streak and lesson counts sit above it but don't crowd it out. Recommendations come after the unfinished lesson.
- **Duolingo:** The home screen *is* the path, and the next lesson is the one thing that is lit up. One teardown sums up the core-tabs redesign as "one active destination, one obvious next action, and a small set of persistent destinations."
- **Borrow:** A single "Resume shift" card showing a still render or live thumbnail of *their* plant, the unit they were in, and the step they stopped at ("Distillation column C-101, step 3 of 5: bring reflux ratio to 2.4"). It should be the only filled (primary) button above the fold.

### 2. A small daily hook, not a feed
- **Chess.com** and **Lichess** keep a *Puzzle of the Day* on the logged-in home. Lichess users point out the home page is the only place it appears. **NYT Games** (2024 redesign) turned the home into one hub of cards for the day's puzzles, each showing whether you've played it or how far you got.
- **Warning from Chess.com:** After a redesign pushed the daily puzzle down and added a coach banner taking about 15% of the mobile screen, forum users reported lost streaks of 780+ days. They also said current games were "buried" in horizontal scrollers. Moving the daily hook out of sight has real costs.
- **Borrow:** "Today's shift," meaning one short incident or fault that runs about 3–5 minutes and is the same for everyone that day. It works like Wordle: its card shows not started, in progress or done. Keep it on the first screen, and never put it in a horizontal carousel.

### 3. Show "what's waiting", with counts that clear to zero
- **Anki:** The deck list shows three counts per deck (new, learning, due), and a deck that is finished for the day shows 0. Learners trust it because the number really empties.
- **Strava:** A "weekly snapshot" sits at the top of the Home feed, and the details live in the *You → Progress* tab. Users complained loudly when it couldn't be hidden, so put a summary on Home and keep the details one tap away.
- **Borrow:** "Alarms waiting" means unresolved faults or alarms from their plant, at most three rows, each with a severity colour and a one-tap "Investigate." The count should reach zero, and when it does, say so plainly ("Plant steady. No alarms.").

### 4. Recents for makers
- **Figma** sends signed-in users to the file browser, where *Recents* lists files they opened and files others shared. **Notion Home** always shows "Recently visited" (it can't be hidden) and lets users choose whether the app opens to Home or to the last page they visited (the default).
- **Borrow:** For engineers who build their own flowsheets, add a "Your plants" row of recent plants and saved scenarios. Also add a setting, *Open ProcessX to: Home / Last plant*, as Notion does. Power users who live inside one plant skip the home entirely.

### 5. Progress as a mastery map, not a leaderboard
- **Khan Academy** shows a grid of squares for each unit, one per skill, coloured by mastery level. Its 2026 "reimagined" experience dropped the course-wide mastery percentage and the points total. Progress now runs through **Unit Missions**: smaller goals, done when every skill in the unit reaches Proficient.
- **Duolingo's** move from a skill tree to a linear path lost the "cracked skills" signal, which showed which skills had gone rusty. A Duolingo designer's case study names this as a real loss.
- **Borrow:** A compact unit-by-skill grid (reactors, separations, heat transfer, control) where each cell is a fault type or concept. Show *rusty* cells for skills not practised recently. Show progress per unit, not as one huge course percentage.

### 6. Let people play before you ask for an account, then ask to "save your progress"
- **Duolingo:** No account is needed for the first lesson. Afterwards the mascot says "Create a profile to save your progress and continue learning for free," with a filled CREATE A PROFILE button and an outlined LATER button. LATER drops you into the path as a guest. Secondary sources say a former Duolingo growth lead reported roughly 20% more daily active users from moving sign-up later. The primary source isn't confirmed, so treat that number as indicative.
- **Luke Wroblewski's "gradual engagement"** (2008 onward) argues people should learn what a service does by using it. Twitter's sign-up redesign built on this idea raised new-user conversion by 29%.
- **NN/g** on optional registration: say early that an account is optional, describe the benefit from the user's side, and ask only for the minimum at the end. Some users who usually hate registering signed up once it was clearly optional.
- **Baymard:** About 19% of US shoppers who abandon checkout say it was because the site wanted them to create an account. That's e-commerce, but it is the best-measured number on what forced sign-up costs.
- **Borrow:** Use exactly the moments of value in the V3 plan: first finished mission or fault, saving a plant, and the tutor having learned enough. Each prompt should be a bottom sheet with "Save my progress" (passkey or Google, one tap) and a "Later" of equal weight. Remember a dismissal for the session, and never show the prompt to signed-in users.

### 7. A quiet but always-present sign-in link
- Duolingo's logged-out landing pairs "Get started" with a secondary "I already have an account." Figma, Notion and Lichess all put a plain "Log in" or "Sign in" text link at the top right.
- **Borrow:** Put a "Sign in" text link (not a filled button) in the hero's top bar, plus "Already have an account? Sign in" under the main hero CTA. Returning users on a new device need it, and a text link doesn't compete with "See inside the plant."

### 8. Make guest status honest and visible
- Strava, Calm and Duolingo all describe the account as the way to *keep* what you did. That only persuades people if guests know where their progress lives.
- **Borrow:** On the guest home, show a small chip: "Guest. Progress saved on this device only," with "Save to account" next to it. This is the always-available, low-pressure version of the value-moment prompts.

### 9. Keep comparison opt-in and mastery-framed
- Jivet et al. (EC-TEL 2017, LAK 2018) found that most learning dashboards compare learners with peers. That suits performance-oriented learners and neglects mastery-oriented ones, and the dashboards encourage "competition rather than knowledge mastery." Later work finds reactions to social comparison vary a lot between individuals.
- **Borrow:** The default reference point is *your own past self* ("3 more fault types than last week"). Class or cohort comparison, like Duolingo's leagues, belongs on its own tab and stays off the home screen.

---

## Learner dashboards: what the evidence says (summary)
- **Effects are modest.** A LAK '24 systematic review of 38 studies found that learning-analytics dashboards had only a modest impact on motivation and attitudes, with few significant effects. Many studies mixed up the effect of the dashboard with the fact that engaged students use dashboards more.
- **Awareness is not action.** Bodily and Verbert's review of 93–94 student-facing systems found most papers measured perceived usefulness. Only about 15 measured actual behaviour change, and only 15% explained why they chose the data they showed. ProcessX's home should therefore always pair a number with a *next action* ("2 heat-transfer faults rusty, Practise").
- **Glanceable encoding.** NN/g recommends length and 2D position for quantities and warns against gauges and dials, which take space and are hard to read. That is counter-intuitive for a plant app: keep realistic gauges *inside* the 3D plant and use bars and grids on the home.
- **Smaller goals beat giant percentages.** Khan's move from course mastery percentages to Unit Missions shows the same lesson: a goal you can finish this week motivates more than "37% of Chemical Engineering."

---

## (b) Three layouts for ProcessX's signed-in home

### Layout A: "Control-room shift" (recommended default)
The metaphor fits ProcessX: you arrive for your shift, check the board, and pick up your work.
- **Above the fold on a phone (about 375×700):**
  1. A thin top bar with logo, a streak flame or shift count, and an avatar (or the Guest chip).
  2. **Resume card** (about 45% of the screen): a still render of their plant with the active unit highlighted, the line "You stopped at: C-101, step 3/5," and the primary button **Resume shift**.
  3. **Alarms waiting**: one or two rows (for example "High ΔP on E-201," severity dot, "Investigate"), plus "+1 more."
- **Below the fold:** Today's shift (daily incident card with not started, in progress or done), the mastery grid with rusty cells, Your plants (recents), and a tutor note ("Gibbs noticed you skip energy balances; 4-minute refresher?").
- **Single primary action:** Resume shift. If nothing is in progress, the primary action becomes the top alarm, and after that, Today's shift.

### Layout B: "Path with side quests" (student-first variant)
- **Above the fold:** A slim header showing the unit name and the percentage complete *for this unit only*, then a vertical path of missions with the next node lit up and labelled **Start: Pump cavitation**. Alarms show as a small badge on the path, like Duolingo quests.
- **Below:** Daily shift, then a collapsed "Unit map" grid.
- **Primary action:** the lit path node.
- **When to choose it:** Students working through a course in order. The mascofast warning applies: only use a path if the curriculum really has an order.

### Layout C: "Workbench" (engineer or maker variant)
- **Above the fold:** **Continue in [last plant]** as a wide card, then a grid of recent plants and scenarios (Figma-style thumbnails) with "New plant" as a secondary button.
- **Below:** Alarms across all plants, and the daily shift as a compact row.
- **Primary action:** open the last plant.
- **Pair it with** a Notion-style setting, *Open to: Home / Last plant*, so heavy users skip the home altogether.

**Suggestion:** Ship A. Derive B's path from the same mission data and show it as a "Course" tab. Expose C's recents as a "Plants" tab. The bottom navigation would then be Home, Course, Plants and Me, with four persistent destinations and one obvious next action.

---

## (c) Routing recommendation (Next.js 16 App Router, better-auth)

What exists now: `src/app/page.tsx` (hero), `/plant`, `/lab`. The manifest has `id: '/'` and `start_url: '/?source=app'`. Next is 16.1.3, so the edge hook is `proxy.ts` (renamed from middleware), and auth is better-auth.

1. **Two routes, not one page that changes depending on who's looking.**
   - `/` stays the marketing hero. It is static, cacheable and SEO-friendly.
   - `/home` is the returning-user home. It is dynamic, uses `noindex`, and is server-rendered.
   - Keeping them as separate URLs keeps the hero static and makes analytics clean ("home opens" vs "landing views"). It also means the hero can always be linked directly.
2. **Server-side redirect in `proxy.ts`, matched only to `/`.** Do an *optimistic* cookie check with no database call, as the Next.js auth guide advises because proxy runs on every matched request, including prefetches. With better-auth, `getSessionCookie(request)` from `better-auth/cookies` checks that the cookie exists. If it does, return `NextResponse.redirect(new URL('/home', req.url))` (307). Because the hero never renders for these users, nothing flashes. Never redirect from a client `useEffect`, because that is what causes the flash of the wrong page.
3. **Guests are returning users too.** Sign-in is optional, so many returning people have progress only in local storage, which proxy can't see. When a guest finishes their first mission or fault, set a small, non-sensitive first-party cookie (for example `px_returning=1`, about one year, `SameSite=Lax`, no ID inside). Proxy treats *session cookie OR `px_returning`* as "send to `/home`." `/home` then hydrates guest progress on the client behind a skeleton that has the same layout as the real cards, so there's no jump.
4. **Re-verify in `/home`.** Read the session properly in the server component or data layer. Proxy checks are only a convenience: CVE-2025-29927 and later advisories showed proxy and middleware checks can be bypassed. If the session is invalid and there is no guest cookie, `redirect('/')`.
5. **Keep the hero reachable.**
   - `/?tour=1` (or a `/tour` route that renders the same component, with `rel=canonical` pointing to `/`) bypasses the redirect.
   - Link it from the home's menu ("What is ProcessX?") and the footer.
   - The logo goes to `/home` for returning users. Sign-out clears both cookies, calls `router.refresh()`, and lands on `/`.
6. **PWA `start_url`.** web.dev says start_url should take users "straight into your app, not a product landing page." Change it to `/home?source=app` and keep `id: '/'`, so installs keep their identity. `/home` must handle a brand-new installer with no cookies by redirecting to `/`, and it must work offline, so precache its shell. Add a "Today's shift" shortcut (`/home?source=app#shift`, or a direct `/shift/today`). Don't put anything user-specific in start_url; the W3C spec warns that it becomes a fingerprint.
7. **Sign-in surfaces.** Put a "Sign in" text link in the hero header and under the CTA. Show a Guest chip with "Save to account" on `/home`. Show value-moment bottom sheets after the first mission or fault, on first plant save, and when the tutor reaches its threshold. Each sheet has an equal-weight "Later," is dismissible, and appears at most once per session.

---

## (d) Links

**Products**
- Duolingo, new home screen (path): https://blog.duolingo.com/new-duolingo-home-screen-design
- Duolingo, core tabs redesign: https://blog.duolingo.com/core-tabs-redesign
- Duolingo "cracked skills" loss (designer case study): https://devansh.design/daily-refresh
- Duolingo teardown ("one obvious next action"): https://mascofast.com/blog/duolingo-app-experience-teardown
- Duolingo play-first sign-up flow: https://screenrove.com/duolingo/flows and https://kelvinpen.substack.com/p/duolingos-onboarding-they-make-you
- Delayed sign-up (+~20% DAU claim, secondary): https://uxcam.com/blog/10-apps-with-great-user-onboarding/
- Brilliant home layout: https://screensdesign.com/articles/mobile-app-home-screen-design/
- Khan Academy Unit Missions replacing Course Mastery: https://support.khanacademy.org/hc/en-us/articles/47216131257997-Why-don-t-I-see-Course-Mastery-in-the-reimagined-Khan-Academy-experience
- Khan Academy mastery grid visualisation: https://support.khanacademy.org/hc/en-us/community/posts/18735056915469-Update-New-mastery-progress-visualization-on-Course-and-Unit-pages
- Chess.com homepage settings: https://support.chess.com/en/articles/8652316-how-can-i-change-my-homepage
- Chess.com redesign feedback (lost streaks, buried games): https://www.chess.com/forum/view/site-feedback/new-interface-feedback
- Lichess Puzzle of the Day only on home: https://lichess.org/forum/lichess-feedback/puzzle-of-the-day-not-available-in-the-puzzle-tab-or-any-of-the-subitems
- NYT Games 2024 redesign: https://www.editorandpublisher.com/stories/the-new-york-times-games-app-unveils-fresh-redesign,248575
- Strava weekly snapshot / You tab: https://stories.strava.com/articles/strava-guide-set-goals-to-power-your-next-pr and https://communityhub.strava.com/t5/strava-features-chat/feedback-on-your-weekly-snapshot-feature/m-p/27616
- Figma file browser and Recents: https://help.figma.com/hc/en-us/articles/14381406380183-Guide-to-the-file-browser
- Notion Home: https://thomasjfrank.com/notion-home-everything-you-need-to-know/
- AnkiDroid deck counts: https://docs.ankidroid.org/

**Sign-up UX**
- NN/g, Don't force users to register: https://www.nngroup.com/articles/optional-registration/
- Baymard checkout and forced accounts: https://baymard.com/blog/checkout-flow-ux-optimization
- LukeW, Sign up forms must die: https://www.lukew.com/ff/666/sign-up-forms-must-die
- LukeW, More on gradual engagement (Twitter +29%): https://www.lukew.com/ff/1130/more-on-gradual-engagement
- Lazy registration pattern: https://ui-patterns.com/patterns/LazyRegistration

**Dashboards and learning analytics**
- NN/g, Dashboards and preattentive attributes: https://www.nngroup.com/articles/dashboards-preattentive/
- NN/g, 8 design guidelines for complex applications: https://www.nngroup.com/articles/complex-application-design/
- Bodily and Verbert 2017 review (PDF): https://lirias.kuleuven.be/retrieve/d7259333-f65d-4cf0-a3d0-2ce46311d7a6
- Jivet et al. 2018, License to evaluate: https://research.ou.nl/ws/portalfiles/portal/8215481/LAK_2018_Jivet_preprint.pdf
- Jivet et al. 2017, Awareness is not enough: https://www.researchgate.net/publication/318039041
- LAK '24, Have LADs lived up to the hype?: https://dl.acm.org/doi/fullHtml/10.1145/3636555.3636884

**Routing and PWA**
- Next.js authentication guide (optimistic checks in proxy): https://nextjs.org/docs/app/guides/authentication
- better-auth Next.js integration (cookie-only check in proxy): https://better-auth.com/docs/integrations/next
- web.dev, Add a web app manifest (start_url): https://web.dev/articles/add-manifest
- MDN, start_url: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/start_url
- W3C Web App Manifest (privacy note on start_url): https://www.w3.org/TR/appmanifest/
