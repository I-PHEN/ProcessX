/**
 * Missions per lab. Every prediction's correct answer was checked against the solver from the
 * design point (scripts/validate-missions.ts re-checks them).
 */
import type { CstrInput, CstrResult } from '@/lib/cstr/schema';
import type { DistillationInput, DistillationResult } from '@/lib/distillation/schema';
import type { HeatExchangerInput, HeatExchangerResult } from '@/lib/heatExchanger/schema';
import type { PumpInput, PumpResult } from '@/lib/pump/schema';
import type { MissionDef } from './types';

export const DISTILLATION_MISSIONS: Array<MissionDef<DistillationInput, DistillationResult>> = [
  {
    id: 't101-trays',
    title: 'Add trays',
    goal: 'See what extra stages buy you.',
    predict: {
      question: 'You add six trays (14 to 20 stages) and keep the same reflux. What happens to distillate purity?',
      options: [
        { id: 'a', label: 'It rises, for about the same steam' },
        { id: 'b', label: 'It rises, but the reboiler needs much more steam' },
        { id: 'c', label: 'Nothing: only reflux sets purity' },
      ],
      correct: 'a',
    },
    run: {
      instruction: 'Move Stages to 20.',
      target: { stages: 20 },
      isDone: (i) => i.stages >= 20,
    },
    metrics: [
      { key: 'xD', label: 'Distillate purity', unit: '%', digits: 1, read: (r) => r.xD * 100 },
      { key: 'xB', label: 'Benzene left in bottoms', unit: '%', digits: 2, read: (r) => r.xB * 100 },
      { key: 'Qr', label: 'Reboiler duty', unit: 'MW', digits: 2, read: (r) => r.QrMW },
    ],
    probeHint: 'Drop a pin on the top tray and one on the bottom tray to see the spread widen.',
    explain:
      'Each tray is one more equilibrium step, so the same liquid and vapour traffic does more separating. The reboiler duty barely moves because the reflux, and with it the vapour rate, is unchanged.',
    takeaway: 'More trays buy purity with steel instead of steam.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ stages: 20 });
      return b.xD > a.xD && Math.abs(b.QrMW - a.QrMW) / a.QrMW < 0.05;
    },
  },
  {
    id: 't101-reflux',
    title: 'Push the reflux',
    goal: 'Find where more reflux stops helping.',
    predict: {
      question: 'You double the reflux ratio from 2.5 to 5. What happens to distillate purity?',
      options: [
        { id: 'a', label: 'It keeps rising' },
        { id: 'b', label: 'It rises, then falls as the trays flood' },
        { id: 'c', label: 'It falls straight away' },
      ],
      correct: 'b',
    },
    run: {
      instruction: 'Raise Reflux ratio to 5 and watch purity and flooding as you drag.',
      target: { refluxRatio: 5 },
      isDone: (i) => i.refluxRatio >= 4.9,
    },
    metrics: [
      { key: 'xD', label: 'Distillate purity', unit: '%', digits: 1, read: (r) => r.xD * 100 },
      { key: 'flood', label: 'Flooding', unit: '%', digits: 0, read: (r) => r.hydraulics.maxJetFloodFrac * 100 },
      { key: 'Qr', label: 'Reboiler duty', unit: 'MW', digits: 2, read: (r) => r.QrMW },
    ],
    explain:
      'More reflux puts more liquid and vapour on every tray. At first that sharpens the split, but the vapour rate keeps climbing until the trays approach flooding: liquid is carried up with the vapour, tray efficiency collapses, and purity falls even though you are paying for far more steam.',
    takeaway: 'Reflux buys purity only until the column runs out of hydraulic room.',
    verify: (solve) => {
      const a = solve({});
      const mid = solve({ refluxRatio: 3.5 });
      const b = solve({ refluxRatio: 5 });
      return mid.xD > a.xD && b.xD < mid.xD && b.hydraulics.maxJetFloodFrac > 0.85;
    },
  },
  {
    id: 't101-split',
    title: 'Take too much product',
    goal: 'See the mass balance limit.',
    predict: {
      question: 'The feed is 45% benzene. You raise the distillate split D/F from 0.455 to 0.60. What happens at the top?',
      options: [
        { id: 'a', label: 'Purer distillate, since more leaves the top' },
        { id: 'b', label: 'Purity drops: there is not enough benzene to fill it' },
        { id: 'c', label: 'Nothing at the top; only the bottoms change' },
      ],
      correct: 'b',
    },
    run: {
      instruction: 'Raise Distillate split to 0.60.',
      target: { distillateFrac: 0.6 },
      isDone: (i) => i.distillateFrac >= 0.59,
    },
    metrics: [
      { key: 'xD', label: 'Distillate purity', unit: '%', digits: 1, read: (r) => r.xD * 100 },
      { key: 'xB', label: 'Benzene left in bottoms', unit: '%', digits: 2, read: (r) => r.xB * 100 },
      { key: 'D', label: 'Distillate flow', unit: 'kmol/h', digits: 0, read: (r) => r.D },
    ],
    explain:
      'With 45% benzene in the feed, taking 60% of the feed overhead means at least a quarter of the distillate must be toluene, whatever the trays do. The bottoms get very clean because nearly all the benzene now leaves overhead.',
    takeaway: 'The mass balance sets the split first; trays and reflux cannot beat it.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ distillateFrac: 0.6 });
      return b.xD < a.xD && b.xD <= 0.45 / 0.6 + 1e-6 && b.xB < a.xB;
    },
  },
];

export const HX_MISSIONS: Array<MissionDef<HeatExchangerInput, HeatExchangerResult>> = [
  {
    id: 'e100-fouling',
    title: 'Let it foul',
    goal: 'See what scale on the tubes costs you.',
    predict: {
      question: 'Scale builds up and the fouling factor rises from 1.5 to 8 (×10⁻⁴ m²·K/W). What happens to the hot toluene outlet?',
      options: [
        { id: 'a', label: 'It leaves hotter: less heat is removed' },
        { id: 'b', label: 'It leaves cooler: scale insulates the shell' },
        { id: 'c', label: 'No change: the flows are the same' },
      ],
      correct: 'a',
    },
    run: {
      instruction: 'Raise Fouling factor to 8.',
      target: { foulingFactor: 0.0008 },
      isDone: (i) => i.foulingFactor >= 0.00078,
    },
    metrics: [
      { key: 'Tho', label: 'Hot outlet', unit: '°C', digits: 1, read: (r) => r.tHotOutC },
      { key: 'U', label: 'Overall U', unit: 'W/m²·K', digits: 0, read: (r) => r.uOverallWm2K },
      { key: 'Q', label: 'Heat removed', unit: 'MW', digits: 2, read: (r) => r.dutyMW },
    ],
    explain:
      'Fouling adds a thermal resistance in series with the two films and the tube wall, so the overall U drops. Same area and similar driving force with a lower U means less heat removed, and the toluene leaves hotter.',
    takeaway: 'Fouling quietly eats U; plants clean exchangers to win the duty back.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ foulingFactor: 0.0008 });
      return b.tHotOutC > a.tHotOutC && b.uOverallWm2K < a.uOverallWm2K;
    },
  },
  {
    id: 'e100-cocurrent',
    title: 'Flip to co-current',
    goal: 'Compare the two flow arrangements.',
    predict: {
      question: 'You send the water the same way as the toluene (co-current). The hot outlet…',
      options: [
        { id: 'a', label: 'Gets cooler' },
        { id: 'b', label: 'Gets hotter' },
        { id: 'c', label: 'Stays the same' },
      ],
      correct: 'b',
    },
    run: {
      instruction: 'Switch Flow arrangement to Co-current.',
      target: { flowArrangement: 'co-current' },
      isDone: (i) => i.flowArrangement === 'co-current',
    },
    metrics: [
      { key: 'Tho', label: 'Hot outlet', unit: '°C', digits: 1, read: (r) => r.tHotOutC },
      { key: 'Tco', label: 'Water outlet', unit: '°C', digits: 1, read: (r) => r.tColdOutC },
      { key: 'Q', label: 'Heat removed', unit: 'MW', digits: 2, read: (r) => r.dutyMW },
    ],
    probeHint: 'Drop a pin near each end of the shell to see the driving ΔT collapse at the far end.',
    explain:
      'In co-current flow the hottest toluene meets the coldest water, so the temperature difference is large at the inlet and shrinks along the shell; the toluene can never leave colder than the water does. Counter-current keeps a useful difference all the way along.',
    takeaway: 'Counter-current gets more heat out of the same area.',
    verify: (solve) => solve({ flowArrangement: 'co-current' }).tHotOutC > solve({}).tHotOutC,
  },
  {
    id: 'e100-baffles',
    title: 'Pull out baffles',
    goal: 'See the heat transfer and pressure drop trade-off.',
    predict: {
      question: 'You cut the baffles from 10 to 4. What happens?',
      options: [
        { id: 'a', label: 'Less heat removed, lower pressure drop' },
        { id: 'b', label: 'More heat removed, lower pressure drop' },
        { id: 'c', label: 'Less heat removed, higher pressure drop' },
      ],
      correct: 'a',
    },
    run: {
      instruction: 'Lower Segmental baffles to 4.',
      target: { baffleCount: 4 },
      isDone: (i) => i.baffleCount <= 4,
    },
    metrics: [
      { key: 'U', label: 'Overall U', unit: 'W/m²·K', digits: 0, read: (r) => r.uOverallWm2K },
      { key: 'Tho', label: 'Hot outlet', unit: '°C', digits: 1, read: (r) => r.tHotOutC },
      { key: 'dP', label: 'Shell pressure drop', unit: 'kPa', digits: 1, read: (r) => r.bellDelaware.deltaPShellKPa },
    ],
    explain:
      'Baffles force the shell-side fluid back and forth across the tubes at higher velocity. With fewer baffles the flow is slower and more parallel to the tubes, so the shell-side film coefficient and U fall, and so does the pressure drop the pump must supply.',
    takeaway: 'Baffles trade pumping power for heat transfer.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ baffleCount: 4 });
      return b.dutyMW < a.dutyMW && b.bellDelaware.deltaPShellKPa < a.bellDelaware.deltaPShellKPa;
    },
  },
];

export const CSTR_MISSIONS: Array<MissionDef<CstrInput, CstrResult>> = [
  {
    id: 'r100-coolant',
    title: 'Turn down the cooling',
    goal: 'See how an exothermic reactor answers.',
    predict: {
      question: 'You cut the coolant from 7 to 2 kg/s. What happens?',
      options: [
        { id: 'a', label: 'It runs hotter and conversion rises' },
        { id: 'b', label: 'It runs hotter but conversion falls' },
        { id: 'c', label: 'It runs cooler' },
      ],
      correct: 'a',
    },
    run: {
      instruction: 'Lower Coolant flow to 2 kg/s.',
      target: { coolantFlowKgS: 2 },
      isDone: (i) => i.coolantFlowKgS <= 2.1,
    },
    metrics: [
      { key: 'T', label: 'Reactor temperature', unit: '°C', digits: 1, read: (r) => r.tempC },
      { key: 'X', label: 'Conversion', unit: '%', digits: 1, read: (r) => r.conversion * 100 },
      { key: 'Qj', label: 'Jacket heat removal', unit: 'kW', digits: 0, read: (r) => r.qJacketKW },
    ],
    explain:
      'Less coolant removes less heat, so the liquid warms until removal matches generation again. Warmer liquid reacts faster, so conversion rises too. Cut the coolant much further and the same feedback is what lets a reactor run away.',
    takeaway: 'In an exothermic reactor, cooling sets the temperature and temperature sets the rate.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ coolantFlowKgS: 2 });
      return b.tempC > a.tempC && b.conversion > a.conversion;
    },
  },
  {
    id: 'r100-mixing',
    title: 'Slow the agitator',
    goal: 'See what "well mixed" really means.',
    predict: {
      question: 'You slow the agitator from 120 to 15 rpm. A probe near the wall and one near the shaft will read…',
      options: [
        { id: 'a', label: 'The same: it is still a CSTR' },
        { id: 'b', label: 'Different: the wall zone runs hotter' },
        { id: 'c', label: 'Different: the shaft zone runs hotter' },
      ],
      correct: 'b',
    },
    run: {
      instruction: 'Lower Agitator speed to 15 rpm, then probe the liquid near the wall and near the shaft.',
      target: { agitatorRpm: 15 },
      isDone: (i) => i.agitatorRpm <= 16,
    },
    metrics: [
      { key: 'hot', label: 'Wall hot spot', unit: '°C', digits: 1, read: (r) => r.mixing.hotspotDeltaC },
      { key: 'tb', label: 'Blend time', unit: 's', digits: 0, read: (r) => r.mixing.blendTime95Sec },
      { key: 'Qj', label: 'Jacket heat removal', unit: 'kW', digits: 0, read: (r) => r.qJacketKW },
    ],
    probeHint: 'Use Probe: one pin near the wall, one near the shaft.',
    explain:
      'A CSTR is only uniform when it blends much faster than liquid flows through it. At 15 rpm the blend time stretches, the film on the vessel wall thickens so the jacket removes less heat, and a hot zone opens near the wall.',
    takeaway: '"Well mixed" is an operating condition the agitator has to earn.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ agitatorRpm: 15 });
      return a.mixing.hotspotDeltaC < 0.3 && b.mixing.hotspotDeltaC > 3;
    },
  },
  {
    id: 'r100-feed',
    title: 'Push more feed',
    goal: 'See why a hot reactor breaks the textbook rule.',
    predict: {
      question: 'You raise the feed from 4 to 7 L/s, cutting residence time by about 40%. Conversion…',
      options: [
        { id: 'a', label: 'Falls: less time in the tank' },
        { id: 'b', label: 'Rises: the reactor runs hotter and faster' },
        { id: 'c', label: 'Stays the same' },
      ],
      correct: 'b',
    },
    run: {
      instruction: 'Raise Feed flow to 7 L/s.',
      target: { feedFlowM3s: 0.007 },
      isDone: (i) => i.feedFlowM3s >= 0.0069,
    },
    metrics: [
      { key: 'tau', label: 'Residence time', unit: 'min', digits: 1, read: (r) => r.residenceTimeSec / 60 },
      { key: 'T', label: 'Reactor temperature', unit: '°C', digits: 1, read: (r) => r.tempC },
      { key: 'X', label: 'Conversion', unit: '%', digits: 1, read: (r) => r.conversion * 100 },
    ],
    explain:
      'For a reactor held at constant temperature, less residence time means lower conversion. This one is exothermic with a fixed jacket: more feed releases more heat, the liquid runs hotter, and the faster rate more than makes up for the shorter stay.',
    takeaway: 'In a non-isothermal reactor, the energy balance can overturn the residence-time rule.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ feedFlowM3s: 0.007 });
      return b.residenceTimeSec < a.residenceTimeSec && b.conversion > a.conversion && b.tempC > a.tempC;
    },
  },
];

export const PUMP_MISSIONS: Array<MissionDef<PumpInput, PumpResult>> = [
  {
    id: 'p100-throttle',
    title: 'Throttle the discharge',
    goal: 'See what a control valve really does to a pump.',
    predict: {
      question: 'You close FV-100 from 63 % to 25 % open. Flow drops a lot. What does the motor power do?',
      options: [
        { id: 'a', label: 'It drops in step with the flow' },
        { id: 'b', label: 'It drops, but by much less than the flow' },
        { id: 'c', label: 'It rises, because the valve is fighting the pump' },
      ],
      correct: 'b',
    },
    run: {
      instruction: 'Close FV-100 to 25 % and watch the operating point slide left on the Curves tab.',
      target: { valveOpeningPct: 25 },
      isDone: (i) => i.valveOpeningPct <= 26,
    },
    metrics: [
      { key: 'Q', label: 'Flow', unit: 'm³/h', digits: 1, read: (r) => r.flowM3h },
      { key: 'H', label: 'Head', unit: 'm', digits: 1, read: (r) => r.headM },
      { key: 'P', label: 'Electrical power', unit: 'kW', digits: 2, read: (r) => r.electricalPowerKW },
      { key: 'v', label: 'Vibration', unit: 'mm/s', digits: 1, read: (r) => r.vibrationMmS },
    ],
    explain:
      'Closing the valve steepens the system curve, so the pump slides back up its own curve: less flow, a little more head. A radial pump still draws most of its power even at low flow, and the energy goes into churning the liquid. Far below its best point the pump also runs rough, which is why vibration climbs.',
    takeaway: 'A throttled pump still pays for the pressure the valve throws away.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ valveOpeningPct: 25 });
      const flowDrop = 1 - b.flowM3h / a.flowM3h;
      const powerDrop = 1 - b.electricalPowerKW / a.electricalPowerKW;
      return flowDrop > 0.6 && powerDrop > 0 && powerDrop < flowDrop / 2 && b.headM > a.headM && b.vibrationMmS > a.vibrationMmS;
    },
  },
  {
    id: 'p100-vfd',
    title: 'Slow the pump instead',
    goal: 'Deliver the same flow for less power.',
    predict: {
      question: 'You open FV-100 fully and slow the VFD until the flow is back to about 14.5 m³/h. Compared with throttling, the power drawn is…',
      options: [
        { id: 'a', label: 'About the same: same flow, same work' },
        { id: 'b', label: 'Roughly half' },
        { id: 'c', label: 'Higher, because the pump is off its design speed' },
      ],
      correct: 'b',
    },
    run: {
      instruction: 'Set FV-100 to 100 %, then bring Pump speed down to about 2190 rpm.',
      target: { valveOpeningPct: 100, speedRpm: 2190 },
      isDone: (i) => i.valveOpeningPct >= 99 && i.speedRpm <= 2250,
    },
    metrics: [
      { key: 'Q', label: 'Flow', unit: 'm³/h', digits: 1, read: (r) => r.flowM3h },
      { key: 'P', label: 'Electrical power', unit: 'kW', digits: 2, read: (r) => r.electricalPowerKW },
      { key: 'cost', label: 'Cost per year', unit: '$', digits: 0, read: (r) => r.annualCostUsd },
    ],
    explain:
      'With the valve wide open there is no pressure being thrown away, and the affinity laws say power falls with roughly the cube of speed. The pump still has to lift the liquid 8 m and push it into R-100 at 1.5 barg, so the saving stops short of the full cube law, but it is still close to half.',
    takeaway: 'Control flow with speed, not with a valve, wherever friction is a large part of the head.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ valveOpeningPct: 100, speedRpm: 2190 });
      return Math.abs(b.flowM3h - a.flowM3h) < 0.5 && b.electricalPowerKW / a.electricalPowerKW > 0.4 && b.electricalPowerKW / a.electricalPowerKW < 0.6;
    },
  },
  {
    id: 'p100-hot',
    title: 'Heat the feed',
    goal: 'Find where NPSH runs out.',
    setup: { tankLevelM: -2 },
    predict: {
      question: 'T-100 now sits 2 m below the pump. You warm the feed from 20 to 90 °C. What happens?',
      options: [
        { id: 'a', label: 'Nothing much: warm water pumps like cold water' },
        { id: 'b', label: 'Flow creeps down a little as the water thins' },
        { id: 'c', label: 'The pump cavitates and loses its flow' },
      ],
      correct: 'c',
    },
    run: {
      instruction: 'Raise Liquid temperature to 90 °C slowly and watch NPSHa against NPSHr on the Curves tab.',
      target: { liquidTempC: 90 },
      isDone: (i) => i.liquidTempC >= 89,
    },
    metrics: [
      { key: 'Q', label: 'Flow', unit: 'm³/h', digits: 1, read: (r) => r.flowM3h },
      { key: 'npsha', label: 'NPSH available', unit: 'm', digits: 1, read: (r) => r.npshaM },
      { key: 'ratio', label: 'NPSH margin', unit: '×', digits: 2, read: (r) => r.npshMarginRatio },
    ],
    probeHint: 'Probe the impeller eye: it is the lowest pressure anywhere in the system.',
    explain:
      'Hot water has a high vapour pressure, so less of the atmosphere is left to push it up into the pump. Nothing changes until NPSH available nears NPSH required; then vapour forms at the impeller eye, the head collapses and the flow goes with it.',
    takeaway: 'Cavitation is a cliff, not a slope: keep a margin on NPSH, especially for hot liquids on a suction lift.',
    verify: (solve) => {
      const a = solve({ tankLevelM: -2 });
      const mid = solve({ tankLevelM: -2, liquidTempC: 80 });
      const b = solve({ tankLevelM: -2, liquidTempC: 90 });
      return Math.abs(mid.flowM3h - a.flowM3h) < 0.2 && b.cavitation !== 'none' && b.flowM3h < a.flowM3h * 0.5;
    },
  },
  {
    id: 'p100-parallel',
    title: 'Start the standby pump',
    goal: 'See why two pumps rarely mean twice the flow.',
    predict: {
      question: 'With FV-100 left at 63 %, you start P-100B alongside P-100A. The feed to R-100…',
      options: [
        { id: 'a', label: 'Nearly doubles' },
        { id: 'b', label: 'Rises by about a third' },
        { id: 'c', label: 'Barely changes' },
      ],
      correct: 'c',
    },
    run: {
      instruction: 'Switch to A + B in parallel and compare the flow with one pump.',
      target: { pumpsRunning: 2 },
      isDone: (i) => i.pumpsRunning === 2,
    },
    metrics: [
      { key: 'Q', label: 'Total flow', unit: 'm³/h', digits: 1, read: (r) => r.flowM3h },
      { key: 'Qp', label: 'Flow per pump', unit: 'm³/h', digits: 1, read: (r) => r.flowPerPumpM3h },
      { key: 'P', label: 'Electrical power', unit: 'kW', digits: 2, read: (r) => r.electricalPowerKW },
    ],
    explain:
      'Parallel pumps add flow at the same head, but the throttled valve makes the system curve steep, so the combined curve meets it only a little further right. Each pump ends up near half its old flow, deep in its low-flow region, while the power almost doubles.',
    takeaway: 'Adding a pump moves the curve; the system decides how much flow you actually get.',
    verify: (solve) => {
      const a = solve({});
      const b = solve({ pumpsRunning: 2 });
      return b.flowM3h > a.flowM3h && b.flowM3h < a.flowM3h * 1.15 && b.electricalPowerKW > a.electricalPowerKW * 1.4;
    },
  },
];
