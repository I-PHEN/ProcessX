# Learning-design evidence for ProcessX

*Evidence review, December 2026. Scope: how to build physical intuition and equation sense with interactive simulations and an AI tutor. Running examples: shell-and-tube exchanger E-100 and CSTR R-100.*

**How to read the strength ratings**
- **Strong**: several meta-analyses or large RCTs agree.
- **Moderate**: a meta-analysis with large heterogeneity, or a few good RCTs.
- **Emerging**: one or two RCTs, or studies done in one setting only.
- **Weak**: design-based, qualitative or self-report evidence only.

All effect sizes are standardized mean differences (d or g). For context, a typical year of university instruction moves concept-inventory scores by a few tenths of an SD.

---

## Summary first

The best-supported pattern has four parts:

1. Students commit to a prediction.
2. They manipulate a simulation that makes the invisible visible.
3. They explain the discrepancy in their own words.
4. They are tested later, mixed in with other topics.

Run this inside guided rather than open-ended exploration. Keep a tutor that withholds answers but is grounded in vetted solutions. Measure success with concept-inventory and prediction items, not recall.

ChemE-specific evidence is thin. Most of the rigorous work comes from physics education and cognitive psychology, so ProcessX should plan to run its own A/B tests (principle 14).

---

## (a) Design principles

### 1. Predict before you touch the slider (commit, then reveal)

**Evidence.** Crouch, Fagen, Callan and Mazur (2004) compared four groups:
- students who passively watched a demonstration;
- students who saw no demonstration at all;
- students who predicted the outcome first;
- students who predicted and then discussed.

The passive watchers scored no better than the students who saw nothing. The predict and discuss groups scored significantly higher on related test items. Final course grades did not differ, so this is a targeted effect, not a miracle.

Falconer's LearnChemE group puts its simulations inside clicker ConcepTests for this reason. Prince, Vigeant and Nottis built predict-and-test inquiry activities for heat transfer and showed concept-inventory gains (HECI) over traditional classes (Chem. Eng. Educ. 2016).

**Strength:** Moderate. The mechanism is consistent across studies; effect sizes vary.

**In ProcessX:**
- *E-100.* Before the student doubles cooling-water flow, the lab freezes. The student drags a ghost marker to predict the new hot-side outlet temperature on the T-vs-length plot, then the simulation runs. The ghost stays visible next to the real curve.
- *R-100.* Before raising feed temperature by 5 K, the student picks one: "conversion rises a little", "a lot", or "it jumps".

Log every prediction. Prediction accuracy is your best intuition metric (principle 13).

### 2. Struggle first, then tell: productive failure and invention

**Evidence.** Sinha and Kapur (2021, *Review of Educational Research*) meta-analysed 53 studies (166 comparisons) of problem solving before instruction against instruction first:
- overall g = 0.36 [0.20, 0.51] on conceptual understanding and transfer;
- g = 0.37 to 0.58 when designs followed productive-failure principles closely;
- about 0.87 after their publication-bias correction (treat that figure sceptically);
- the effect reversed for young children.

Schwartz et al. (2011) had students *invent* an index from contrasting cases before being told the formula. Their procedural skill matched a tell-and-practice group, but they transferred the ratio structure to new topics more often.

**Strength:** Moderate. The key is that a consolidating explanation must follow the struggle.

**In ProcessX:**
- *E-100 "Invent the driving force" mini-task.* Show three exchanger runs: co-current, counter-current, and a long counter-current one with a temperature cross. Ask students for one number per run that predicts duty. Most will try the arithmetic mean ΔT. Then reveal ΔT_lm and show exactly where the arithmetic mean fails.
- *R-100.* Plot heat-generation and heat-removal data before naming them, and ask where the reactor could sit. Then teach the S-curve.

Keep these tasks short (5 to 10 minutes) and always follow them with Gibbs or guide consolidation.

### 3. Guided, not pure, discovery: implicit scaffolding

**Evidence.**
- Lazonder and Harmsen (2016, 72 studies): guidance during inquiry improved learning outcomes (d = 0.50), and the more specific the guidance, the bigger the effect on performance.
- D'Angelo et al. (2014, SRI meta-analysis, K–12 STEM): simulations beat no simulation on achievement (g ≈ 0.62), and simulations with added scaffolding beat plain ones (g ≈ 0.49).
- PhET's think-aloud work (Adams et al. 2008, more than 200 interviews) found simulations engage and teach "only if the student's own questions drive" the interaction. It also found that interface friction diverts attention from the physics.
- PhET's answer is *implicit scaffolding* (Podolefsky et al. 2010, 2013): constrain which controls exist, give instant visual feedback, and show the invisible. Students should feel free while the design steers them.

**Strength:** Strong for "guidance beats none". Moderate for specific scaffold types.

**In ProcessX:**
- Each lab opens with 2 or 3 sliders, not 12. More appear as challenges are completed. For E-100, start with flows only, then add area and U, then fouling.
- Challenges are framed as questions ("Can you get the cold outlet above 60 °C without touching area?") rather than instructions.
- Run 4 to 6 think-aloud sessions with KNUST students per unit lab before launch, as PhET does.

### 4. Make the invisible visible; salience beats photorealism

**Evidence.** Finkelstein et al. (2005) replaced real circuit equipment with the PhET simulation, which shows electron flow. Simulation students outperformed real-equipment students on a conceptual exam, and they were faster at building and explaining a *real* circuit afterwards.

Chernikova et al. (2020) meta-analysed 145 studies of simulation-based learning in higher education and found large positive effects on complex skills.

Makransky, Terkildsen and Mayer (2019) ported a lab simulation into an immersive VR headset. Presence rose (d = 1.30), but learning fell (d = 0.80) and EEG-measured cognitive load rose. Fidelity and immersion are not the point; salient cues are.

**Strength:** Moderate to strong.

**In ProcessX:**
- *E-100.* Colour the tube bundle and shell fluid by local temperature so the ΔT along the length is literally visible. Animate heat-flux arrows whose thickness is proportional to local q″. Make fouling a visible layer whose thickness drives the U readout.
- *R-100.* Show concentration as particle density and reaction rate as flicker intensity.

The cutaway "autopsy" mode should exaggerate the instructive feature, not just look realistic.

### 5. Turn equations into stories: symbolic forms and blended reasoning

**Evidence.** Sherin (2001) found that successful physics students read equations through *symbolic forms*: small conceptual schemas tied to symbol patterns. Examples are "base + change", "balancing" (generation = removal) and "prop+/prop−" (more of this means more or less of that). Kuo, Hull, Gupta and Elby (2013) showed that students who blend these forms with formal algebra find conceptual shortcuts.

A 2020 quasi-experiment by Kuo et al. (*PRPER*) taught this kind of math sensemaking explicitly. Students did better on "calculation-concept crossover" items (using reasoning to answer quantitative questions and vice versa), but not on standard problems.

**Strength:** Weak to emerging. The cognitive account is rich, but outcome trials are few. This is the most on-mission principle for ProcessX and the least proven, so instrument it.

**In ProcessX:**
- Every governing equation gets a one-line story and a hoverable anatomy:
  - *Q = U·A·ΔT_lm* is "rate = how easily heat gets through × how much wall × how hard it's pushed" (prop+ on all three). Hovering U highlights the tube wall and fouling layer in 3D; A highlights the bundle; ΔT_lm highlights the colour gradient.
  - *CSTR design equation V = F_A0·X / (−r_A)* is "size = how much you must convert ÷ how fast it happens at the exit condition". Show it as a Levenspiel rectangle that grows as the student pushes X.
  - *Multiple steady states* is a "balancing" form: the reactor sits where heat generated equals heat removed. Students drag the removal line and watch intersections appear and vanish.
- Gibbs should ask "which term changed, and which way?" before any number is computed.

### 6. Linked multiple representations: equation ↔ graph ↔ 3D

**Evidence.** Ainsworth's DeFT framework (2006) explains why multiple representations help *only* when learners can translate between them. Unlinked representations add load without benefit.

de Jong, Linn and Zacharia (2013, *Science*) argue that physical and virtual labs have complementary affordances. Virtual labs excel at idealization, at showing hidden variables, and at fast and repeatable variation.

**Strength:** Moderate for dynamic linking. Strong for the claim that unlinked multiple representations often fail.

**In ProcessX:** Every slider change updates the 3D scene, the governing-equation readout (with the changed term highlighted) and one canonical plot at the same moment.
- *E-100:* the T-vs-length profile.
- *R-100:* the generation/removal S-curve with the operating point marked.
- *T-101:* the McCabe–Thiele staircase.
- *P-100:* pump and system curves with the NPSH margin.

Limit each view to one primary plot to control load.

### 7. Target the documented misconceptions with discrepant events

**Evidence.** The Thermal and Transport Concept Inventory work (Miller, Streveler, Olds, Chi et al., 2006–2011) found robust misconceptions that persist into senior year in chemical and mechanical engineering:
- **Rate vs amount.** Students assume anything that speeds heat transfer also increases total heat transferred.
- **Heat vs temperature.**
- **Steady state vs equilibrium.**

They trace these to Chi's account of *emergent* processes being misread as direct ones. Prince, Vigeant and Nottis designed inquiry activities aimed at these exact confusions and reported concept-inventory gains (2009–2016).

**Strength:** Strong for the existence of the misconceptions. Moderate for the repair activities.

**In ProcessX:**
- *E-100.*
  - "Double U. Does Q double?" No: the outlet temperatures approach each other and ΔT_lm collapses. Show diminishing returns on a Q-vs-A plot.
  - "Temperatures are constant, so is nothing happening?" Steady state is not equilibrium; heat is flowing at full duty.
- *R-100.*
  - "Hotter is always more conversion." Not with an exothermic reversible reaction, and runaway is a risk.
  - "Steady state means the reaction has stopped."
  - "A reactor has one answer for given inputs." Multiple steady states and hysteresis say otherwise: ramp the feed temperature up and back down and the reactor ignites and extinguishes at different points.
- Write each lab's quiz items from these misconceptions.

### 8. Prompt self-explanation after every reveal

**Evidence.** Bisra et al. (2018) meta-analysed 64 reports and found self-explanation prompts raise learning, g = 0.55 [0.45, 0.65]. Koretsky's group found that requiring written justifications on ConcepTests changes how students reason.

**Strength:** Strong.

**In ProcessX:** After each prediction reveal, ask for one sentence: "Why did the cold outlet rise less than you expected?" Gibbs judges the explanation against a rubric that names the mechanism (ΔT_lm fell). It replies with a question, not a verdict. Explanations can be typed or spoken by voice.

### 9. Retrieval practice, spaced over days

**Evidence.**
- Adesope et al. (2017, 118 studies): practice testing g = 0.61 overall; 0.51 against restudy; larger (about 0.82) with 1–6 day gaps before the final test.
- Cepeda et al. (2006, 317 experiments): spacing beats massing, and longer retention needs longer gaps.

**Strength:** Strong. This is among the most replicated findings in learning science, though most studies test facts. Evidence for conceptual and transfer outcomes is thinner but positive.

**In ProcessX:** "Shift of the day" opens with 3 quick prediction items drawn from units the student finished 2, 7 and 21 days earlier. For example: "Fouling doubles. Which way does the E-100 hot outlet move?" Use a simple spacing scheduler per concept, not per unit.

### 10. Interleave units and fault types

**Evidence.** Brunmair and Richter (2019; 59 studies) found interleaved practice beats blocked practice, g = 0.42. The effect is largest when categories are *similar and easily confused*: the paper's title is "Similarity matters". It is small in math and negative for some verbal material.

**Strength:** Moderate.

**In ProcessX:** Fault-diagnosis missions mix causes that produce similar symptoms. Rising reactor temperature could come from:
- coolant fouling in R-100's jacket;
- a P-100 flow loss from cavitation;
- a feed-composition upset.

Students must discriminate between them. Don't run five heat-exchanger faults in a row.

### 11. Worked examples for procedures, fading as expertise grows

**Evidence.**
- Worked examples help novices learn procedures, and fading the worked steps helps the transition to independent solving (Renkl and Atkinson, 2002–2007). One engineering replication on circuits did not show a fading benefit (Reisslein 2006).
- Tetzlaff et al. (2025) meta-analysed the expertise-reversal effect: high assistance helps low-prior-knowledge learners (d ≈ 0.51) and hurts high-prior-knowledge ones (d ≈ −0.43).
- This complements principle 2. Use invention or productive failure for *concepts*, and worked examples for multi-step *procedures*.

**Strength:** Strong for novices. Moderate for the fading specifics.

**In ProcessX:** The LMTD/F-correction calculation and the Rachford–Rice iteration in V-102 should start as fully worked, interactive examples (click to reveal each step). Then fade one step per problem, removing the last step first. Gibbs decides how much to fade from the student's error history. Working engineers, the later audience, should get the problem first with examples available on request.

### 12. Gibbs: a structured, grounded tutor that won't do the thinking for students

**Evidence.**
- **Kestin et al. (2025, *Scientific Reports*), Harvard physics RCT, N = 194, crossover design.** A GPT-4 tutor beat an in-class active-learning lesson: regression effect 0.63, and 0.73–1.3 SD by quantile regression.
  - The tutor guided students *sequentially* through each problem part.
  - Its prompts were grounded in expert-written *step-by-step solutions* to curb hallucination.
  - It was designed to manage cognitive load.
  - Limits: an immediate post-test only, two topics, one elite university.
- **Bastani et al. (2025, *PNAS*), about 1,000 Turkish high-school students.** Unrestricted GPT-4 ("GPT Base") raised practice scores 48% but *lowered* later unassisted exam scores 17%. Students used it as a crutch. A tutor version that gave teacher-designed hints instead of answers largely removed the harm.
- **Fan et al. (2025, *BJET*).** ChatGPT help improved the work students produced but not their knowledge or transfer. The authors call this "metacognitive laziness".
- **De Simone et al. (2025, World Bank), Edo State, Nigeria, RCT.** Six weeks of teacher-supervised, paired GPT-4 after-school sessions gave +0.31 SD overall and +0.23 SD in English, at about US$48 per pupil. This is the most relevant West African evidence. The study is still a working paper by World Bank authors.
- **Eedi/Google DeepMind (2025, UK RCT, N = 165).** Human tutors supervised the AI's draft messages. The human-AI team matched human tutors at fixing misconceptions and beat them on transfer to new topics (66% vs 61%).
- **Oreopoulos and Low (NBER, 2026), Khanmigo, 18 Tennessee schools.** Only about 0.06 SD per year, no better than Khan practice without AI. Engagement dropped once the tutor refused to give answers. *Withholding answers is necessary but not sufficient; the tutor must still feel useful.*
- **Li et al. (2026, arXiv).** A pre-registered RCT with 7,200 students at 19 universities found instructor-designed AI tools improved scores on proctored, AI-free exams. I did not verify effect sizes.

**Strength:** Emerging but consistent. Structured, grounded, hint-based tutors help; open chatbots can harm independent performance.

**Design rules for Gibbs:**
1. **Ground every reply.** Use the live simulation state, the unit guide, and a vetted solution or rubric for every mission and quiz item. Gibbs never computes plant numbers from its own head; it reads them from the simulation.
2. **Attempt first.** Gibbs asks for the student's prediction or attempt before helping.
3. **Use a hint ladder.** Go from a question, to pointing at the relevant term ("look at ΔT_lm"), to a partial step, to a worked step. Give the full answer only after a real attempt, then immediately follow with "now explain why" (principle 8).
4. **Sequence multi-part problems** explicitly, as Kestin did. Don't rely on the prompt alone.
5. **Stay useful.** Short replies, quick wins, and an "I'm stuck" button that gives a concrete next step. This avoids the Khanmigo engagement collapse.
6. **Give instructors a dashboard and configuration**, to support supervised, classroom use as in the Nigeria and Eedi studies.
7. **Make it hard to just collect answers.** Graded quizzes run with Gibbs in Socratic-only mode, and the transcript can be reviewed.

### 13. Assess intuition, not recall

**Evidence.**
- Concept inventories such as the TTCI and HECI, and the Concept Warehouse ConcepTests (Koretsky), measure qualitative reasoning that calculation skill does not predict.
- Kuo et al.'s (2020) calculation-concept crossover items separate sensemaking from rote procedure.
- Price, Kim, Burkholder, Fritz and Wieman (2021) identified 29 decisions that experts make in authentic science and engineering problem solving. Their follow-up (2022) turned this into a practical way to assess expertise: give an authentic scenario and score the decisions students make.

**Strength:** Strong that recall and calculation do not equal conceptual understanding. Moderate for the specific formats.

**Item types for ProcessX:**
- **Direction-and-magnitude predictions.** "Fouling factor doubles: hot outlet ↑ / ↓ / –, a little or a lot?" Score them with a confidence rating, which turns them into two-tier items.
- **Crossover items.** For example: "Without calculating, which design needs more area, and by roughly what factor?"
- **Sanity checks.** "A classmate's spreadsheet says the cold outlet is above the hot inlet in co-current flow. What's wrong?"
- **Diagnosis from symptoms**, using the plant's fault cases, with decisions scored (what to check first and why).
- **Transfer items** to an unseen unit or configuration, such as a plate exchanger or a PFR compared with a CSTR.
- **Pre/post tests on validated instruments.** Run selected TTCI or HECI items on a KNUST cohort so you can report a real effect size.

### 14. Run your own experiments

**Evidence.** Effects vary widely across settings (compare Kestin's 0.73–1.3 SD with Khanmigo's 0.06). There is almost no rigorous ChemE-specific outcome research: LearnChemE's evaluation is mostly student surveys, and Koretsky's virtual-CVD work is mostly perception data.

**In ProcessX:** Randomize at the feature level. Examples: prediction on vs off, or Gibbs hint ladder vs direct explanation. The outcome measure should be delayed transfer and prediction items, not time-on-site. This is cheap for a web app and would also produce publishable evidence for KNUST partners.

---

## (b) What to avoid

1. **Unguided sandboxes as the main experience.** Free play with all sliders unlocked produces engagement without learning, unless students arrive with their own questions (Adams 2008; Lazonder and Harmsen 2016).
2. **Watch-only demos and cinematics.** Passive viewing equals no demo (Crouch 2004). Every animation should follow a prediction.
3. **An answer-machine AI.** Unrestricted LLM help raises practice scores while lowering independent performance (Bastani 2025; Fan 2025). Also avoid the opposite failure: a preachy tutor that refuses everything and gets abandoned (Oreopoulos and Low 2026).
4. **An ungrounded tutor doing engineering arithmetic.** LLMs make confident numerical and unit errors. Kestin had to ground prompts in step-by-step solutions. Gibbs must read values from the simulator.
5. **Chasing fidelity or immersion for its own sake.** Immersive VR raised presence but cut learning (Makransky 2019). Photoreal pipes that hide the temperature gradient are worse than a stylized but salient view.
6. **Unlinked representation overload.** Four plots, a P&ID and a 3D model updating independently splits attention (Ainsworth 2006).
7. **Quizzes that test recall or plug-and-chug only.** They will show "mastery" while the rate-vs-amount misconception survives (TTCI data from senior students).
8. **Blocking all practice by unit.** Interleave once the basics are in place (Brunmair and Richter 2019).
9. **Productive failure without consolidation**, or used for multi-step procedures. The benefit depends on the explanation that follows; for procedures, use worked examples.
10. **Overclaiming that ProcessX replaces physical labs.** Evidence supports virtual labs for conceptual understanding (Finkelstein 2005) and as complements (de Jong 2013; Koretsky). It does not support them for hands-on skills, safety culture or messy real data. Position ProcessX as making scarce physical lab time count.
11. **Treating learning-styles matching (visual or auditory learner) as a design driver.** Matching instruction to self-reported style has repeatedly failed to improve learning (Pashler et al. 2008, *Psychological Science in the Public Interest*; not re-verified here).

---

## Gaps and honest caveats

- **ChemE-specific evidence:**
  - There are no RCTs on simulation-based learning of CSTR multiple steady states, McCabe–Thiele, NPSH or Rachford–Rice that I could find.
  - LearnChemE's large library (more than 400 simulations) is supported mainly by student comments.
  - Operator training simulator (OTS) reviews (Patle et al. 2019; Patle, Ahmad and Rangaiah 2014) describe wide industrial use and argue it works for abnormal-situation training. The outcome data are mostly perception-based and small-sample.
- **"Equations as stories"** rests on strong qualitative cognitive research (Sherin, Redish, Kuo) and limited outcome data.
- **AI tutoring trials** mostly measure immediate post-tests over weeks, not semester-long retention or transfer.
- **Embodied and gesture-based learning** has a theoretical literature, but I found nothing directly applicable to process equipment. Direct manipulation (sliders and drag) is well supported via PhET; going beyond it is speculative.

---

## (c) Annotated bibliography

**Simulations and virtual labs**
- Finkelstein et al. (2005). [When learning about the real world is better done virtually](https://journals.aps.org/prper/pdf/10.1103/PhysRevSTPER.1.010103). *PRST-PER* 1, 010103. A simulation replaced real circuit equipment, and students did better on concepts and on building real circuits.
- Adams et al. (2008). [A study of educational simulations, Part I: engagement and learning](https://phet.colorado.edu/publications/PhET_Interviews_I.pdf). More than 200 think-aloud interviews; engagement needs student-driven questions.
- Podolefsky, Moore and Perkins (2013). [Implicit scaffolding in interactive simulations](https://arxiv.org/pdf/1306.6544). PhET's design framework.
- D'Angelo et al. (2014). [Simulations for STEM learning: systematic review and meta-analysis](https://www.sri.com/wp-content/uploads/2021/12/simulations-for-stem-learning-full-report.pdf). SRI. Simulation vs none g ≈ 0.62; scaffolded vs plain g ≈ 0.49 (K–12).
- Chernikova et al. (2020). [Simulation-based learning in higher education: a meta-analysis](https://journals.sagepub.com/doi/10.3102/0034654320933544). *RER* 90(4). 145 studies; large effects on complex skills.
- de Jong, Linn and Zacharia (2013). [Physical and virtual laboratories in science and engineering education](https://www.science.org/doi/10.1126/science.1230579). *Science* 340. Complementary affordances.
- Makransky, Terkildsen and Mayer (2019). [Adding immersive VR … more presence but less learning](https://www.sciencedirect.com/science/article/abs/pii/S0959475217303274). *L&I* 60.
- Falconer (2016). [Combining interactive thermodynamics simulations with screencasts and ConcepTests](https://journals.flvc.org/cee/article/download/87726/84521/111431). *CEE* 50(1). The LearnChemE model; evidence is mostly student comments.
- Koretsky et al. (2008, 2011). [Virtual CVD laboratory](https://www.researchgate.net/publication/3052903_Enhancement_of_Student_Learning_in_Experimental_Design_Using_a_Virtual_Laboratory). *IEEE Trans. Educ.*; *JEE*. An industrially situated virtual lab; gains in experimental design, shown by self-report.
- Patle, Manca, Nazir and Sharma (2019). [Operator training simulators in VR for process operators: a review](https://link.springer.com/article/10.1007/s10055-018-0354-3). *Virtual Reality* 23.

**Learning mechanisms**
- Crouch, Fagen, Callan and Mazur (2004). [Classroom demonstrations: learning tools or entertainment?](https://mazur.harvard.edu/publications/classroom-demonstrations-learning-tools-or-entertainment) *AJP* 72. Predicting first matters; passive watching doesn't.
- Sinha and Kapur (2021). [When problem solving followed by instruction works](https://journals.sagepub.com/doi/pdf/10.3102/00346543211019105). *RER* 91(5). Productive failure, g = 0.36 overall.
- Schwartz, Chase, Oppezzo and Chin (2011). [Practicing versus inventing with contrasting cases](https://aaalab.stanford.edu/assets/papers/2011/Practicing_versus_inventing.pdf). *J. Educ. Psych.* 103. Invention improves transfer.
- Lazonder and Harmsen (2016). [Meta-analysis of inquiry-based learning: effects of guidance](https://journals.sagepub.com/doi/10.3102/0034654315627366). *RER* 86(3). d = 0.50.
- Bisra et al. (2018). [Inducing self-explanation: a meta-analysis](https://link.springer.com/article/10.1007/s10648-018-9434-x). *Ed. Psych. Rev.* 30. g = 0.55.
- Adesope, Trevisan and Sundararajan (2017). [Rethinking the use of tests](https://www.researchgate.net/publication/315706448_Rethinking_the_Use_of_Tests_A_Meta-Analysis_of_Practice_Testing). *RER* 87. Retrieval practice, g = 0.61.
- Cepeda et al. (2006). [Distributed practice in verbal recall tasks](https://www.evullab.org/pdf/CepedaPashlerVulWixtedRohrer-PB-2006.pdf). *Psych. Bull.* 132. Spacing.
- Brunmair and Richter (2019). [Similarity matters: a meta-analysis of interleaved learning](https://www.psychologie.uni-wuerzburg.de/fileadmin/06020400/2019/Brunmair_Richter_in_press__2019_META-ANALYSIS_OF_INTERLEAVED_LEARNING.pdf). *Psych. Bull.* 145. g = 0.42.
- Tetzlaff et al. (2025). [A cornerstone of adaptivity: a meta-analysis of the expertise reversal effect](https://www.pedocs.de/frontdoor.php?la=en&source_opus=34113). *L&I* 98.
- Ainsworth (2006). [DeFT: learning with multiple representations](https://eric.ed.gov/?id=EJ737858). *L&I* 16.

**Equations and meaning**
- Sherin (2001). [How students understand physics equations](https://eric.ed.gov/?id=EJ641754). *Cognition and Instruction* 19. Symbolic forms.
- Kuo, Hull, Gupta and Elby (2013). [How students blend conceptual and formal mathematical reasoning](https://arxiv.org/pdf/1102.3453). *Sci. Educ.* 97.
- Kuo, Hull, Elby and Gupta (2020). [Assessing mathematical sensemaking through calculation-concept crossover](https://journals.aps.org/prper/abstract/10.1103/PhysRevPhysEducRes.16.020109). *PRPER* 16.

**Misconceptions and concept inventories**
- Miller, Streveler et al. (2006–2011). [TTCI and emergent-process misconceptions](https://www.researchgate.net/publication/345928169_Misconceptions_About_Rate_Processes_Preliminary_Evidence_For_The_Importance_Of_Emergent_Conceptual_Schemas_In_Thermal_And_Transport_Sciences). Rate vs amount; steady state vs equilibrium.
- Prince, Vigeant and Nottis (2016). [Repairing student misconceptions in heat transfer using inquiry-based activities](https://eric.ed.gov/?id=EJ1104568). *CEE* 50(1). Eight ready-made activities.
- [AIChE Concept Warehouse (Koretsky)](https://research.engr.oregonstate.edu/koretsky/sites/research.engr.oregonstate.edu.koretsky/files/koretsky_aiche_webinar_2017.pdf). A ChemE ConcepTest bank.
- Price, Kim, Burkholder, Fritz and Wieman (2021). [Expert problem-solving: 29 decisions](https://pubmed.ncbi.nlm.nih.gov/34388005/). *CBE-LSE* 20.

**AI tutoring**
- Kestin et al. (2025). [AI tutoring outperforms in-class active learning](https://pmc.ncbi.nlm.nih.gov/articles/PMC12179260/). *Sci. Rep.* 15.
- Bastani et al. (2025). [Generative AI without guardrails can harm learning](https://www.pnas.org/doi/10.1073/pnas.2422633122). *PNAS* 122.
- Fan et al. (2025). [Beware of metacognitive laziness](https://www.researchgate.net/publication/386649880_Beware_of_metacognitive_laziness_Effects_of_generative_artificial_intelligence_on_learning_motivation_processes_and_performance). *BJET* 56.
- De Simone et al. (2025). [From chalkboards to chatbots (Nigeria)](https://voxdev.org/topic/education/how-ai-tutors-improved-learning-nigeria). World Bank PRWP 11125.
- Eedi and Google DeepMind (2025). [AI tutoring can safely and effectively support students](https://arxiv.org/pdf/2512.23633). arXiv 2512.23633.
- Oreopoulos and Low (2026). [One click away: AI tutoring with Khanmigo](https://edworkingpapers.com/sites/default/files/ai26-1551.pdf). NBER/EdWorkingPaper.
- Li et al. (2026). [Instructor-designed AI improves learning across 19 universities](https://arxiv.org/abs/2611.19099). arXiv 2611.19099.
