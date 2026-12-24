/**
 * The decanter's fault cases. The tank is already in trouble; the student names the culprit among
 * three suspects, then puts it right. Same shape as the other labs' autopsy-cases.json, but written in
 * code so that every number is the solver's own. Each suspect and clue carries the test that proves
 * or clears it (scripts/validate-decanter.ts).
 */
import type { DecanterInput, DecanterResult, DecanterWarning } from '@/lib/decanter/schema';
import { D101, DECANTER_SPEC } from '@/lib/decanter/solver';
import { SAY, decanterAt } from './say';

type Proof = (c: { now: DecanterResult; base: DecanterResult }) => boolean;

export interface DecanterClue {
  id: string;
  title: string;
  detail: string;
  targetPartId: string;
  holds: Proof;
}

export interface DecanterSuspect {
  id: string;
  label: string;
  correct: boolean;
  /** What clears this suspect, or gives it away. Shown once the student has picked it. */
  why: string;
  proof: Proof;
}

export interface DecanterFaultCase {
  id: string;
  caseNumber: string;
  title: string;
  symptomHeadline: string;
  symptomSummary: string;
  focusPartId: string;
  /** The culprit's label. */
  faultLabel: string;
  faultDiagnosis: string;
  recommendedFix: string;
  provenanceIds: string[];
  faultyInput: Partial<DecanterInput>;
  fixInput: Partial<DecanterInput>;
  clues: DecanterClue[];
  suspects: DecanterSuspect[];
  /** The culprit itself must be put right, not only covered up by another control. */
  recovery: { label: string; value: (r: DecanterResult) => string; ok: (r: DecanterResult) => boolean };
  /** Other states the texts quote, for the number check. */
  alsoSolved?: Array<Partial<DecanterInput>>;
}

const LIMIT = DECANTER_SPEC.maxGlycerolInBiodieselPct;
const LOSS_LIMIT = DECANTER_SPEC.maxBiodieselInGlycerolPct;
const passes = (r: DecanterResult) => r.glycerolInBiodieselPct <= LIMIT;
const good = decanterAt();

const SOAP = { soapPpm: 5000 } satisfies Partial<DecanterInput>;
const PLATES = { plateFoulingPct: 70 } satisfies Partial<DecanterInput>;
const DROPS = { dropletMicron: 80 } satisfies Partial<DecanterInput>;
const COLD = { tempC: 22, feedFlowM3h: 6 } satisfies Partial<DecanterInput>;
const FLOOD = { feedFlowM3h: 8.4, glycerolVolPct: 25 } satisfies Partial<DecanterInput>;
const LOW = { soapPpm: 5000, interfaceSetPct: 10 } satisfies Partial<DecanterInput>;
const LOW_FIX = { interfaceSetPct: 22 } satisfies Partial<DecanterInput>;
const FLOOD_FIX = { feedFlowM3h: 5 } satisfies Partial<DecanterInput>;

const soap = decanterAt(SOAP);
const plates = decanterAt(PLATES);
const drops = decanterAt(DROPS);
const cold = decanterAt(COLD);
const warmAtSix = decanterAt({ feedFlowM3h: 6 });
const coldAtFour = decanterAt({ tempC: 22 });
const flood = decanterAt(FLOOD);
const low = decanterAt(LOW);
const lowFixed = decanterAt({ ...LOW, ...LOW_FIX });

export const DECANTER_CASES: DecanterFaultCase[] = [
  {
    id: 'd101-soap',
    caseNumber: 'CASE 01',
    title: 'Who stole the time?',
    symptomHeadline: 'The liquid seems to be rushing through, and the fuel is failing.',
    symptomSummary: `A load of used cooking oil went into the reactor yesterday. This morning the fuel carries ${SAY.fuel(soap)} glycerol, over the ${SAY.limit()} limit. It should get ${SAY.time(good)} to settle. It is getting ${SAY.time(soap)}. Nothing has tripped.`,
    focusPartId: 'biodiesel_outlet',
    faultLabel: 'Soap is stopping the drops from merging',
    faultDiagnosis: `The used oil was wet, and wet oil makes soap. Soap wraps each drop, so drops land but will not merge. They pile up, and the pile takes the room the fuel needs: ${SAY.room(soap)} left out of ${SAY.room(good)}. Less room is less time, and the fine drops ride out with the fuel.`,
    recommendedFix: `Dry the oil before it reaches the reactor. Here, bring Soap back to ${SAY.soap(good)}. Lowering the line would buy you time, but the soap would still be in there.`,
    provenanceIds: ['soap', 'dispersion_band'],
    faultyInput: SOAP,
    fixInput: { soapPpm: good.inputs.soapPpm },
    clues: [
      {
        id: 'c1',
        title: 'The feed has not moved',
        detail: `The tank still takes ${SAY.feed(soap)}. So nobody is hurrying it. Something else is eating the time.`,
        targetPartId: 'inlet_diverter',
        holds: ({ now, base }) => now.inputs.feedFlowM3h === base.inputs.feedFlowM3h && now.residenceLightMin < base.residenceLightMin / 2,
      },
      {
        id: 'c2',
        title: 'The gauge is calm',
        detail: `It reads ${SAY.line(soap)}, the same as every day. It shows where the liquids meet. It does not show what is lying on top.`,
        targetPartId: 'lt101',
        holds: ({ now, base }) => now.interfacePct === base.interfacePct,
      },
      {
        id: 'c3',
        title: 'Look at the cloudy band',
        detail: `It is ${SAY.cloud(soap)} thick. On a good day it is ${SAY.cloud(good)}.`,
        targetPartId: 'emulsion_band',
        holds: ({ now, base }) => now.bandM > 10 * base.bandM,
      },
    ],
    suspects: [
      {
        id: 's1',
        label: 'Too much feed for the tank',
        correct: false,
        why: `The feed is still ${SAY.feed(soap)}, the same as on a good day.`,
        proof: ({ now, base }) => now.inputs.feedFlowM3h === base.inputs.feedFlowM3h && passes(base),
      },
      {
        id: 's2',
        label: 'Soap is stopping the drops from merging',
        correct: true,
        why: `A cloudy band ${SAY.cloud(soap)} thick means drops are landing and not merging.`,
        // Also proves the advice: a lower line gives the fuel more time, with the soap still there.
        proof: ({ now, base }) => now.inputs.soapPpm > 5 * base.inputs.soapPpm && decanterAt({ ...SOAP, ...LOW_FIX }).residenceLightMin > now.residenceLightMin,
      },
      {
        id: 's3',
        label: 'The line is set too high',
        correct: false,
        why: `The line is at ${SAY.lineSet(soap)}, where it always is, and there it normally passes.`,
        proof: ({ now, base }) => now.inputs.interfaceSetPct === base.inputs.interfaceSetPct && passes(base),
      },
    ],
    recovery: { label: 'Soap back to normal', value: SAY.soap, ok: (r) => r.inputs.soapPpm <= 1000 },
  },
  {
    id: 'd101-plates',
    caseNumber: 'CASE 02',
    title: 'Worse every month',
    symptomHeadline: 'No alarm and no sudden change. Just a little more glycerol each month.',
    symptomSummary: `Nobody can name the day it started. In spring the fuel carried ${SAY.fuel(good)} glycerol. Now it carries ${SAY.fuel(plates)}, and the limit is ${SAY.limit()}. The log book shows the same feed and the same gauge reading all year.`,
    focusPartId: 'biodiesel_outlet',
    faultLabel: 'The plate pack is blocking up',
    faultDiagnosis: `Dirt and old soap have closed ${SAY.blocked(plates)} of the channels. The same liquid now squeezes through the few that are left, and it goes through them faster. The finest drops are swept out before they touch a plate.`,
    recommendedFix: `Take the tank out of service and wash the plates. Here, bring Plate Channels Blocked down to ${SAY.blocked(good)}.`,
    provenanceIds: ['plates', 'drop_sizes'],
    faultyInput: PLATES,
    fixInput: { plateFoulingPct: 0 },
    clues: [
      {
        id: 'c1',
        title: 'The drops fall as fast as ever',
        detail: `A typical drop still sinks at ${SAY.fall(plates)}. So the liquid is not colder, and the drops are not finer.`,
        targetPartId: 'inlet_diverter',
        holds: ({ now, base }) => now.medianSettleMmS === base.medianSettleMmS,
      },
      {
        id: 'c2',
        title: 'They still get their time',
        detail: `The fuel spends ${SAY.time(plates)} in here, and the cloudy band is ${SAY.cloud(plates)}. Both are normal.`,
        targetPartId: 'emulsion_band',
        holds: ({ now, base }) => Math.abs(now.residenceLightMin - base.residenceLightMin) < 0.5 && now.bandM === base.bandM,
      },
      {
        id: 'c3',
        title: 'Yet more of them get away',
        detail: `The tank used to catch drops down to ${SAY.caught(good)}. Now it misses everything under ${SAY.caught(plates)}. Same drops, same time. So how far does each one have to fall?`,
        targetPartId: 'plate_pack',
        holds: ({ now, base }) => now.cutMicron > 1.5 * base.cutMicron,
      },
    ],
    suspects: [
      {
        id: 's1',
        label: 'The plate pack is blocking up',
        correct: true,
        why: `${SAY.blocked(plates)} of the channels are closed.`,
        proof: ({ now }) => now.inputs.plateFoulingPct > 50,
      },
      {
        id: 's2',
        label: 'The glycerol arrives in finer drops',
        correct: false,
        why: `The drops are still ${SAY.dropWidth(plates)} wide.`,
        proof: ({ now, base }) => now.inputs.dropletMicron === base.inputs.dropletMicron,
      },
      {
        id: 's3',
        label: 'The feed is running colder',
        correct: false,
        why: `It still arrives at ${SAY.temp(plates)}.`,
        proof: ({ now, base }) => now.inputs.tempC === base.inputs.tempC,
      },
    ],
    recovery: { label: 'Plate channels open again', value: (r) => `${SAY.blocked(r)} blocked`, ok: (r) => r.inputs.plateFoulingPct <= 20 },
  },
  {
    id: 'd101-drops',
    caseNumber: 'CASE 03',
    title: 'Three jobs, one culprit',
    symptomHeadline: 'Perfect on Friday. Failing on Monday.',
    symptomSummary: `Over the weekend the crew did three jobs. They washed the plates. They reset the level gauge. They fitted a faster feed pump. Now the fuel carries ${SAY.fuel(drops)} glycerol against a limit of ${SAY.limit()}, and each of them blames the other two.`,
    focusPartId: 'biodiesel_outlet',
    faultLabel: 'The new pump chops the glycerol too fine',
    faultDiagnosis: `The fast pump beats the glycerol into drops ${SAY.dropWidth(drops)} wide instead of ${SAY.dropWidth(good)}. Under half the width means only a fifth of the speed. The plates are clean and the line is right, but the drops cannot land in time.`,
    recommendedFix: `Slow the pump down, or fit a gentler one. Here, bring Median Drop Size back to ${SAY.dropWidth(good)}.`,
    provenanceIds: ['stokes', 'drop_sizes'],
    faultyInput: DROPS,
    fixInput: { dropletMicron: 180 },
    clues: [
      {
        id: 'c1',
        title: 'The layers look right',
        detail: `There is ${SAY.room(drops)} of clear fuel above a cloudy band ${SAY.cloud(drops)} thick. That is a normal day.`,
        targetPartId: 'emulsion_band',
        holds: ({ now, base }) => now.clearLightM === base.clearLightM && now.bandM === base.bandM,
      },
      {
        id: 'c2',
        title: 'The plates still do their job',
        detail: `They catch every drop wider than ${SAY.caught(drops)}, exactly as they did on Friday.`,
        targetPartId: 'plate_pack',
        holds: ({ now, base }) => now.cutMicron === base.cutMicron,
      },
      {
        id: 'c3',
        title: 'Watch one drop',
        detail: `A typical drop sinks at ${SAY.fall(drops)}. On Friday it was ${SAY.fall(good)}.`,
        targetPartId: 'inlet_diverter',
        holds: ({ now, base }) => now.medianSettleMmS < base.medianSettleMmS / 4,
      },
    ],
    suspects: [
      {
        id: 's1',
        label: 'The plates went back in blocked',
        correct: false,
        why: 'Not one channel is blocked. The washing went well.',
        proof: ({ now }) => now.inputs.plateFoulingPct === 0,
      },
      {
        id: 's2',
        label: 'The gauge was reset wrong, so the line sits too high',
        correct: false,
        why: `A high line would squeeze the fuel. It still has its full ${SAY.room(drops)} of room.`,
        proof: ({ now, base }) => now.clearLightM === base.clearLightM && decanterAt({ interfaceSetPct: 60 }).clearLightM < base.clearLightM,
      },
      {
        id: 's3',
        label: 'The new pump chops the glycerol too fine',
        correct: true,
        why: `The drops are ${SAY.dropWidth(drops)} wide. They used to be ${SAY.dropWidth(good)}.`,
        proof: ({ now, base }) => {
          const width = now.inputs.dropletMicron / base.inputs.dropletMicron;
          const speed = now.medianSettleMmS / base.medianSettleMmS;
          return width < 0.5 && speed > 0.18 && speed < 0.22;
        },
      },
    ],
    recovery: { label: 'Drops wide again', value: SAY.dropWidth, ok: (r) => r.inputs.dropletMicron >= 140 },
  },
  {
    id: 'd101-cold',
    caseNumber: 'CASE 04',
    title: 'Bad every Monday',
    symptomHeadline: 'The first fuel of the week always fails. By afternoon it is fine.',
    symptomSummary: `The plant rests at the weekend and starts again at dawn on Monday, at ${SAY.feed(cold)}. Every time, the first hours fail: ${SAY.fuel(cold)} glycerol, against a limit of ${SAY.limit()}. By afternoon it passes, and nobody has touched a thing.`,
    focusPartId: 'biodiesel_outlet',
    faultLabel: 'The feed arrives cold',
    faultDiagnosis: `The feed sat in its tank all weekend and cooled to ${SAY.temp(cold)}. Cold fuel is thick, about twice as thick as usual, so every drop falls at half its speed. By afternoon warm liquid has pushed the cold out, and the fault is gone before anyone finds it.`,
    recommendedFix: `Start the feed heater before the pump. Here, bring Feed Temperature back to ${SAY.temp(good)}.`,
    provenanceIds: ['properties', 'stokes'],
    faultyInput: COLD,
    fixInput: { tempC: 55 },
    alsoSolved: [{ feedFlowM3h: 6 }, { tempC: 22 }],
    clues: [
      {
        id: 'c1',
        title: 'The drops are their usual size',
        detail: `They are ${SAY.dropWidth(cold)} wide, as always. The pump is not to blame.`,
        targetPartId: 'inlet_diverter',
        holds: ({ now, base }) => now.inputs.dropletMicron === base.inputs.dropletMicron,
      },
      {
        id: 'c2',
        title: 'But they fall slowly',
        detail: `A typical drop sinks at ${SAY.fall(cold)}. By afternoon it sinks at ${SAY.fall(warmAtSix)}.`,
        targetPartId: 'plate_pack',
        holds: ({ now }) => now.medianSettleMmS < 0.55 * warmAtSix.medianSettleMmS,
      },
      {
        id: 'c3',
        title: 'The fuel is thick',
        detail: `It measures ${SAY.thickness(cold)}. On a good day it is ${SAY.thickness(good)}. What makes a liquid thick on Monday and thin by lunch?`,
        targetPartId: 'ti101',
        holds: ({ now, base }) => now.props.muLightPaS > 1.8 * base.props.muLightPaS && now.props.muLightPaS < 2.3 * base.props.muLightPaS,
      },
    ],
    suspects: [
      {
        id: 's1',
        label: `The tank cannot handle ${SAY.feed(cold)}`,
        correct: false,
        why: `By afternoon it passes at this same flow, with ${SAY.fuel(warmAtSix)}. And slowing to ${SAY.feed(coldAtFour)} at dawn would still fail, at ${SAY.fuel(coldAtFour)}.`,
        proof: () => passes(warmAtSix) && !passes(coldAtFour),
      },
      {
        id: 's2',
        label: 'The feed arrives cold',
        correct: true,
        why: `It comes in at ${SAY.temp(cold)}. It should be ${SAY.temp(good)}.`,
        proof: ({ now, base }) => now.inputs.tempC < base.inputs.tempC - 20,
      },
      {
        id: 's3',
        label: 'The plates block up over the weekend',
        correct: false,
        why: 'Not one channel is blocked. And dirt does not wash itself off by lunch.',
        proof: ({ now }) => now.inputs.plateFoulingPct === 0,
      },
    ],
    recovery: { label: 'Feed warm again', value: SAY.temp, ok: (r) => r.inputs.tempC >= 50 },
  },
  {
    id: 'd101-flood',
    caseNumber: 'CASE 05',
    title: 'Wide open and losing',
    symptomHeadline: 'The glycerol valve is fully open, and the glycerol keeps climbing.',
    symptomSummary: `The night shift emptied the reactor in a hurry. Now the level gauge reads ${SAY.line(flood)} and glycerol is pouring over the weir with the fuel. The valve should drain it. Someone has already hit it with a spanner.`,
    focusPartId: 'lt101',
    faultLabel: 'More glycerol comes in than the valve can let out',
    faultDiagnosis: `${SAY.glycerolIn(flood)} of glycerol comes in. Fully open, the valve lets out ${SAY.glycerolOut(flood)}. The difference is small, but it never stops, so the glycerol piles up until it finds the weir. Moving the line cannot help. Only less glycerol can.`,
    recommendedFix: `Cut Feed Flow to ${SAY.feed(decanterAt({ ...FLOOD, ...FLOOD_FIX }))} until the reactor is back to normal. The valve can keep up, and the fine drops get their time back.`,
    provenanceIds: ['interface_control', 'residence'],
    faultyInput: FLOOD,
    fixInput: FLOOD_FIX,
    clues: [
      {
        id: 'c1',
        title: 'The line is at the weir',
        detail: `The gauge reads ${SAY.line(flood)}. That is the height of the weir. It is set to hold ${SAY.lineSet(flood)}.`,
        targetPartId: 'lt101',
        holds: ({ now }) => now.interfaceM === D101.weirM && now.interfacePct > now.inputs.interfaceSetPct,
      },
      {
        id: 'c2',
        title: 'What goes out',
        detail: `The valve is ${SAY.valve(flood)} open, and ${SAY.glycerolOut(flood)} is running through it. It has nothing more to give.`,
        targetPartId: 'glycerol_outlet',
        holds: ({ now }) => now.valveOpeningPct === 100 && Math.abs(now.streams.heavy.volM3h - D101.valveMaxM3h) < 1e-9,
      },
      {
        id: 'c3',
        title: 'What comes in',
        detail: `The feed is ${SAY.feed(flood)}, and ${SAY.glycerolInFeed(flood)} of it is glycerol. A normal day is ${SAY.feed(good)} with ${SAY.glycerolInFeed(good)}.`,
        targetPartId: 'inlet_diverter',
        holds: ({ now }) => now.heavyFeedM3h > D101.valveMaxM3h,
      },
    ],
    suspects: [
      {
        id: 's1',
        label: 'The glycerol valve is stuck shut',
        correct: false,
        why: `It is ${SAY.valve(flood)} open, with ${SAY.glycerolOut(flood)} going through it. Put the spanner down.`,
        proof: ({ now }) => now.inputs.levelValve === 'auto' && now.valveOpeningPct === 100 && now.streams.heavy.volM3h > 0,
      },
      {
        id: 's2',
        label: 'The line was set too high',
        correct: false,
        why: `It is set at ${SAY.lineSet(flood)}, same as always. The glycerol is at the weir because nothing can hold it down.`,
        proof: ({ now, base }) => now.inputs.interfaceSetPct === base.inputs.interfaceSetPct && [10, 20, 50].every((pct) => decanterAt({ ...FLOOD, interfaceSetPct: pct }).interfaceM === D101.weirM),
      },
      {
        id: 's3',
        label: 'More glycerol comes in than the valve can let out',
        correct: true,
        why: `${SAY.glycerolIn(flood)} in, ${SAY.glycerolOut(flood)} out.`,
        proof: ({ now }) => now.heavyFeedM3h > now.streams.heavy.volM3h,
      },
    ],
    recovery: { label: 'Glycerol in is less than the valve can pass', value: SAY.glycerolIn, ok: (r) => r.heavyFeedM3h < D101.valveMaxM3h },
  },
  {
    id: 'd101-overcorrected',
    caseNumber: 'CASE 06',
    title: 'They went home proud',
    symptomHeadline: 'The fuel passes again. So why is the glycerol tank filling so fast?',
    symptomSummary: `Soap got in last night and the fuel began to fail. The night shift did something, and by dawn the fuel passed at ${SAY.fuel(low)}. They went home proud. But ${SAY.fuelInGlycerol(low)} of what runs into the glycerol tank is good fuel. That is ${SAY.fuelLost(low)}, gone.`,
    focusPartId: 'glycerol_outlet',
    faultLabel: 'The line was set too low',
    faultDiagnosis: `They lowered the line to give the fuel more room above the cloud. A good idea. But a cloud this thick also hangs below the line, and at ${SAY.lineSet(low)} it reaches the outlet in the floor. The outlet drinks cloud, and cloud is part fuel. At ${SAY.lineSet(lowFixed)} both products pass, soap and all.`,
    recommendedFix: `Raise Interface Set Point to ${SAY.lineSet(lowFixed)}. Then go and find where the soap comes from.`,
    provenanceIds: ['interface_control', 'dispersion_band'],
    faultyInput: LOW,
    fixInput: LOW_FIX,
    clues: [
      {
        id: 'c1',
        title: 'The valve is still in control',
        detail: `It is ${SAY.valve(low)} open. It is working harder than usual, but it has room to spare.`,
        targetPartId: 'lv101',
        holds: ({ now, base }) => now.valveOpeningPct < 90 && now.valveOpeningPct > base.valveOpeningPct + 5,
      },
      {
        id: 'c2',
        title: 'How thick is the cloud?',
        detail: `${SAY.cloud(low)}. It lies on the line, and part of it hangs below.`,
        targetPartId: 'emulsion_band',
        holds: ({ now }) => now.bandM > 0.5 && now.bandBottomM < now.interfaceM,
      },
      {
        id: 'c3',
        title: 'Now read the gauge',
        detail: `It says ${SAY.line(low)}. Yesterday it said ${SAY.line(good)}. There is hardly any clear glycerol left over the outlet.`,
        targetPartId: 'lt101',
        holds: ({ now, base }) => now.interfacePct < base.interfacePct / 2 && now.clearHeavyM < 0.05 && now.emulsionToHeavy > 0.5,
      },
    ],
    suspects: [
      {
        id: 's1',
        label: 'The glycerol valve is stuck open',
        correct: false,
        why: `It is ${SAY.valve(low)} open and holding the line steady. Stuck open, it could not hold anything.`,
        proof: ({ now }) => now.inputs.levelValve === 'auto' && now.valveOpeningPct < 100 && now.interfacePct === now.inputs.interfaceSetPct,
      },
      {
        id: 's2',
        label: 'The line was set too low',
        correct: true,
        why: `It is at ${SAY.lineSet(low)}, and the cloud has reached the outlet.`,
        proof: ({ now }) => now.emulsionToHeavy > 0.5 && now.biodieselInGlycerolPct > LOSS_LIMIT,
      },
      {
        id: 's3',
        label: 'The plate pack is blocked',
        correct: false,
        why: 'Not one channel is blocked. And blocked plates would spoil the fuel, not the glycerol.',
        proof: ({ now }) => now.inputs.plateFoulingPct === 0 && !passes(plates) && plates.biodieselInGlycerolPct < LOSS_LIMIT,
      },
    ],
    recovery: { label: 'Line clear of the outlet', value: SAY.lineSet, ok: (r) => r.inputs.interfaceSetPct >= 18 },
  },
];

/** Both products must pass, and the culprit itself must be put right. */
export function checkDecanterRecovery(c: DecanterFaultCase, r: DecanterResult): { checks: Array<{ label: string; value: string; ok: boolean }>; recovered: boolean } {
  const checks = [
    { label: `Glycerol in the fuel, ${LIMIT} % at most`, value: SAY.fuel(r), ok: passes(r) },
    { label: `Fuel in the glycerol, ${LOSS_LIMIT} % at most`, value: SAY.fuelInGlycerol(r), ok: r.biodieselInGlycerolPct <= LOSS_LIMIT },
    { label: c.recovery.label, value: c.recovery.value(r), ok: c.recovery.ok(r) },
  ];
  return { checks, recovered: checks.every((x) => x.ok) };
}

/** Until the student has named the culprit, the panel shows which product fails and never why. */
export function panelAlerts(r: DecanterResult, hideCause: boolean): DecanterWarning[] {
  return hideCause ? r.warnings.filter((w) => w.code === 'GLYCEROL_CARRYOVER' || w.code === 'OIL_LOSS') : r.warnings;
}
