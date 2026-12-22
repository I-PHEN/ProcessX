# What brings learners back: evidence review for ProcessX V3

*Research note, December 2026. Scope: retention mechanics in learning products, habit theory and its critics, what drives return in education specifically, notifications/email, the "promise", and low-bandwidth/African contexts. Labels used: **RCT** (randomised trial), **meta** (meta-analysis), **obs** (observational/correlational), **company** (company-reported, not independently verified).*

## Bottom line

1. **The single strongest driver of repeat use in education is being required or scheduled by an instructor.** Habit mechanics add small percentage gains on top of that. They don't replace it.
2. **Streaks work, including in a real education RCT, but only if they are forgiving.** Build in slack, make them weekly rather than daily, and never shame someone for a broken streak.
3. **Reminders lose most of their effect within weeks.** Reminders that carry personal content (your plant, your weak topic, your class) beat generic ones.
4. **Gamification on its own has small effects, and badge/points-heavy designs can undermine intrinsic motivation.** The core loop has to be competence: getting better at running a plant.
5. **Much of the famous "lift" data is company-reported** (Duolingo, Strava, Khan Academy). Use it as design inspiration, not as a prediction.

---

## (a) Mechanisms ranked by strength of evidence

### 1. Instructor-assigned or scheduled use (strongest)
- **Evidence:** In a 60,000-student RCT in Peru, the authors note that "since teachers or schools did not require it", only **5.3%** of control students used the maths platform at all over summer (Aulagnon et al., RCT). When teachers assigned ASSISTments as homework, end-of-year maths scores rose by **g = 0.18**, the equivalent of moving a student from the 50th to the 58th percentile (Roschelle et al. 2016, RCT, 43 schools). The Ghana Rori AI tutor produced **d = 0.36**. Its use was *timetabled*: two 30-minute sessions a week in study hall (Henkel et al., cluster-randomised, 11 schools, preprint). See section (b) for more.
- **In ProcessX:** Classes with a join code and assigned shifts are the primary engine. Everything else amplifies them.

### 2. Retrieval practice and spacing (the reason a return visit is worth anything)
- **Evidence:** Practice testing beats restudy (**g ≈ 0.61**, Adesope et al. 2017, meta), and spaced practice beats massed practice (Cepeda et al. 2006, meta). Among medical students, Anki volume predicts licensing scores: one Step 1 point per ~1,700 cards, standardised β = 0.195 (Deng et al. 2015, obs, n = 72). That finding is confounded by overall diligence.
- **In ProcessX:** Gibbs already remembers weak topics. Use that memory to schedule *spaced fault drills*, for example "your plant has the same cavitation symptom you missed 6 days ago". A return visit then has a learning reason, not just a streak reason.

### 3. Task-based goals and if-then plans
- **Evidence:** Across ~4,000 college students, setting *task* goals ("I will complete 4 of 5 practice exams") raised task completion and, marginally, course grades. Setting *performance* goals ("I'll get a B+") did not (Clark et al. 2020, two field experiments). Implementation intentions ("if it's Monday after lectures, then I do the shift") average **d = 0.65** on goal attainment (Gollwitzer & Sheeran 2006, meta, 94 tests). Caveat: when plan-making was scaled to 250,000 MOOC learners, it lifted early engagement but **not completion** (Kizilcec et al. 2020, PNAS).
- **In ProcessX:** At signup, ask the learner to pick a *weekly task* goal ("2 shifts a week") and a cue ("after Thursday CHE 252 lecture"). Don't ask for a grade goal.

### 4. Streaks, designed with slack
- **Evidence:**
  - Peru RCT: highlighting streaks raised weeks-active among users by **9.4 pp**, beating personalised reminders on the intensive margin. The authors found **no discouragement effect**, and streak-group students scored **0.13–0.17 SD** higher on an endline test. That test result is fragile: only 2.3% sat it.
  - Seven experiments show that *intact* logged streaks increase continued engagement, while *broken* ones depress it. Self-blame worsens the effect; the ability to "repair" a streak softens it (Silverman & Barasch 2023).
  - Goals with costly "emergency reserves" (e.g. 7 days with 2 skips) produced up to **20% more steps** and **40% more goal-days** than rigid goals (Sharif & Shu 2017).
  - Duolingo (company): a Streak Wager gave **+14% D7 retention**; the Weekend Amulet made users **+4%** more likely to return a week later.
  - Khan Academy *removed* daily streaks in 2021, saying they could be demotivating "when circumstances beyond one's control, like health or access to a device or Wi-Fi" break them. Fewer than 1% of learners used them. Khan later reintroduced *weekly* streaks.
- **In ProcessX:** Use a **weekly** streak ("shift completed this week"), not a daily one. Include one automatic freeze per month, earned freezes, and a "repair" option (two shifts next week restore it). Ghanaian students face power cuts, data running out and exam weeks, exactly the "beyond one's control" breakage Khan describes.

### 5. Personalised progress reports (weekly email)
- **Evidence:** A first-year *engineering* course sent each student a weekly email with personalised feedback based on their engagement data. Satisfaction with feedback rose and midterm scores rose slightly (Pardo et al. 2019, quasi-experimental across cohorts). In the Peru RCT, personalised reminders beat generic ones on getting students to show up at all (**3.8 vs 2.8 pp**). In a 140,000-teacher megastudy, the best weekly email pointed teachers to a *personalised* student-progress report and raised student progress by **~3–5%**; personalised nudges beat generic ones (Duckworth et al. 2025, PNAS, RCT). The effect is small, and the authors say more intensive support is needed.
- **In ProcessX:** Make the Monday email a mini-report, not a nag: what happened to your plant, last week's shift percentile, one weak topic from Gibbs, one 5-minute action. Send lecturers a class version.

### 6. Reminders and push: useful, but they decay
- **Evidence:**
  - In a micro-randomised trial (HeartSteps), the effect of suggestions **fell about 2% per day and was gone by day 28** (Klasnja et al. 2019, n = 37).
  - Duolingo's bandit, which rotates message templates and rests them so they recover their novelty, gained **+0.5% DAU** and **+2% new-user retention** over a strong baseline (Yancey & Settles 2020, KDD, company plus peer review).
  - Text and email nudges to 25,000 University of Toronto students had **no effect on grades or persistence** (Oreopoulos & Petronijevic 2019, RCTs).
- **In ProcessX:** Push should carry *real state* ("Tank T-3 high-level alarm since 06:10"), which is novel by construction. Cap it at one a day. Stop after about a week without response, Duolingo's "these reminders don't seem to be working" pattern. Don't expect push to rescue disengaged users.

### 7. Upward, matched social comparison
- **Evidence:**
  - Showing MOOC learners how their behaviour compared with *previously successful* learners significantly raised completion (Davis et al. 2017, LAK, RCT).
  - In ~1.1M runners, exercise was contagious: less-active friends spurred more-active ones, consistent with upward comparison (Aral & Nicolaides 2017, natural experiment).
  - Duolingo leagues matched by recent activity: **+17% learning time**, and highly engaged learners tripled (Mazal 2023, company).
  - Strava (company): club members upload **3×** more activities, an obviously self-selected comparison.
- **In ProcessX:** Report shift percentile *within similar learners* (same year/class) and against "students who passed CHE 3xx", not a global top-100. Leaderboards should be opt-in and weekly-resetting.

### 8. A shared daily challenge ("same for everyone")
- **Evidence:** Wordle's designer says the daily limit only worked *because* the word was the same for everyone: "if everybody was getting a different word... it wouldn't have caught on" (TechCrunch 2022). The emoji grid made results shareable without spoilers. Lab work shows experiences shared at the same time with others are felt more intensely (Boothby et al. 2014). The evidence is case-study and theory, not RCT.
- **In ProcessX:** The shift of the day is well founded. Add a spoiler-free share card ("Shift #212: ▓▓▓░ 87th pct, 1 trip avoided") for WhatsApp, the dominant channel in Ghana. Keep it to one attempt a day so it stays scarce.

### 9. Cooperation alongside competition
- **Evidence:** In 148 studies, cooperative goal structures produced higher achievement *and* better peer relationships than competitive or individualistic ones (Roseth, Johnson & Johnson 2008, meta). In the gamification meta-analysis, **competitive-collaborative** designs showed the largest point estimate for learning (g = 0.63, wide CI; Sailer & Homner 2020).
- **In ProcessX:** Run class or team goals ("Group B keeps the tank farm trip-free all week") alongside individual percentiles.

### 10. Time-boxed challenges that leave a habit behind
- **Evidence:** A 100-day reading contest with a leaderboard, run through 138 schools in India, left treated children reading **75% more** in the 12 weeks *after* it ended, with 6% less abandonment (Agrawal, Athey et al. 2023, RCT, n ≈ 9,300).
- **In ProcessX:** Semester-aligned challenges, e.g. "Mid-sem 6-week plant reliability challenge" run by a lecturer or department.

### 11. Endowed progress and the goal gradient
- **Evidence:** On a car-wash loyalty card, giving customers 2 of 10 stamps up front raised completion from **19% to 34%** versus a blank 8-stamp card (Nunes & Drèze 2006, field experiment). Customers buy faster as they approach a reward and reset afterwards (Kivetz et al. 2006).
- **In ProcessX:** Credit the first guided run toward the first mission or certificate. Show "2 shifts to Operator II". Plan the post-reward dip by revealing the next goal immediately.

### 12. Competence-first design (SDT) rather than reward layers
- **Evidence:** Simulation-based learning has a large effect on complex skills in higher education (**g = 0.85**, Chernikova et al. 2020, meta, 145 studies). Gamification as such has smaller effects (cognitive g = 0.49, motivational 0.36, behavioural 0.25; Sailer & Homner 2020). *Expected* tangible rewards undermine free-choice intrinsic motivation (d ≈ −0.36), while informational positive feedback enhances it (d ≈ +0.33) (Deci, Koestner & Ryan 1999, meta). In a semester-long class, badges and leaderboards *lowered* intrinsic motivation, satisfaction and, via motivation, exam scores (Hanus & Fox 2015, n = 71).
- **In ProcessX:** XP and badges should *inform* ("you now diagnose pump cavitation in under 60 s"). They should not pay. Offer autonomy (choose which unit to run) and relatedness (class, Gibbs that remembers you).

### 13. Belonging for learners from less-developed countries
- **Evidence:** Brief belonging and values-affirmation exercises **doubled persistence** among MOOC learners from less-developed countries and closed a 15-pp completion gap (Kizilcec et al. 2017, Science, n = 3,451). The 2020 scale-up found the benefit held only in courses that actually had a global gap.
- **In ProcessX:** Ghanaian context, local plants and KNUST/UG course codes signal "this was built for you". This one is cheap.

### 14. Variable rewards (weakest as stated)
- **Evidence:** This comes from Eyal's *Hooked* and Skinnerian theory. I found no education RCT isolating variable reward as a retention driver.
- **In ProcessX:** The living plant's daily upsets already supply *meaningful* variability. Don't add slot-machine-style loot.

---

## (b) Do classes and instructor assignment matter, and how much?

**Short answer:** Yes. It is the largest single lever in the evidence, often an order of magnitude larger than any in-app mechanic. It comes with real adoption and integrity costs.

**For:**
- **Voluntary use is tiny without assignment.** 5.3% of Peruvian students touched the platform when it wasn't required. The best streak or reminder message then moved usage by only **2.8–3.8 pp** (Aulagnon et al.). In edX MOOCs, completion was **3%** for all registrants, **15%** for those who intended to finish and **46%** for those who paid for a verified certificate (Reich & Ruipérez-Valiente 2019). Commitment and stakes dominate.
- **A small amount of credit buys most of the participation.** Ungraded online quizzes in a medical physiology course drew about **50–60%** participation, and participation rose as credit increased (Kibble 2007). Homework completion maximises once homework is worth **10–15%** of course points; more adds nothing (Kontur & Terry 2014). Quizzes built *directly* from homework raised completion by 15%.
- **Learning effects appear when use is embedded.** ASSISTments as assigned homework with teacher PD gave g = 0.18. Rori in timetabled sessions in Ghana gave d = 0.36. Labster combined *with* teaching gave a 101% gain versus 76% for the simulation alone (Bonde et al. 2014: small n, and the authors include Labster's founders).
- **Teacher-facing reports move student activity.** Weekly personalised progress emails to teachers raised student progress by 3–5% (Duckworth et al. 2025). The class-dashboard email is a cheap lever.

**Against or cautions:**
- **Assignment does not guarantee dosage.** Even in teacher-adopted Khan Academy/MAP Accelerator classrooms, only a small minority of students hit the recommended 30 min/week (vendor reports suggest ~5–9%). Those who did showed better-than-projected growth (obs, company).
- **Lecturers try and drop tools.** About **one-third** of physics faculty who tried a research-based teaching method later abandoned all of them (Henderson et al. 2012). With institutional support, attrition was near zero: 1 of 70 at UBC (Wieman et al. 2013).
- **Credit invites gaming.** Kibble found "widespread inappropriate use" of unsupervised quizzes once they counted. Server-scored, per-student-seeded shifts would limit answer sharing.
- **Mandatory use can crowd out intrinsic motivation** (Hanus & Fox; Deci et al.). It also creates semester seasonality, with usage collapsing in vacations and after exams.
- **No study found** on lecturer-assigned *process simulators* specifically, or on classes in Ghanaian universities.

**Implication for ProcessX:** Build classes, but design them for the lecturer's 5 minutes, not the student's:
- One-tap "assign this week's shift"
- Auto-graded completion export (CSV the lecturer can upload to the LMS)
- A Monday class digest
- Suggested weight of ~5–10% "participation"

Recruiting 2–3 KNUST lecturers with hands-on support (the UBC model) is likely worth more than any streak tweak. Expect the self-directed, habit-driven path to matter more for graduates and working engineers, who have no lecturer.

---

## (c) Ethical guardrails and things to avoid

1. **No shame on broken streaks.** Don't notify "you broke your streak" (Silverman & Barasch found such messaging drives drop-off). Offer a repair. Remember that power and data outages are not the learner's fault.
2. **Weekly, not daily, obligations.** Daily streaks plus loss aversion are how "streak anxiety" forms. A qualitative Duolingo study documents learners optimising for streaks and XP instead of learning ("When gamification spoils your learning", [arXiv 2203.16175](https://arxiv.org/abs/2203.16175)).
3. **One push a day, maximum, and only with real content.** Ask for permission after a meaningful moment, behind a user gesture, never on first load. Average web notification prompts are granted only about **10% (desktop) / 21% (Android)** of the time (Bilogrevic et al. 2021). Provide a frequency choice and a one-tap "pause for exams".
4. **No variable-ratio loot, no fake scarcity, no countdown pressure, no guilt-trip copy** (the "nagging" and "interface interference" categories in Gray et al. 2018; Mathur et al. 2019).
5. **Data cost is an ethical issue in Ghana.** The NCA's 2024 average for 1 GB was about GH₵6.3, ranging up to ~GH₵17, which is close to a day's minimum wage. Keep shifts light, work offline, and never auto-play heavy assets from a notification.
6. **Percentiles should hurt no one publicly.** Make class leaderboards opt-in, show nothing below a threshold, and frame comparison against your own past and against people who passed.
7. **Apply Eyal's own test.** Would we want our own students using this? Does it improve their lives? Stopping should be easy and guilt-free.
8. **Be honest in the promise.** Don't claim exam outcomes we haven't measured (see below).

---

## The "promise": state a task, not an outcome

- Duolingo's outcome claims ("5 units ≈ 4 university semesters" of reading and listening) come from company-authored whitepapers, one later peer-reviewed. They are effective marketing but narrow in what they measure.
- The research favours **task-framed commitments**: "2 shifts a week" (Clark et al.) plus an if-then cue (Gollwitzer & Sheeran). Stated intent correlates with completion (MOOC intenders completed 15% vs 3% overall), but asking for intent at scale didn't raise completion (Kizilcec et al. 2020).
- Brilliant and Khan Academy publish little retention data. I found no credible figures.

**Suggested ProcessX promise:** "Five minutes, twice a week: run the plant, catch the fault, and walk into your unit-ops exam having already seen it fail." Measure it before claiming any grade outcome.

---

## Platform notes (push and badges)

- **iOS:** Web push and `setAppBadge` work only for PWAs *added to the Home Screen* (iOS/iPadOS 16.4+). The permission request must come from a tap. Every push must show a visible notification. The badge appears only if notification permission is granted (WebKit 2023).
- **Most Ghanaian students are on Android Chrome,** where push and badging work in the browser and the installed PWA.
- **Push-frequency "opt-out" statistics** (e.g. "46% opt out at 2–5 pushes a week") trace back to vendor surveys with unclear provenance. I treat them as unreliable.

---

## (d) Annotated bibliography

**Education RCTs and field studies**
- Aulagnon, Cristia, Cueto & Malamud, *Streaks to success* (Econ. Educ. Rev. 2025; [IPR WP-26-05](https://www.ipr.northwestern.edu/documents/working-papers/2026/wp-26-05.pdf), [NBER w34173](https://www.nber.org/papers/w34173)). 60k students, Peru. The best streak evidence in education. Includes the 5.3% voluntary-use baseline.
- Roschelle et al. 2016, *Online mathematics homework increases student achievement*, [AERA Open](https://journals.sagepub.com/doi/10.1177/2332858416673968). Assigned homework system, g = 0.18.
- Henkel et al. 2024, *AI math tutor in Ghana*, [arXiv 2402.09809](https://arxiv.org/abs/2402.09809). d = 0.36, about $5/student, low-bandwidth. Preprint with school-level randomisation and only 11 schools.
- Clark, Gill, Prowse & Rush 2020, *Using goals to motivate college students*, [REStat](https://ideas.repec.org/a/tpr/restat/v102y2020i4p648-663.html). Task goals work; performance goals don't.
- Kizilcec et al. 2020, *Scaling up behavioral science interventions in online education*, [PNAS](https://www.pnas.org/doi/10.1073/pnas.1921417117). Sobering: effects shrink at scale.
- Kizilcec et al. 2017, *Closing global achievement gaps in MOOCs*, [Science](https://www.science.org/doi/10.1126/science.aag2063). Belonging interventions for learners in less-developed countries.
- Oreopoulos & Petronijevic 2019, *The remarkable unresponsiveness of college students to nudging*, [NBER w26059](https://www.nber.org/papers/w26059). Null effects on grades.
- Duckworth et al. 2025, *Email nudges to teachers boost student math achievement*, [PNAS](https://www.pnas.org/doi/10.1073/pnas.2418616122). Personalised teacher reports; small effects.
- Agrawal, Athey, Kanodia & Palikot 2023, *Digital interventions and habit formation in edtech*, [arXiv 2310.10850](https://arxiv.org/abs/2310.10850). A contest leaves a lasting habit.
- Davis et al. 2017, *Follow the successful crowd*, [LAK](https://doi.org/10.1145/3027385.3027411). Social-comparison feedback raises MOOC completion.
- Pardo et al. 2019, *Using learning analytics to scale personalised feedback*, [BJET](https://doi.org/10.1111/bjet.12592). Weekly personalised email in an engineering course.
- Kibble 2007, [Adv. Physiol. Educ.](https://journals.physiology.org/doi/full/10.1152/advan.00027.2007). Credit raises quiz participation but invites gaming.
- Kontur & Terry 2014, *How different incentives affect homework completion*, [arXiv 1305.2342](https://arxiv.org/abs/1305.2342). 10–15% of course credit is enough.
- Reich & Ruipérez-Valiente 2019, *The MOOC pivot*, [Science](https://webs.um.es/jruiperez/papers/journals/2019_Science_MOOCPivot_postprint.pdf). Completion of 3% overall vs 46% for verified learners.
- Hanus & Fox 2015, [Computers & Education](https://doi.org/10.1016/j.compedu.2014.08.019). Gamified course lowered intrinsic motivation and exam scores.
- Bonde et al. 2014, [Nature Biotechnology](https://doi.org/10.1038/nbt.2955). Labster gains, larger when combined with teaching. Conflict of interest.
- Henderson, Dancy & Niewiadomska-Bugaj 2012, [PRST-PER](https://eric.ed.gov/?id=EJ977809), and Wieman et al. 2013, [PRST-PER](https://doi.org/10.1103/PhysRevSTPER.9.023102). Faculty abandonment, and how institutional support prevents it.
- Deng et al. 2015, [Perspect. Med. Educ.](https://pmc.ncbi.nlm.nih.gov/articles/PMC4673073/). Anki use and licensing scores. Correlational.

**Meta-analyses and theory**
- Sailer & Homner 2020, *The gamification of learning*, [Educ. Psych. Review](https://link.springer.com/content/pdf/10.1007/s10648-019-09498-w.pdf).
- Chernikova et al. 2020, *Simulation-based learning in higher education*, [RER](https://journals.sagepub.com/doi/10.3102/0034654320933544). g = 0.85.
- Deci, Koestner & Ryan 1999, [Psych. Bulletin](https://home.ubalt.edu/tmitch/642/articles%20syllabus/Deci%20Koestner%20Ryan%20meta%20IM%20psy%20bull%2099.pdf). Rewards and intrinsic motivation.
- Roseth, Johnson & Johnson 2008, [Psych. Bulletin](https://www.apa.org/pubs/journals/releases/bul-1342223.pdf). Cooperation vs competition.
- Gollwitzer & Sheeran 2006, [Adv. Exp. Soc. Psych.](https://doi.org/10.1016/S0065-2601(06)38002-1). Implementation intentions, d = 0.65.
- Adesope, Trevisan & Sundararajan 2017, *Rethinking the use of tests*, [RER](https://doi.org/10.3102/0034654316689306). Practice testing. Cepeda et al. 2006, [Psych. Bulletin](https://doi.org/10.1037/0033-2909.132.3.354). Spacing.
- Lally et al. 2010, *How are habits formed*, [EJSP](https://doi.org/10.1002/ejsp.674). Median 66 days to automaticity, range 18–254; a missed day doesn't derail formation (n = 82, much dropout).
- Fogg 2009, *A behavior model for persuasive design*, [Persuasive '09](https://dl.acm.org/doi/10.1145/1541948.1541999). B = MAP. Conceptual, not tested.
- Eyal, *Hooked* (2014). Practitioner model whose ethics chapter critics call thin; no direct education evidence.
- Silverman & Barasch 2023, *On or off track: how (broken) streaks affect consumer decisions*, [JCR](https://doi.org/10.1093/jcr/ucac029).
- Sharif & Shu 2017, *Benefits of emergency reserves*, [JMR](https://marketing.wharton.upenn.edu/wp-content/uploads/2016/10/The-Benefits-of-Emergency-Reserves-Greater-Preference-and-Performance-for-Goals-having-Slack-with-a-Cost.pdf).
- Nunes & Drèze 2006, *The endowed progress effect*, [JCR](https://www.researchgate.net/publication/23547282_The_Endowed_Progress_Effect_How_Artificial_Advancement_Increases_Effort). Kivetz, Urminsky & Zheng 2006, *Goal-gradient*, [JMR](https://www.columbia.edu/~rk566/Session4/Goal-Gradient_Illusionary_Goal_Progress.pdf).
- Aral & Nicolaides 2017, *Exercise contagion*, [Nature Comms](https://www.nature.com/articles/ncomms14753).
- Boothby, Clark & Bargh 2014, *Shared experiences are amplified*, Psychological Science 25(12). Cited from memory; I did not re-fetch it.

**Notifications and platform**
- Yancey & Settles 2020, *Sleeping, recovering bandit*, [KDD / Duolingo](https://research.duolingo.com/papers/yancey.kdd20.pdf).
- Klasnja et al. 2019, *HeartSteps micro-randomised trial*, [Ann. Behav. Med.](https://academic.oup.com/abm/article/53/6/573/5091257).
- Bilogrevic et al. 2021, *"Shhh… be quiet!"* (Chrome permission prompts), [USENIX Security](https://www.usenix.org/system/files/sec21summer_bilogrevic.pdf).
- WebKit, [Web Push for web apps on iOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) and [Badging for Home Screen web apps](https://webkit.org/blog/14112/badging-for-home-screen-web-apps/).

**Company-reported (use with care)**
- Duolingo: [streak experiments](https://blog.duolingo.com/how-streaks-keep-duolingo-learners-committed-to-their-language-goals/); [streak habit research](https://blog.duolingo.com/how-duolingo-streak-builds-habit) (7-day streakers 3.6× more likely to finish a course; selection bias); [notification bandit](https://blog.duolingo.com/hi-its-duo-the-ai-behind-the-meme/); [efficacy studies](https://www.duolingo.com/efficacy/studies).
- Mazal 2023, [How Duolingo reignited user growth](https://www.lennysnewsletter.com/p/how-duolingo-reignited-user-growth), Lenny's Newsletter. Leagues gave +17% learning time; current-user retention was the key metric.
- Khan Academy, [retiring daily streaks (2020)](https://support.khanacademy.org/hc/en-us/community/posts/360075847492-Update-Streaks-are-going-away-on-January-4-2021) and [weekly streaks](https://blog.khanacademy.org/?p=17224); [MAP Accelerator brief](https://blog.khanacademy.org/wp-content/uploads/2023/09/MAP_Accelerator_21_22_Brief-1.pdf).
- Strava, [Year in Sport](https://press.strava.com/articles/strava-releases-annual-year-in-sport-trend). Self-selected comparisons.
- Wordle: [TechCrunch interview](https://techcrunch.com/2022/05/04/wordle-new-york-times-user-growth) and [Slate](https://slate.com/culture/2022/01/wordle-game-creator-wardle-twitter-scores-strategy-stats.html).

**Ghana and low-bandwidth context**
- NCA Ghana 2024, [The cost of 1GB of mobile data in Ghana](https://nca.org.gh/wp-content/uploads/2024/07/The-Cost-of-1GB-of-Data-in-Ghana.pdf).
- [Labari Journal](https://labarijournal.com/ghanaians-wanted-cheaper-data-bundles-but-data-costs-are-about-more-than-just-bundles/): data cost vs minimum wage.
- [KNUST lab-simulation app](https://medium.com/digital-universities-in-africa/building-a-digital-application-to-simulate-engineering-lab-practicals-in-kumasi-ghana-708e017e9778): 200+ students per class, ~15 lab PCs.
- [OAU hybrid online labs](https://pdfs.semanticscholar.org/977b/d646b4797690ace925cec958af3a85d09b1d.pdf): falls back to simulation at 8–16 kbps.
- **Gap:** I found no rigorous retention study of engineering or process simulators in African universities. ProcessX could generate that evidence itself, for example by A/B testing weekly vs daily streaks or randomising the class-digest email.
