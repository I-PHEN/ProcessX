import type { FixSet, RecoveryRow } from '@/lib/fix/types';
import type { FlashInput, FlashResult } from '@/lib/flash/schema';
import { FLASH_MACHINE_BLOCK } from '@/lib/machine/blocks/flashBlock';

const recovers: RecoveryRow<FlashResult> = { label: 'Raw material sent on to the column', value: (r) => `${r.poToColumnKgH.toFixed(0)} kg/h`, ok: (r) => r.poToColumnKgH <= 280 };
const dry: RecoveryRow<FlashResult> = { label: 'Liquid lost with the vapour', value: (r) => `${r.carryOverKgH.toFixed(1)} kg/h`, ok: (r) => r.carryOverKgH <= 2 };
const vacuum: RecoveryRow<FlashResult> = { label: 'Vacuum running', value: (r) => (r.inputs.vacuumOn ? 'yes' : 'stopped'), ok: (r) => r.inputs.vacuumOn };
const pad: RecoveryRow<FlashResult> = { label: 'Mesh pad whole and clean', value: (r) => (r.inputs.demister === 'mesh' ? 'yes' : 'no'), ok: (r) => r.inputs.demister === 'mesh' };

/** Even a clean, whole pad would ask more of vapour this fast. */
const easyThrough = (seen: FlashResult) => seen.meshDpMbar < 0.05 && seen.inputs.feedTempC > 75;

export const FLASH_FIX: FixSet<FlashInput, FlashResult> = {
  hour: { tonnes: () => 3.1, of: 'glycol from this line', usdPerTonne: 300 },
  inside: ['inlet_device', 'mesh_pad', 'vortex_breaker'],
  failures: FLASH_MACHINE_BLOCK.evaluateFailures,
  cases: [
    {
      id: 'v102-vacuum-trip',
      title: 'The drum went quiet',
      headline: 'Last night it hissed. This morning, nothing.',
      story: ({ seen, well, n }) =>
        `The night shift says the drum just went quiet. The raw material it should be saving is running on to the column: ${n(seen.poToColumnKgH, 0)} kg an hour instead of ${n(well.poToColumnKgH, 0)}. No one touched a thing, they say. All three of them say it.`,
      fault: { vacuumOn: false },
      repair: { vacuumOn: true },
      suspects: [
        { id: 'setpoint', label: 'Someone set the pressure too high', wouldBe: { drumPressureBar: 0.3 }, why: () => 'The setting was changed and changed back. It had been right all night, and the drum took no notice of it.' },
        { id: 'tripped', label: 'The vacuum pump has stopped' },
        { id: 'mesh', label: 'The mesh pad is blocked', wouldBe: { demister: 'plugged' }, why: () => 'The drum was opened and a clean pad went in. The old one was clean too.' },
      ],
      culprit: 'tripped',
      diagnosis: ({ seen, n }) =>
        `Nothing is pulling any more. The vacuum valve has opened as far as it can, asking for help that is not coming, and the drum has drifted up to ${n(seen.actualPressureBar, 2)} bar. At that pressure this liquid does not boil, so nothing is saved.`,
      todo: () => 'Start the Vacuum system again, and watch the drum come back to life.',
      finds: { e106: () => 'The machine is cold, and nobody is standing next to it. That is unusual.' },
      recovery: [vacuum, recovers],
    },
    {
      id: 'v102-setpoint-drift',
      title: 'Everything looks calm',
      headline: 'No alarm. No noise. And no recovery.',
      story: ({ seen, well, n }) =>
        `After a handover, the drum stopped earning its keep. It used to boil off ${n(well.poRecoveryPct, 0)} % of the leftover raw material. Now it manages ${n(seen.poRecoveryPct, 0)} %. The panel is green from end to end, and the operator says nothing has changed.`,
      fault: { drumPressureBar: 0.3 },
      repair: { drumPressureBar: 0.15 },
      suspects: [
        { id: 'tripped', label: 'The vacuum pump has stopped', wouldBe: { vacuumOn: false }, why: () => 'The pump was changed for the spare. The old one had been running perfectly.' },
        { id: 'cold', label: 'The feed is too cold to boil', wouldBe: { feedTempC: 40 }, why: ({ seen, n }) => `A heater was brought in. The feed had been arriving at ${n(seen.inputs.feedTempC, 0)} °C, just as it should.` },
        { id: 'setpoint', label: 'Someone set the pressure too high' },
      ],
      culprit: 'setpoint',
      diagnosis: ({ seen, well, n }) =>
        `At the handover, somebody typed ${n(seen.inputs.drumPressureBar, 2)} instead of ${n(well.inputs.drumPressureBar, 2)}. The controller is holding the wrong number beautifully, and that is why every light is green. A machine cannot tell you that you asked for the wrong thing.`,
      todo: () => 'Set the Drum pressure back to where it was.',
      finds: { pv105: () => 'It is shut, and it looks content. Nobody has asked it for more.' },
      recovery: [vacuum, recovers],
    },
    {
      id: 'v102-foam-over',
      title: 'Cloudy in the glass',
      headline: 'What should be clear has turned milky.',
      story: ({ seen, well, n }) =>
        `Since the new catalyst arrived, the liquid caught from the vapour is cloudy and heavy. The drum is losing ${n(seen.carryOverKgH, 0)} kg of its own liquid upwards every hour. It used to lose ${n(well.carryOverKgH, 0)}. The level gauge sees nothing odd.`,
      fault: { foamingPct: 90 },
      repair: { foamingPct: 10 },
      suspects: [
        { id: 'torn', label: 'The mesh pad has torn', wouldBe: { demister: 'damaged' }, clearedBy: { partIds: ['lt105', 'mesh_pad'], holds: (seen) => seen.frothTopM > 2 * seen.levelM && seen.inputs.demister === 'mesh' }, why: () => 'The new pad was soaked within the hour. The old one had no hole in it.' },
        { id: 'foam', label: 'The liquid is foaming up into the mesh pad' },
        { id: 'level', label: 'The drum is too full', wouldBe: { levelSetPct: 85 }, why: ({ seen, n }) => `The level was already at ${n(seen.levelPct, 0)} %, right in the middle. Lowering it only gave the pump less to drink.` },
      ],
      culprit: 'foam',
      diagnosis: ({ seen, n }) =>
        `The new catalyst makes the liquid froth like milk in a pan. The liquid itself is at ${n(seen.levelM, 2)} m, but the froth stands ${n(seen.frothTopM, 2)} m high. The gauge weighs the liquid, and froth weighs nothing, so it never saw it coming.`,
      todo: () => 'Dose the drum against foam: bring Foaming down.',
      finds: {
        lt105: ({ seen, n }) => `The dial is steady. But in the glass beside it, something white stands ${n(seen.frothTopM - seen.levelM, 1)} m above the liquid.`,
        mesh_pad: () => 'It is whole, with every wire in place. It is also drenched, from below.',
      },
      recovery: [dry, { label: 'Froth gone', value: (r) => `${r.inputs.foamingPct.toFixed(0)} %`, ok: (r) => r.inputs.foamingPct <= 30 }],
    },
    {
      id: 'v102-torn-mesh',
      title: 'Since the summer push',
      headline: 'They pushed it for more. They got more than they wanted.',
      story: ({ seen, n }) =>
        `All summer the feed was run hot, at ${n(seen.inputs.feedTempC, 0)} °C, to save more raw material. It worked. Now product is turning up where only vapour should go: ${n(seen.carryOverKgH, 0)} kg of liquid an hour. Everyone suspects the heat.`,
      fault: { demister: 'damaged', feedTempC: 80 },
      repair: { demister: 'mesh' },
      suspects: [
        { id: 'torn', label: 'The mesh pad has torn' },
        { id: 'plugged', label: 'The mesh pad is blocked, so liquid is forced through', wouldBe: { demister: 'plugged', feedTempC: 80 }, clearedBy: { partIds: ['pt105', 'mesh_pad'], holds: easyThrough }, why: () => 'They went in to wash it, and could see daylight through it.' },
        { id: 'vane', label: 'The inlet vanes have broken off', wouldBe: { inletDevice: 'none', feedTempC: 80 }, why: () => 'All the vanes were there, bolted tight.' },
      ],
      culprit: 'torn',
      diagnosis: ({ seen, n }) =>
        `A summer of fast vapour has torn a hole in the pad, and it now catches only ${n(seen.demisterEfficiency * 100, 0)} % of the mist. Glycol cannot boil at these temperatures. It is not leaving as vapour. It is flying through the hole as drops.`,
      todo: () => 'Fit a new Mesh pad. Then ask whether the extra heat was worth it.',
      finds: {
        pt105: ({ seen, n }) => `The vapour needs only ${n(seen.meshDpMbar, 2)} millibar to get through the pad. It hardly notices it is there.`,
        mesh_pad: () => 'You can see daylight through it.',
      },
      recovery: [pad, dry],
    },
    {
      id: 'v102-plugged-mesh',
      title: 'Three slow months',
      headline: 'Each month the drum breathes a little harder.',
      story: ({ seen, n }) =>
        `For three months the vapour has found it harder to leave. Now slugs of liquid come over with it. The feed has been hot all that time, at ${n(seen.inputs.feedTempC, 0)} °C, and the drum is working at ${n(seen.loadFrac * 100, 0)} % of what it can take.`,
      fault: { demister: 'plugged', feedTempC: 70 },
      repair: { demister: 'mesh' },
      suspects: [
        { id: 'more-feed', label: 'The feed has crept up', wouldBe: { feedFlowKgH: 20000, feedTempC: 70 }, why: ({ seen, n }) => `The feed was cut. It had never moved from ${n(seen.feedKgH, 0)} kg an hour.` },
        { id: 'plugged', label: 'The mesh pad is clogging up' },
        { id: 'vane', label: 'The inlet vanes have broken off', wouldBe: { inletDevice: 'none', feedTempC: 70 }, clearedBy: { partIds: ['pt105', 'mesh_pad'], holds: (seen, well) => seen.meshDpMbar > 20 * well.meshDpMbar }, why: () => 'The vanes were fine. It took a day to find that out.' },
      ],
      culprit: 'plugged',
      diagnosis: ({ seen, n }) =>
        `Hot feed leaves a sticky skin on the wires, a little every day. The holes close, the vapour squeezes through what is left, and it drags liquid along. It takes ${n(seen.meshDpMbar, 1)} millibar to get through now.`,
      todo: () => 'Change the Mesh pad for a clean one.',
      finds: {
        pt105: ({ seen, well, n }) => `The vapour now needs ${n(seen.meshDpMbar, 1)} millibar to push its way out. It used to need ${n(well.meshDpMbar, 2)}. Something is in its way, high up.`,
        mesh_pad: () => 'It should look like a kitchen scourer. This one looks like toffee.',
      },
      recovery: [pad, { label: 'Drum has room to breathe', value: (r) => `${(r.loadFrac * 100).toFixed(0)} % used`, ok: (r) => r.loadFrac <= 0.85 }],
    },
    {
      id: 'v102-low-level',
      title: 'The pump that lost its voice',
      headline: 'The drum is fine. The pump under it is not.',
      story: ({ seen, n }) =>
        `The pump under the drum has begun to crackle, and its needle shivers. It still moves its ${n(seen.liquidM3h, 0)} m³ an hour, so the shift wants to order a new one and forget about it. The drum above it looks perfectly happy.`,
      fault: { levelSetPct: 12 },
      repair: { levelSetPct: 50 },
      suspects: [
        { id: 'impeller', label: 'The pump is worn out', clearedBy: { partIds: ['skirt', 'lt105'], holds: (seen, well) => seen.npshaM < well.npshaM * 0.8 }, why: () => 'The new pump went in and crackled within the hour. There was nothing wrong with the old one: it was thirsty.' },
        { id: 'level', label: 'The drum is run too low to feed the pump' },
        { id: 'vacuum', label: 'The vacuum is pulling too hard', wouldBe: { drumPressureBar: 0.1 }, why: ({ seen, n }) => `The vacuum was eased, and the crackle stayed. It had been at ${n(seen.actualPressureBar, 2)} bar, as always.` },
      ],
      culprit: 'level',
      diagnosis: ({ seen, well, n }) =>
        `This liquid is always on the edge of boiling. The only thing that stops it boiling in the pump is the weight of the liquid above. Someone set the level to ${n(seen.levelPct, 0)} % to make room, and took that weight away: ${n(seen.npshaM, 1)} m left, where there used to be ${n(well.npshaM, 1)}.`,
      todo: () => 'Bring the Liquid level back up.',
      recovery: [
        { label: 'Level', value: (r) => `${r.levelPct.toFixed(0)} %`, ok: (r) => r.inputs.levelSetPct >= 30 },
        { label: 'Pump fed properly', value: (r) => `${r.npshaM.toFixed(1)} m`, ok: (r) => r.npshMarginRatio >= 1.3 },
        { label: 'Time to react', value: (r) => `${r.residenceMin.toFixed(1)} min`, ok: (r) => r.residenceMin >= 5 },
      ],
    },
  ],
};
