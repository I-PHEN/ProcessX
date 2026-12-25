/** Every part of the cooling tower, in one place. */
import { definePartCatalog } from '@/lib/machine/partCatalog';
import { APART, CATCHER_Y, COLD_GAUGE, DRAIN_VALVE, HOT_GAUGE, PACKING, SPRAY_Y, STATION, TOPUP_VALVE, TOWER } from './layout';
import type { CoolingTowerResult } from './schema';

type R = CoolingTowerResult;
const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
export const READ = {
  hot: (r: R) => `${r.hotC.toFixed(1)} °C`,
  cold: (r: R) => `${r.coldC.toFixed(1)} °C`,
  floor: (r: R) => `${r.wetBulbC.toFixed(1)} °C`,
  gap: (r: R) => `${r.gapC.toFixed(1)} °C`,
  air: (r: R) => `${n0(r.airKgS)} kilos a second`,
  climb: (r: R) => `${r.airMs.toFixed(1)} metres a second`,
  cloud: (r: R) => `${r.cloudKgS.toFixed(0)} kilos a second`,
  drift: (r: R) => (r.driftKgS < 0.5 ? 'next to nothing' : `${r.driftKgS.toFixed(1)} kilos a second`),
  topUp: (r: R) => `${r.topUpKgS.toFixed(0)} kilos a second`,
  salt: (r: R) => `${(r.saltPpm / 1000).toFixed(1)} grams a litre`,
  crust: (r: R) => `${r.crustPct.toFixed(0)} %`,
  drain: (r: R) => `${r.inputs.drainKgS.toFixed(1)} kilos a second`,
  boards: (r: R) => `${r.inputs.boardsPct.toFixed(0)} %`,
  sprays: (r: R) => `${r.inputs.spraysBlockedPct.toFixed(0)} %`,
  outside: (r: R) => `${r.inputs.airC.toFixed(0)} °C`,
  damp: (r: R) => `${r.inputs.humidityPct.toFixed(0)} %`,
  power: (r: R) => `${r.turbineMW.toFixed(1)} MW`,
  water: (r: R) => `${n0(r.inputs.waterKgS)} kilos a second`,
  heat: (r: R) => `${r.inputs.heatMW.toFixed(0)} MW`,
} as const;

export const COOLING_TOWER_PARTS = definePartCatalog<R>([
  {
    id: 'shell', tag: 'CT-101', title: 'Shell', tier: 'hydraulic', name: 'shell', line: 'It is a hollow of thin concrete, and its only job is to make the wind.',
    reads: 'Air climbing through it', live: [['Air', READ.air], ['Climbing at', READ.climb], ['Heat it gets rid of', READ.heat]],
    summary: 'Fifty-five metres high, waisted, and open at both ends.', detail: 'Warm damp air is lighter than the air outside, so it climbs by itself. The curve makes a thin wall strong. Drawn here at a tenth of its size.', equation: '\\Delta p = (\\rho_{out} - \\rho_{in}) \\, g H',
    view: 'overview', sources: ['draught'], at: [0.35, TOWER.h * 0.72, 1.18], size: [3, 5.6, 3], pad: 1.4, aliases: ['shell', 'tower', 'cooling tower', 'concrete', 'ct-101', 'chimney'], apart: [1, [...APART.shell]], primary: true,
  },
  {
    id: 'drop_catcher', tag: 'Eliminators', title: 'Drop Catcher', tier: 'core', name: 'drop catcher', line: 'It is a layer of bent slats that lets the air through and catches the drops flying with it.',
    reads: 'Drops getting past', live: [['Escaping', READ.drift], ['Cloud', READ.cloud]],
    summary: 'Slats that make the air turn twice. Drops are too heavy to follow.', detail: 'Cloud is pure water. Drops are pool water, with everything that lives in it.', equation: 'n/a',
    view: 'rim', sources: ['drift'], at: [0.2, CATCHER_Y, 1.15], size: [3.0, 0.3, 2.6], pad: 1.5, aliases: ['drop catcher', 'drift eliminators', 'eliminators', 'slats'], apart: [2, [...APART.sprays]], primary: true,
  },
  {
    id: 'sprays', tag: 'Sprays', title: 'Spray Pipes', tier: 'core', name: 'sprays', line: 'They rain the warm water evenly over the packing.',
    reads: 'Blocked', live: [['Blocked', READ.sprays], ['Water', READ.water], ['Arrives at', READ.hot]],
    summary: 'Pipes with hundreds of nozzles.', detail: 'A dry patch is worse than it looks: the air prefers it, and goes through where there is nothing to cool.', equation: 'n/a',
    view: 'packing', sources: ['merkel'], at: [-0.35, SPRAY_Y, 0.95], size: [3.0, 0.3, 2.6], pad: 1.6, aliases: ['sprays', 'spray pipes', 'nozzles', 'distribution'], apart: [2, [...APART.sprays]],
  },
  {
    id: 'packing', tag: 'Fill', title: 'Packing', tier: 'core', name: 'packing', line: 'It spreads the water into thin films, so that the air can touch as much of it as possible.',
    reads: 'Closed by crust', live: [['Crust', READ.crust], ['Water comes in at', READ.hot], ['Water leaves at', READ.cold]],
    summary: 'Stacks of wavy sheets with narrow gaps.', detail: 'A little of the water evaporates and takes the heat of the rest with it. Salt that settles here never leaves by itself.', equation: 'NTU = c \\, (L/G)^{0.4}',
    view: 'packing', sources: ['merkel', 'salt'], at: [0.1, (PACKING.y0 + PACKING.y1) / 2, 1.2], size: [3.2, 0.6, 2.6], pad: 1.5, aliases: ['packing', 'fill', 'pack', 'sheets'], apart: [3, [...APART.packing]], primary: true,
  },
  {
    id: 'pool', tag: 'Basin', title: 'Pool', tier: 'hydraulic', name: 'pool', line: 'It catches the cooled water, and keeps all the salt that the cloud leaves behind.',
    reads: 'Water leaves at', live: [['Cold water', READ.cold], ['Salt', READ.salt], ['Refilled with', READ.topUp]],
    summary: 'A shallow basin under the whole tower.', detail: 'Only pure water can leave as cloud. Whatever was dissolved in it stays here and builds up.', equation: 'C = \\frac{E + D + B}{D + B}',
    view: 'pool', sources: ['salt'], at: [0.35, 0.2, 1.5], size: [4.2, 0.4, 3.2], pad: 1.4, aliases: ['pool', 'basin', 'pond', 'sump'], primary: true,
  },
  {
    id: 'legs', tag: 'Legs', title: 'Legs', tier: 'hydraulic', name: 'legs', line: 'They hold the tower up, and the gaps between them are where the air comes in.',
    reads: 'Air coming in', live: [['Air', READ.air], ['Closed by frost boards', READ.boards], ['Outside it is', READ.outside]],
    summary: 'Slanted columns round the foot.', detail: 'Stand between them on a hot day and you can feel the wind that nobody is making. In frost, boards go up here to hold some of it back.', equation: 'n/a',
    view: 'pool', sources: ['draught'], at: [-1.3, 0.42, 1.72], size: [4.2, 0.8, 3.2], pad: 1.4, aliases: ['legs', 'columns', 'air inlet', 'feet'],
  },
  {
    id: 'drain_valve', tag: 'BD-101', title: 'Drain Valve', tier: 'instrumentation', name: 'drain valve', line: 'It lets a little of the pool run off all the time, and the salt goes with it.',
    reads: 'Running off', live: [['Drain', READ.drain], ['Salt in the pool', READ.salt]],
    summary: 'The smallest pipe here, and the one that keeps the tower alive.', detail: 'It looks like waste. Shut it, and in a few weeks the pool is brine.', equation: 'C = 1 + E/(D + B)',
    view: 'drain', sources: ['salt'], at: [DRAIN_VALVE[0], DRAIN_VALVE[1] + 0.1, DRAIN_VALVE[2] + 0.08], size: [0.6, 0.5, 0.4], pad: 2.4, aliases: ['drain valve', 'blowdown', 'drain', 'bd-101', 'purge'], primary: true,
  },
  {
    id: 'topup_valve', tag: 'MU-101', title: 'Top-up Valve', tier: 'instrumentation', name: 'top-up valve', line: 'It lets in river water to replace what flew away and what was drained.',
    reads: 'Letting in', live: [['River water', READ.topUp], ['Gone as cloud', READ.cloud]],
    summary: 'Opens by itself when the pool sinks.', detail: 'Every litre brings a little salt with it from the river.', equation: 'M = E + D + B',
    view: 'overview', sources: ['salt'], at: [TOPUP_VALVE[0], TOPUP_VALVE[1] + 0.1, TOPUP_VALVE[2] + 0.08], size: [0.6, 0.5, 0.4], pad: 2.4, aliases: ['top-up valve', 'make-up', 'makeup valve', 'mu-101', 'river water'],
  },
  {
    id: 'weather_station', tag: 'WT-101', title: 'Weather Station', tier: 'instrumentation', name: 'weather station', line: 'It measures the air with two thermometers, one dry and one in a wet sock.',
    reads: 'The wet one reads', live: [['Wet thermometer', READ.floor], ['Dry thermometer', READ.outside], ['Dampness', READ.damp]],
    summary: 'The wet thermometer shows the coldest that any tower could ever make its water tonight.', detail: 'Water in the sock evaporates and cools it, exactly as the tower does. When the air is full of damp it stops working, and so does the tower.', equation: 'T_{cold} > T_{wet}',
    view: 'air', sources: ['ashrae'], at: [STATION[0], STATION[1] + 1.25, STATION[2] + 0.12], size: [0.6, 1.6, 0.5], pad: 1.7, aliases: ['weather station', 'wet bulb', 'thermometer', 'wt-101', 'weather'], primary: true,
  },
  {
    id: 'warm_gauge', tag: 'TI-101', title: 'Warm Water Gauge', tier: 'instrumentation', name: 'warm water gauge', line: 'It shows how warm the water is when it comes from the power station.',
    reads: 'Water arrives at', live: [['Warm water', READ.hot], ['Heat in it', READ.heat]],
    summary: 'On the riser, just before the sprays.', detail: 'It climbs whenever the cold water does: the station always adds the same heat on top.', equation: 'T_{hot} = T_{cold} + Q/(\\dot m c_p)',
    view: 'warm', sources: ['merkel'], at: [HOT_GAUGE[0], HOT_GAUGE[1], HOT_GAUGE[2]], size: [0.35, 0.35, 0.2], pad: 3, aliases: ['warm water gauge', 'warm gauge', 'hot water', 'ti-101'], primary: true,
  },
  {
    id: 'cold_gauge', tag: 'TI-102', title: 'Cold Water Gauge', tier: 'instrumentation', name: 'cold water gauge', line: 'It shows how cold the water is when it goes back, which is what the turbine cares about.',
    reads: 'Water goes back at', live: [['Cold water', READ.cold], ['Above the coldest possible by', READ.gap], ['The turbine makes', READ.power]],
    summary: 'On the pipe back to the condenser.', detail: 'Every degree here is power gained or lost in the turbine.', equation: 'n/a',
    view: 'overview', sources: ['merkel', 'turbine'], at: [COLD_GAUGE[0], COLD_GAUGE[1], COLD_GAUGE[2]], size: [0.35, 0.35, 0.2], pad: 3, aliases: ['cold water gauge', 'cold gauge', 'ti-102', 'return water'], primary: true,
  },
]);
