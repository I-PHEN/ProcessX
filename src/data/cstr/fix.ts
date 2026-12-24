import { CSTR_GEOMETRY, type CstrInput, type CstrResult } from '@/lib/cstr/schema';
import type { FixSet, RecoveryRow } from '@/lib/fix/types';
import { CSTR_MACHINE_BLOCK } from '@/lib/machine/blocks/cstrBlock';

const TONNES_PER_MOL = 76.09e-6;
const temp: RecoveryRow<CstrResult> = { label: 'Temperature', value: (r) => `${r.tempC.toFixed(0)} °C`, ok: (r) => r.tempC >= CSTR_GEOMETRY.specTempMinC && r.tempC <= CSTR_GEOMETRY.specTempMaxC };
const makes: RecoveryRow<CstrResult> = { label: 'Turned into product', value: (r) => `${(r.conversion * 100).toFixed(0)} %`, ok: (r) => r.conversion >= CSTR_GEOMETRY.specMinConversion };
const SCALE_LIMIT_PCT = 25;
const swinging = (r: CstrResult) => r.warnings.includes('PID_OSCILLATION');

export const CSTR_FIX: FixSet<CstrInput, CstrResult> = {
  hour: { tonnes: (r) => r.inputs.feedFlowM3s * r.inputs.feedConcMolM3 * r.conversion * 3600 * TONNES_PER_MOL, of: 'glycol', usdPerTonne: 300 },
  inside: ['impellers', 'wall_baffles', 'feed_diptube', 'spiral_baffle'],
  failures: CSTR_MACHINE_BLOCK.evaluateFailures,
  cases: [
    {
      id: 'case_01_coolant_runaway',
      title: 'The valve that screamed',
      headline: 'The relief valve is open, and everybody is running.',
      story: ({ seen, well, n }) =>
        `At ten past two the relief valve opened with a scream. Inside, it is ${n(seen.tempC, 0)} °C. It should be ${n(well.tempC, 0)}. A rich, warm batch had just come in, so everyone is shouting about the feed. But this reactor has swallowed rich batches before.`,
      fault: { feedConcMolM3: 4600, feedTempC: 28, coolantFlowKgS: 0.25 },
      repair: { feedConcMolM3: 3250, feedTempC: 20, coolantFlowKgS: 7.5 },
      suspects: [
        { id: 'stirrer', label: 'The stirrer has stopped', wouldBe: { agitatorRpm: 0, feedConcMolM3: 4600, feedTempC: 28 }, why: () => 'The motor was changed in a hurry. The stirrer had been turning the whole time.' },
        { id: 'relief', label: 'The relief valve opened too soon', clearedBy: { partIds: ['pressure_gauge', 'n2_blanket', 'manway'], holds: (seen, well) => seen.safety.vesselPressureBar > well.safety.vesselPressureBar * 1.5 }, why: () => 'A new relief valve went on, and it screamed too. It was the only thing here doing its job.' },
        { id: 'coolant', label: 'The cooling water has been cut off' },
      ],
      culprit: 'coolant',
      diagnosis: ({ seen, well, n }) =>
        `The cooling valve jammed almost shut, and the water fell from ${n(well.inputs.coolantFlowKgS, 0)} to ${n(seen.inputs.coolantFlowKgS, 2)} kg a second. This reaction makes its own heat, and the hotter it gets, the faster it goes. The rich batch only made it quicker.`,
      todo: () => 'Open the Coolant flow again. Then bring the feed back to its normal strength and temperature.',
      recovery: [temp, makes, { label: 'Pressure', value: (r) => `${r.safety.vesselPressureBar.toFixed(1)} bar`, ok: (r) => r.safety.vesselPressureBar <= CSTR_GEOMETRY.specMaxPressureBar }],
    },
    {
      id: 'case_02_agitator_trip',
      title: 'Hot, with the water running',
      headline: 'The cooling is on full, and it is still boiling.',
      story: ({ seen, well, n }) =>
        `The water is running through the jacket at full flow, as it should. The feed is normal. Yet inside it has gone from ${n(well.tempC, 0)} to ${n(seen.tempC, 0)} °C and is starting to boil. The shift has checked the cooling twice and is about to check it a third time.`,
      fault: { agitatorRpm: 0 },
      repair: { agitatorRpm: 120 },
      suspects: [
        { id: 'stirrer', label: 'The stirrer has stopped' },
        { id: 'scale', label: 'Scale has grown on the cooling jacket', wouldBe: { jacketFouling: 0.002 }, why: () => 'The jacket was drained and washed. Hardly anything came out.' },
        { id: 'feed', label: 'Too much feed is coming in', wouldBe: { feedFlowM3s: 0.0075 }, why: ({ seen, n }) => `The feed was cut back. It had only ever been ${n(seen.inputs.feedFlowM3s * 1000, 0)} litres a second.` },
      ],
      culprit: 'stirrer',
      diagnosis: ({ seen, well, n }) =>
        `Nothing is moving the hot liquid to the cold wall. The jacket is ready to carry ${n(well.qJacketKW, 0)} kW and is only being handed ${n(seen.qJacketKW, 0)}. Meanwhile fresh feed lies in one warm corner, reacting by itself. A stirrer is half of the cooling.`,
      todo: () => 'Start the Agitator again.',
      recovery: [temp, makes, { label: 'Stirred', value: (r) => `${(r.mixing.effectiveMixFrac * 100).toFixed(0)} %`, ok: (r) => r.mixing.effectiveMixFrac >= 0.9 }],
    },
    {
      id: 'case_03_unbaffled_vortex',
      title: 'Back from the workshop',
      headline: 'Turned up, and stirring worse.',
      story: ({ seen, well, n }) =>
        `The reactor came back from its big clean on Monday, and it does not feel right. Someone turned the stirrer up from ${n(well.inputs.agitatorRpm, 0)} to ${n(seen.inputs.agitatorRpm, 0)} rpm to make up for it. Now it takes ${n(seen.mixing.blendTime95Sec, 0)} seconds to mix instead of ${n(well.mixing.blendTime95Sec, 0)}.`,
      fault: { agitatorRpm: 205, bafflesInstalled: false },
      repair: { agitatorRpm: 120, bafflesInstalled: true },
      suspects: [
        { id: 'motor', label: 'The stirrer motor is losing speed', wouldBe: { agitatorRpm: 50 }, why: () => 'A new motor went in and turned at exactly the same speed as the old one.' },
        { id: 'baffles', label: 'The wall baffles were never put back' },
        { id: 'level', label: 'The reactor is being fed too fast', wouldBe: { feedFlowM3s: 0.0075, agitatorRpm: 205 }, why: ({ seen, n }) => `The feed was cut. It had been ${n(seen.inputs.feedFlowM3s * 1000, 0)} litres a second, the same as before the clean.` },
      ],
      culprit: 'baffles',
      diagnosis: () =>
        'Four steel strips are leaning against a wall in the workshop. Without them the liquid just spins round with the stirrer, like tea in a cup, and top never meets bottom. Turning it up only made a deeper whirlpool.',
      todo: () => 'Put the Baffles back in, and turn the Agitator back down.',
      finds: { level_glass: () => 'The liquid climbs up the glass at the wall. In the middle it must be much lower.' },
      recovery: [{ label: 'Mixes top to bottom', value: (r) => `${(r.mixing.effectiveMixFrac * 100).toFixed(0)} %`, ok: (r) => r.mixing.effectiveMixFrac >= 0.95 }, { label: 'No whirlpool', value: (r) => `${(r.mixing.vortexDepthM * 100).toFixed(0)} cm deep`, ok: (r) => r.mixing.vortexDepthNorm <= 0.2 }, temp, makes],
    },
    {
      id: 'case_04_jacket_fouling',
      title: 'More water, same heat',
      headline: 'They keep opening the valve. It keeps getting hotter.',
      story: ({ seen, well, n }) =>
        `Every month the reactor ran a little warmer, and every month someone opened the cooling water a little more. It is now at ${n(seen.inputs.coolantFlowKgS, 0)} kg a second instead of ${n(well.inputs.coolantFlowKgS, 0)}, and inside it is ${n(seen.tempC, 0)} °C. There is not much valve left to open.`,
      fault: { coolantFlowKgS: 10, jacketFouling: 0.00175 },
      repair: { coolantFlowKgS: 7, jacketFouling: 0.0001 },
      suspects: [
        { id: 'warm-water', label: 'The cooling water has turned warm', wouldBe: { coolantFlowKgS: 7, coolantInletTempC: 30 }, clearedBy: { partIds: ['coolant_valve'], holds: (seen, well) => seen.inputs.coolantInletTempC === well.inputs.coolantInletTempC }, why: ({ seen, n }) => `A chiller was hired. The water had been arriving at ${n(seen.inputs.coolantInletTempC, 0)} °C, as cold as ever.` },
        { id: 'stirrer', label: 'The stirrer is slowing down', wouldBe: { agitatorRpm: 25, coolantFlowKgS: 10 }, why: () => 'The motor was changed. It had been running at full speed.' },
        { id: 'scale', label: 'Scale has grown on the cooling jacket' },
      ],
      culprit: 'scale',
      diagnosis: ({ seen, n }) =>
        `Hard water has left a crust of stone inside the jacket. It is now ${n(seen.heatTransfer.resistances.foulingPct, 0)} % of everything standing between the heat and the water. You can send as much water past it as you like. The heat cannot get there.`,
      todo: () => 'Clean the jacket: bring Jacket fouling down. Then you can turn the Coolant flow back to normal.',
      finds: { coolant_valve: ({ seen, n }) => `The water going in is ${n(seen.inputs.coolantInletTempC, 0)} °C. Cold on the hand, as always.` },
      recovery: [temp, makes, { label: 'Jacket clean', value: (r) => `scale is ${r.heatTransfer.resistances.foulingPct.toFixed(0)} % of the barrier`, ok: (r) => r.heatTransfer.resistances.foulingPct <= SCALE_LIMIT_PCT }],
    },
    {
      id: 'case_05_extinguished_washout',
      title: 'It never woke up',
      headline: 'Everything is running. Nothing is happening.',
      story: ({ seen, n }) =>
        `They started it up at dawn, on a freezing morning. Six hours later the pumps are pumping, the stirrer is stirring, and what comes out is what went in: only ${n(seen.conversion * 100, 0)} % has turned into product. Inside it is ${n(seen.tempC, 0)} °C. Someone wants to send the catalyst back.`,
      fault: { feedTempC: 14, coolantFlowKgS: 10.5, branchPreference: 'extinguished' },
      repair: { feedTempC: 20, coolantFlowKgS: 7, branchPreference: 'ignited' },
      suspects: [
        { id: 'weak-feed', label: 'The feed is too weak to react', clearedBy: { partIds: ['feed_valve', 'feed_diptube'], holds: (seen, well) => seen.inputs.feedConcMolM3 === well.inputs.feedConcMolM3 }, why: () => 'A fresh tanker was ordered. The laboratory found the old feed at full strength.' },
        { id: 'stirrer', label: 'The stirrer is not mixing it', wouldBe: { agitatorRpm: 20, feedTempC: 14, coolantFlowKgS: 10.5, branchPreference: 'extinguished' }, why: () => 'The stirrer was fine. It was stirring something cold.' },
        { id: 'too-cold', label: 'It was started too cold to catch' },
      ],
      culprit: 'too-cold',
      diagnosis: ({ seen, well, n }) =>
        `This reaction is like a wood fire: it keeps itself going, but only once it is hot. The feed came in at ${n(seen.inputs.feedTempC, 0)} °C instead of ${n(well.inputs.feedTempC, 0)}, with the cooling turned up to ${n(seen.inputs.coolantFlowKgS, 1)} kg a second. Nobody blows cold air on a match and expects a fire.`,
      todo: () => 'Warm the Feed temperature, turn the Coolant flow back down, and light it: set the start to ignited.',
      finds: { feed_valve: () => 'The sample drawn here smells as strong as ever. The laboratory agrees.' },
      recovery: [temp, makes],
    },
    {
      id: 'case_06_pid_oscillation',
      title: 'It cannot make up its mind',
      headline: 'Too hot. Too cold. Too hot. Too cold.',
      story: () =>
        'Someone put the temperature on automatic so that the night shift could rest. They cannot. It swings up, then down, then up again, and the cooling valve slams open and shut all night. The valve maker has been called, and a lawyer mentioned.',
      fault: { controlMode: 'auto_pid', pidKc: 1.65, pidTauISec: 10 },
      repair: { pidKc: 0.22, pidTauISec: 70 },
      suspects: [
        { id: 'valve', label: 'The cooling valve is sticking', clearedBy: { partIds: ['coolant_valve'], holds: swinging }, why: () => 'The new valve slammed too. It was only doing what it was told, very quickly.' },
        { id: 'nervous', label: 'The controller is overreacting' },
        { id: 'probe', label: 'The temperature probe is lying', clearedBy: { partIds: ['thermowell', 'vessel_shell'], holds: (seen) => Math.abs(seen.measuredTempC - seen.tempC) < 1 }, why: () => 'The second probe swung exactly like the first. The temperature really was going up and down.' },
      ],
      culprit: 'nervous',
      diagnosis: () =>
        'The controller has been told to act hard and fast. But the heat takes a while to move, so by the time it sees a change it has already done too much. Then it panics the other way. Everyone who has fought a hotel shower knows this.',
      todo: () => 'Calm it down: lower the controller gain, and give it a longer integral time.',
      finds: {
        coolant_valve: () => 'It moves smoothly, all the way open and all the way shut, over and over. It is not sticking. It is obeying.',
        thermowell: () => 'A second thermometer held against the wall goes up and down with it.',
      },
      recovery: [temp, makes, { label: 'Temperature holds still', value: (r) => (swinging(r) ? 'swinging' : 'yes'), ok: (r) => !swinging(r) }],
    },
  ],
};
