/**
 * P-100 guided labs, their narrated tours and the quiz.
 *
 * Every number a narration speaks is read from the solved pump at that step, so the words always
 * match the gauges. The quiz answers are checked against the solver by
 * `bun scripts/validate-guides.ts`.
 */

import type { DirectorScript } from '@/lib/arena/directorTypes';
import type { LabGuideCatalog } from '@/lib/arena/labGuide';
import { BASELINE_PUMP_INPUT, type PumpInput, type PumpResult } from '@/lib/pump/schema';
import type { PumpWorkbenchTab } from '@/components/pump/PumpWorkbench';

type Script = DirectorScript<PumpInput, PumpResult>;

const B = BASELINE_PUMP_INPUT;
const f1 = (v: number) => v.toFixed(1);
const f0 = (v: number) => v.toFixed(0);

/** Settings the guide and quiz use more than once. */
export const PUMP_GUIDE_SETUPS = {
  throttled: { valveOpeningPct: 30 },
  wideOpen: { valveOpeningPct: 100 },
  deadhead: { valveOpeningPct: 0 },
  vfdSameFlow: { speedRpm: 2190, valveOpeningPct: 100 },
  halfSpeed: { speedRpm: 1475 },
  hotFeed: { liquidTempC: 95 },
  cavitating: { liquidTempC: 80, tankLevelM: -4, valveOpeningPct: 100 },
  cavitatingFixed: { liquidTempC: 80, tankLevelM: 2.5, valveOpeningPct: 100 },
  parallelThrottled: { pumpsRunning: 2 as const },
  parallelOpen: { pumpsRunning: 2 as const, valveOpeningPct: 100 },
  reverse: { reverseRotation: true },
} satisfies Record<string, Partial<PumpInput>>;

const S = PUMP_GUIDE_SETUPS;

const scripts: Script[] = [
  {
    id: 'ch1_anatomy',
    chapterIndex: 0,
    title: 'Inside P-100',
    source: 'guide',
    beats: [
      {
        id: 'beat_01_skid',
        title: 'The feed pump skid',
        targetPartId: 'casing',
        cameraPreset: 'overview',
        viewMode: 'overview',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: true, explode: 0 },
        workbenchTab: 'operate',
        inputPatch: { ...B },
        buildNarration: ({ result }) =>
          `P-100 lifts feed from tank T-100 and pushes it to reactor R-100. Water leaves the tank, passes the strainer and the suction valve, and reaches the pump at ${f1(result.suctionVelocityMs)} metres per second. Right now it delivers ${f1(result.flowM3h)} cubic metres an hour at ${f0(result.headM)} metres of head.`,
      },
      {
        id: 'beat_02_impeller',
        title: 'Eye, vanes and volute',
        targetPartId: 'impeller',
        cameraPreset: 'impeller',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: true, explode: 0 },
        workbenchTab: 'operate',
        buildNarration: ({ result }) =>
          `Liquid enters the eye of the impeller, the vanes fling it outward, and the spiral volute turns that speed into pressure. Suction is ${result.suctionPressureBarG.toFixed(2)} bar gauge; the discharge gauge reads ${result.dischargePressureBarG.toFixed(1)} bar.`,
      },
      {
        id: 'beat_03_rings_seal',
        title: 'Wear rings and the seal',
        targetPartId: 'wear_rings',
        cameraPreset: 'impeller',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: true, explode: 0.35 },
        workbenchTab: 'operate',
        buildNarration: () =>
          'Two tight wear rings stop high-pressure liquid leaking back to the eye. A cartridge mechanical seal keeps it from escaping along the shaft. Both wear, and both are why pumps are built to come apart.',
      },
      {
        id: 'beat_04_pullout',
        title: 'Back pull-out',
        targetPartId: 'bearing_frame',
        cameraPreset: 'drive',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: false, explode: 1 },
        workbenchTab: 'operate',
        buildNarration: () =>
          'Maintenance takes the coupling spacer out and slides the whole rotor back, impeller, seal and bearings together, while the casing stays bolted to its pipes. That is the back pull-out design.',
      },
    ],
  },
  {
    id: 'ch2_curve',
    chapterIndex: 1,
    title: 'Pump curve meets system curve',
    source: 'guide',
    beats: [
      {
        id: 'beat_01_operating_point',
        title: 'Where the two curves cross',
        targetPartId: 'fv100',
        cameraPreset: 'discharge',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'pressure',
        overlays: { flowPath: true, explode: 0 },
        workbenchTab: 'curves',
        inputPatch: { ...B },
        buildNarration: ({ result }) =>
          `A pump does not choose its flow. It runs where its curve crosses the system curve. With FV-100 at ${f0(result.inputs.valveOpeningPct)} percent that is ${f1(result.flowM3h)} cubic metres an hour, ${f0(result.bepRatio * 100)} percent of best efficiency flow.`,
      },
      {
        id: 'beat_02_runout',
        title: 'Valve wide open: runout',
        targetPartId: 'fv100',
        cameraPreset: 'discharge',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'pressure',
        overlays: { flowPath: true, explode: 0 },
        workbenchTab: 'curves',
        inputPatch: { ...B, ...S.wideOpen },
        buildNarration: ({ result }) =>
          `Open the valve fully and the system curve flattens. Flow jumps to ${f1(result.flowM3h)} cubic metres an hour, head falls to ${f0(result.headM)} metres, and the pump runs out to ${f0(result.bepRatio * 100)} percent of its best flow. Watch the water speed up in the line.`,
      },
      {
        id: 'beat_03_throttled',
        title: 'Pinched shut: below minimum flow',
        targetPartId: 'impeller',
        cameraPreset: 'impeller',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: true, explode: 0 },
        workbenchTab: 'curves',
        inputPatch: { ...B, ...S.throttled },
        buildNarration: ({ result }) =>
          `Pinch the valve to 30 percent and flow drops to ${f1(result.flowM3h)} cubic metres an hour, below the ${f1(result.mcsfM3h)} the pump needs to run smoothly. Vibration climbs to ${f1(result.vibrationMmS)} millimetres per second as liquid recirculates in the impeller.`,
      },
      {
        id: 'beat_04_back',
        title: 'Back to the preferred range',
        targetPartId: 'casing',
        cameraPreset: 'overview',
        viewMode: 'overview',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: true, explode: 0 },
        workbenchTab: 'curves',
        inputPatch: { ...B },
        buildNarration: ({ result }) =>
          `Back at the design setting the pump sits in its preferred range at ${f0(result.efficiencyPct)} percent efficiency. Good operation keeps it between about 70 and 120 percent of best efficiency flow.`,
      },
    ],
  },
  {
    id: 'ch3_npsh',
    chapterIndex: 2,
    title: 'NPSH and cavitation',
    source: 'guide',
    beats: [
      {
        id: 'beat_01_margin',
        title: 'The suction margin',
        targetPartId: 'suction_line',
        cameraPreset: 'suction',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'npsh',
        overlays: { flowPath: true, explode: 0 },
        workbenchTab: 'operate',
        inputPatch: { ...B },
        buildNarration: ({ result }) =>
          `NPSH available is how far the pressure at the pump eye sits above the liquid's boiling pressure. The blue column on the suction shows it: ${f1(result.npshaM)} metres, against the ${f1(result.npshrM)} metres this pump needs, the red ring.`,
      },
      {
        id: 'beat_02_hot_low',
        title: 'Hot feed, low tank',
        targetPartId: 'impeller',
        cameraPreset: 'impeller',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'npsh',
        overlays: { flowPath: true, explode: 0 },
        workbenchTab: 'operate',
        inputPatch: { ...B, ...S.cavitating },
        buildNarration: ({ result }) =>
          `Heat the feed to 80 degrees, drop the tank below the pump and open the valve. NPSH available falls to ${f1(result.npshaM)} metres, below the ${f1(result.npshrM)} required. Vapour bubbles form at the eye and collapse on the vanes: that is cavitation, and head drops to ${f0(result.headM)} metres.`,
      },
      {
        id: 'beat_03_fix',
        title: 'Give it suction head',
        targetPartId: 't100',
        cameraPreset: 'suction',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'npsh',
        overlays: { flowPath: true, explode: 0 },
        workbenchTab: 'operate',
        inputPatch: { ...B, ...S.cavitatingFixed },
        buildNarration: ({ result }) =>
          `Raise the tank level back above the pump and the column climbs to ${f1(result.npshaM)} metres. Same hot liquid, same flow, but the margin is ${result.npshMarginRatio.toFixed(1)} times what the pump needs, and the bubbles are gone.`,
      },
    ],
  },
  {
    id: 'ch4_energy',
    chapterIndex: 3,
    title: 'Throttle or slow down',
    source: 'guide',
    beats: [
      {
        id: 'beat_01_valve_loss',
        title: 'Energy burnt in the valve',
        targetPartId: 'fv100',
        cameraPreset: 'discharge',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'pressure',
        overlays: { flowPath: true, explode: 0 },
        workbenchTab: 'energy',
        inputPatch: { ...B },
        buildNarration: ({ result }) =>
          `To hold ${f1(result.flowM3h)} cubic metres an hour, FV-100 throws away ${result.valveDpBar.toFixed(1)} bar. That costs ${result.valveLossKW.toFixed(1)} kilowatts of the ${result.electricalPowerKW.toFixed(1)} the motor draws.`,
      },
      {
        id: 'beat_02_vfd',
        title: 'Same flow on the drive',
        targetPartId: 'vfd',
        cameraPreset: 'drive',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'pressure',
        overlays: { flowPath: true, explode: 0 },
        workbenchTab: 'energy',
        inputPatch: { ...B, ...S.vfdSameFlow },
        buildNarration: ({ result }) =>
          `Open the valve fully and slow the motor to ${f0(result.inputs.speedRpm)} rpm instead. Flow is ${f1(result.flowM3h)} cubic metres an hour and the motor now draws only ${result.electricalPowerKW.toFixed(1)} kilowatts.`,
      },
      {
        id: 'beat_03_affinity',
        title: 'The affinity laws',
        targetPartId: 'motor',
        cameraPreset: 'drive',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: true, explode: 0 },
        workbenchTab: 'curves',
        inputPatch: { ...B, ...S.halfSpeed },
        buildNarration: ({ result }) =>
          `Flow scales with speed, head with speed squared, power with speed cubed. At half speed the pump makes only ${f1(result.shutoffHeadM)} metres at shut-off, less than the static head of the lift and R-100's pressure, so nothing flows. Slow down, but never below the static head.`,
      },
    ],
  },
  {
    id: 'ch5_parallel',
    chapterIndex: 4,
    title: 'Two pumps in parallel',
    source: 'guide',
    beats: [
      {
        id: 'beat_01_both_throttled',
        title: 'Start P-100B, valve unchanged',
        targetPartId: 'p100b',
        cameraPreset: 'overview',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: true, explode: 0 },
        workbenchTab: 'curves',
        inputPatch: { ...B, ...S.parallelThrottled },
        buildNarration: ({ result }) =>
          `Starting the spare with FV-100 still at 63 percent adds almost nothing: ${f1(result.flowM3h)} cubic metres an hour in total. Each pump now runs at ${f0(result.bepRatio * 100)} percent of its best flow, deep in recirculation, and the motors draw ${result.electricalPowerKW.toFixed(1)} kilowatts.`,
      },
      {
        id: 'beat_02_both_open',
        title: 'Open the system up',
        targetPartId: 'fv100',
        cameraPreset: 'discharge',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: true, explode: 0 },
        workbenchTab: 'curves',
        inputPatch: { ...B, ...S.parallelOpen },
        buildNarration: ({ result }) =>
          `Parallel pumps add flow only when the system lets it through. With the valve wide open the pair delivers ${f1(result.flowM3h)} cubic metres an hour, each at ${f0(result.bepRatio * 100)} percent of best flow.`,
      },
    ],
  },
];

export const PUMP_GUIDE: LabGuideCatalog<PumpInput, PumpResult, PumpWorkbenchTab> = {
  tag: 'P-100',
  scripts,
  chapters: [
    {
      id: 'ch1_anatomy',
      number: 1,
      title: 'Inside P-100',
      tagline: 'Eye, vanes, volute, wear rings and the back pull-out teardown.',
      durationHint: '~50 sec · 4 steps',
      narrative:
        'Follow the water from T-100 through the strainer into the impeller eye, out round the volute and up the discharge, then take the pump apart the way maintenance does.',
      targetPartId: 'impeller',
      cameraPreset: 'impeller',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      flowPath: true,
      explode: 0,
      workbenchTab: 'operate',
      suggestedInput: {},
      keyTakeaways: [
        'The impeller adds speed; the volute turns that speed into pressure.',
        'Wear rings limit the leak from discharge back to the eye; as they wear, flow and efficiency fall.',
        'Back pull-out: the rotor comes out without disturbing the casing or its pipes.',
      ],
      provenanceIds: ['iso_2858', 'gulich_pumps'],
    },
    {
      id: 'ch2_curve',
      number: 2,
      title: 'Pump curve meets system curve',
      tagline: 'The operating point, runout and minimum flow.',
      durationHint: '~55 sec · 4 steps',
      narrative:
        'Move FV-100 and watch the operating point slide along the pump curve, from runout with the valve wide open to rough running below minimum flow.',
      targetPartId: 'fv100',
      cameraPreset: 'discharge',
      shellMode: 'cutaway',
      colorMode: 'pressure',
      flowPath: true,
      explode: 0,
      workbenchTab: 'curves',
      suggestedInput: {},
      keyTakeaways: [
        'The pump runs where its H–Q curve crosses the system curve.',
        'Opening the valve flattens the system curve: more flow, less head.',
        'Below minimum continuous stable flow the pump recirculates and vibrates.',
      ],
      provenanceIds: ['hi_9_6_3', 'crane_410'],
    },
    {
      id: 'ch3_npsh',
      number: 3,
      title: 'NPSH and cavitation',
      tagline: 'Why hot liquid and a low tank make a pump boil its own feed.',
      durationHint: '~45 sec · 3 steps',
      narrative:
        'The NPSH view stands a column on the suction line: its water height is the NPSH available, the red ring is what the pump requires. Drop below it and the eye fills with vapour.',
      targetPartId: 'suction_line',
      cameraPreset: 'suction',
      shellMode: 'cutaway',
      colorMode: 'npsh',
      flowPath: true,
      explode: 0,
      workbenchTab: 'operate',
      suggestedInput: {},
      keyTakeaways: [
        'NPSHa = (p_tank − p_vap)/ρg + z_s − h_f: pressure above boiling, in metres of liquid.',
        'Hot liquid raises p_vap; a low tank or a blocked strainer lowers the pressure at the eye.',
        'Keep NPSHa comfortably above NPSHr, typically 1.3 times or more.',
      ],
      provenanceIds: ['hi_9_6_1', 'water_props'],
    },
    {
      id: 'ch4_energy',
      number: 4,
      title: 'Throttle or slow down',
      tagline: 'Valve losses, the VFD and the affinity laws.',
      durationHint: '~40 sec · 3 steps',
      narrative:
        'Hold the same flow two ways, with the control valve or with the drive, and compare what the motor draws.',
      targetPartId: 'vfd',
      cameraPreset: 'drive',
      shellMode: 'cutaway',
      colorMode: 'pressure',
      flowPath: true,
      explode: 0,
      workbenchTab: 'energy',
      suggestedInput: {},
      keyTakeaways: [
        'Q ∝ N, H ∝ N², P ∝ N³ (affinity laws).',
        'A throttled valve turns pump head into heat; slowing the pump avoids making that head at all.',
        'A pump cannot deliver if its shut-off head falls below the static head of the system.',
      ],
      provenanceIds: ['affinity_laws', 'doe_pumping'],
    },
    {
      id: 'ch5_parallel',
      number: 5,
      title: 'Two pumps in parallel',
      tagline: 'When a second pump helps, and when it only adds noise.',
      durationHint: '~30 sec · 2 steps',
      narrative:
        'Start P-100B beside P-100A. Whether the flow rises depends on the system curve, not on the number of pumps.',
      targetPartId: 'p100b',
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      flowPath: true,
      explode: 0,
      workbenchTab: 'curves',
      suggestedInput: { pumpsRunning: 2 },
      keyTakeaways: [
        'Parallel pumps add flow at the same head; the system curve decides how much.',
        'Against a throttled system, two pumps share the same flow and both run far from best efficiency.',
      ],
      provenanceIds: ['hi_9_6_3'],
    },
  ],
  quiz: [
    {
      id: 'pump_q1_throttle',
      topic: 'Minimum flow',
      question: 'FV-100 is pinched to 30 %. What happens to P-100?',
      setupLabel: 'FV-100 at 30 %',
      setupInput: S.throttled,
      options: [
        { id: 'a', label: 'Nothing changes: the pump always makes the same flow' },
        { id: 'b', label: 'Flow falls below the minimum stable flow, so it recirculates, vibrates and wastes power' },
        { id: 'c', label: 'Head falls and the motor overloads' },
        { id: 'd', label: 'It cavitates because the suction pressure drops' },
      ],
      correctOptionId: 'b',
      explanation:
        'Flow drops to about 4 m³/h, a fifth of the best efficiency flow and under the minimum continuous stable flow. Liquid recirculates in the impeller: vibration rises and efficiency collapses. Suction pressure actually rises a little.',
      provenanceIds: ['hi_9_6_3'],
      focusPartId: 'fv100',
    },
    {
      id: 'pump_q2_hot',
      topic: 'NPSH available',
      question: 'The feed is heated from 20 °C to 95 °C. Why does NPSHa fall from about 12 m to about 4 m?',
      setupLabel: 'Feed at 95 °C',
      setupInput: S.hotFeed,
      options: [
        { id: 'a', label: 'Hot water is thicker, so the suction line loses more' },
        { id: 'b', label: 'The pump needs more NPSH when the liquid is hot' },
        { id: 'c', label: 'Vapour pressure rises steeply with temperature, so the liquid is much closer to boiling at the eye' },
        { id: 'd', label: 'The tank level drops as the water expands' },
      ],
      correctOptionId: 'c',
      explanation:
        'NPSHa is the pressure at the eye above vapour pressure. Water at 95 °C has a vapour pressure of about 85 kPa, almost atmospheric, so most of the margin is gone. Hot water is actually thinner, not thicker.',
      provenanceIds: ['hi_9_6_1', 'water_props'],
      focusPartId: 'suction_line',
    },
    {
      id: 'pump_q3_fix_cavitation',
      topic: 'Cavitation',
      question: 'P-100 is cavitating on 80 °C feed with the tank 4 m below it. Which change cures it?',
      setupLabel: '80 °C, tank 4 m below, FV-100 open',
      setupInput: S.cavitating,
      options: [
        { id: 'a', label: 'Open FV-100 further' },
        { id: 'b', label: 'Speed the pump up' },
        { id: 'c', label: 'Close the suction valve HV-101 a little' },
        { id: 'd', label: 'Raise the liquid level in T-100 above the pump' },
      ],
      correctOptionId: 'd',
      explanation:
        'More static head on the suction lifts NPSHa above NPSHr. Opening the valve or speeding up raises the flow and with it NPSHr; throttling the suction only adds loss before the eye.',
      provenanceIds: ['hi_9_6_1'],
      focusPartId: 't100',
    },
    {
      id: 'pump_q4_vfd',
      topic: 'Energy',
      question: 'You need about 14.6 m³/h. Which way of getting it uses the least power?',
      setupLabel: 'Design point, FV-100 at 63 %',
      setupInput: {},
      options: [
        { id: 'a', label: 'Full speed with FV-100 throttled to 63 %' },
        { id: 'b', label: 'Slow the VFD to about 2190 rpm and open FV-100 fully' },
        { id: 'c', label: 'Run both pumps with FV-100 throttled' },
        { id: 'd', label: 'They all draw the same: power depends only on flow' },
      ],
      correctOptionId: 'b',
      explanation:
        'Slowing the pump means it never makes the head the valve would burn off. The motor draws about 2.1 kW instead of 3.9 kW for the same flow, close to half.',
      provenanceIds: ['affinity_laws', 'doe_pumping'],
      focusPartId: 'vfd',
    },
    {
      id: 'pump_q5_half_speed',
      topic: 'Affinity laws',
      question: 'At half speed (1475 rpm) the pump delivers nothing to R-100. Why?',
      setupLabel: 'VFD at 1475 rpm',
      setupInput: S.halfSpeed,
      options: [
        { id: 'a', label: 'Head scales with speed squared: about 14.5 m at shut-off, less than the system’s static head' },
        { id: 'b', label: 'The motor stalls below 50 % speed' },
        { id: 'c', label: 'Flow scales with speed cubed, so it rounds to zero' },
        { id: 'd', label: 'The check valve needs full speed to open' },
      ],
      correctOptionId: 'a',
      explanation:
        'Shut-off head falls from about 58 m to a quarter, about 14.5 m. Before any liquid moves the system needs about 21 m: 8 m of lift plus R-100’s 1.5 bar (15 m), less the 2.5 m of level in T-100. So the check valve stays shut.',
      provenanceIds: ['affinity_laws'],
      focusPartId: 'motor',
    },
    {
      id: 'pump_q6_parallel',
      topic: 'Parallel pumps',
      question: 'P-100B is started with FV-100 left at 63 %. What do you see?',
      setupLabel: 'A and B running, FV-100 at 63 %',
      setupInput: S.parallelThrottled,
      options: [
        { id: 'a', label: 'Flow doubles to about 29 m³/h' },
        { id: 'b', label: 'Flow barely rises, and each pump runs far below its best flow' },
        { id: 'c', label: 'P-100A stops pumping and B takes over' },
        { id: 'd', label: 'Head doubles because the pumps are stacked' },
      ],
      correctOptionId: 'b',
      explanation:
        'The throttled system curve hardly moves, so total flow only goes from 14.6 to about 15.3 m³/h. Split over two pumps that is 40 % of best flow each: recirculation, more vibration and almost 6 kW drawn. Pumps in series add head; in parallel they add flow only if the system lets it pass.',
      provenanceIds: ['hi_9_6_3'],
      focusPartId: 'p100b',
    },
    {
      id: 'pump_q7_reverse',
      topic: 'Commissioning',
      question: 'After a motor rewire P-100 makes about 8 m³/h and 30 m of head. What is the likeliest cause?',
      setupLabel: 'Motor wired backwards',
      setupInput: S.reverse,
      options: [
        { id: 'a', label: 'The strainer is blocked' },
        { id: 'b', label: 'It is running backwards: a centrifugal pump still pumps in reverse, but poorly' },
        { id: 'c', label: 'The impeller has been trimmed' },
        { id: 'd', label: 'The tank is empty' },
      ],
      correctOptionId: 'b',
      explanation:
        'Swapped phases turn the impeller the wrong way. It still throws some liquid outward, so the gauges look alive, but head and flow are roughly halved and vibration rises. Always bump-check rotation before coupling up.',
      provenanceIds: ['gulich_pumps'],
      focusPartId: 'motor',
    },
  ],
};
