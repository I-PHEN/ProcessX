/** Four short episodes about the cooling tower. Every number is read from the solved machine at that step. */
import { type Episode, episodeCatalog, onPart } from '@/lib/arena/episodes';
import { READ } from '@/lib/coolingTower/parts';
import { BASELINE_COOLING_TOWER_INPUT as B, type CoolingTowerInput, type CoolingTowerResult } from '@/lib/coolingTower/schema';
import { solveCoolingTower } from '@/lib/coolingTower/solver';

type Tab = 'operate' | 'chart' | 'provenance';
const on = onPart<CoolingTowerInput, CoolingTowerResult>;
const well = solveCoolingTower(B);

const EPISODES: Array<Episode<CoolingTowerInput, CoolingTowerResult, Tab>> = [
  {
    id: 'ep1_sticky', title: 'Which day is worse: hot or sticky?',
    card: {
      tagline: 'A desert afternoon or a tropical evening. One of them is much harder.', narrative: 'The thermometer on the wall says one thing. The one in the wet sock says another, and only one of them matters here.',
      targetPartId: 'weather_station', cameraPreset: 'air', keyTakeaways: ['A cooling tower feels the wet thermometer, not the dry one.', 'Damp air has no room left for more water, so it cannot take the heat.', 'Deserts are kinder to power stations than jungles.'], provenanceIds: ['ashrae', 'merkel'],
    },
    beats: [
      on('beat_01_desert', 'The desert', 'weather_station', 'air', ({ result: r }) =>
        `Forty degrees nearly, and not a cloud. The dry thermometer says ${READ.outside(r)}. You'd think this poor tower doesn't stand a chance. But the wet one says ${READ.floor(r)}. The air's so thirsty that it drinks the heat right out of the water.`, { ...B, airC: 39, humidityPct: 15 }),
      on('beat_02_water', 'Cold water, hot day', 'cold_gauge', 'overview', ({ result: r }) =>
        `So the water goes back at ${READ.cold(r)}. That's colder than the air around it. Nobody has a fridge in here. A bit of the water simply left, and took the heat along as its fare. Sweat does the same for you, on the same kind of day.`),
      on('beat_03_jungle', 'The jungle', 'weather_station', 'air', ({ result: r }) =>
        `Now the other one. ${READ.outside(r)}, so it's cooler. But it's sticky, ${READ.damp(r)} damp. The air's already full, like a towel that's been used by six people. The wet thermometer hardly drops at all: ${READ.floor(r)}. And the tower can't do better than that. Nobody can.`, { airC: 32, humidityPct: 92 }),
      on('beat_04_cost', 'Who pays?', 'cold_gauge', 'overview', ({ result: r }) =>
        `The water goes back at ${READ.cold(r)}, and the turbine feels it at once: ${READ.power(r)}, down from ${READ.power(well)} on an ordinary evening. Same fire. The rest went into the weather. So when they ask why the lights cost more this week, tell them it's the air.`),
    ],
  },
  {
    id: 'ep2_itself', title: 'Who switched on the wind?',
    card: {
      tagline: 'Send it more heat, and the cold water stays just as cold.', narrative: 'There is no fan, no motor and no switch. Yet it seems to know when it has more work to do.',
      targetPartId: 'shell', cameraPreset: 'overview', keyTakeaways: ['Warm damp air is lighter, so the tower makes its own wind.', 'More heat makes more wind, which carries more heat. It keeps itself in balance.'], provenanceIds: ['draught'],
    },
    beats: [
      on('beat_01_calm', 'A quiet Sunday', 'legs', 'pool', ({ result: r }) =>
        `A quiet Sunday. The station's idling, and it sends only ${READ.heat(r)} of heat. Stand between the legs, and you'd feel a soft breeze: ${READ.air(r)}. Nobody turned it down. There's nothing to turn.`, { ...B, heatMW: 30 }),
      on('beat_02_monday', 'Monday morning', 'shell', 'overview', ({ result: r }) =>
        `Monday. Everything's running, and the heat jumps to ${READ.heat(r)}. The air inside gets warmer and damper, and so it gets lighter. It shoots up the shell, and drags more in behind it. ${READ.air(r)}. Now you'd hold on to your hat.`, { heatMW: 105 }),
      on('beat_03_same', 'And the water?', 'cold_gauge', 'overview', ({ result: r }) =>
        `Three times the heat and more. So the cold water must be a lot warmer? ${READ.cold(r)}. It has hardly noticed. More heat made more wind, and the wind took the heat away. Whoever thought of this shape built a machine that works harder when you need it, and never asks.`),
      on('beat_04_price', 'What it can’t do', 'warm_gauge', 'warm', ({ result: r }) =>
        `But look at the other gauge. The water arrives at ${READ.hot(r)} now. The same water has to carry more, so it comes in warmer, and the turbine does feel that. The tower can keep its own promise. It can't keep everybody's.`),
    ],
  },
  {
    id: 'ep3_frost', title: 'Can it be too good at its job?',
    card: {
      tagline: 'A frosty night, a quiet station, and tonnes of ice.', narrative: 'Cold is what a cooling tower is for. One night a year, it gets more than it can take.',
      targetPartId: 'packing', cameraPreset: 'packing', keyTakeaways: ['In frost the danger is too little heat, not too much.', 'Ice starts at the edge, where the coldest air meets the thinnest water.', 'Closing part of the way in keeps the pool above freezing.'], provenanceIds: ['merkel', 'ashrae'],
    },
    beats: [
      on('beat_01_gift', 'A gift', 'cold_gauge', 'overview', ({ result: r }) =>
        `A cold, clear night, ${READ.outside(r)} outside. The water goes back at ${READ.cold(r)}, and the turbine loves it: ${READ.power(r)}. That's more than it was ever built for on paper. Winter is a present. Everybody on shift is smiling.`, { ...B, airC: 1 }),
      on('beat_02_more', 'Then the station rests', 'legs', 'pool', ({ result: r }) =>
        `Then the frost bites, ${READ.outside(r)}, and the city needs less, so the station sends less heat. But the wind through these legs doesn't stop. The water comes off the packing at ${READ.cold(r)}. Somewhere at the edge, where it's thinnest, a drop doesn't fall. It stays.`, { airC: -12, heatMW: 35 }),
      on('beat_03_ice', 'It holds on', 'packing', 'packing', () =>
        "The next drop freezes to that one. By midnight there's a curtain of it. By morning it's as thick as your arm, all round the edge, and it hangs on the packing. Ice weighs what water weighs, and there's a lot of water here. Around dawn, somebody hears a crack."),
      on('beat_04_boards', 'Hold its breath', 'legs', 'pool', ({ result: r }) =>
        `The cure sounds wrong. You choke it. Boards go up between the legs and close ${READ.boards(r)} of the way in. The wind drops to ${READ.air(r)}, and the pool creeps back up to ${READ.cold(r)}. A whole tower built to breathe, and tonight you hold its nose. In the morning, take them down again.`, { boardsPct: 85 }),
    ],
  },
  {
    id: 'ep4_neighbours', title: 'Why is it raining on the car park?',
    card: {
      tagline: 'White spots on every car, and only downwind.', narrative: 'The sky is blue, and it drizzles. The drops taste of salt.',
      targetPartId: 'drop_catcher', cameraPreset: 'rim', keyTakeaways: ['Cloud is pure water. Drops are pool water, with everything in it.', 'Two bent slats stop almost all of it.', 'Warm pools grow germs. That is why the drop catcher is not optional.'], provenanceIds: ['drift', 'salt'],
    },
    beats: [
      on('beat_01_spots', 'White spots', 'shell', 'overview', ({ result: r }) =>
        `Blue sky, and it's drizzling on the car park. Only on one side of the tower, and it leaves white spots. The cloud can't do that: it's pure. But something else is coming out of the top. ${READ.drift(r)}, in drops.`, { ...B, catcher: 'missing' }),
      on('beat_02_bend', 'Two bends', 'drop_catcher', 'rim', ({ result: r }) =>
        `There ought to be slats here. They bend the air twice, left and right. Air doesn't mind. A drop is too heavy to turn that quickly, so it runs into the wall and drips back down. They were taken out for the big clean, and there was a rush to start up again.`),
      on('beat_03_germs', 'It is not about the cars', 'pool', 'pool', ({ result: r }) =>
        `The spots are only salt. That's not what worries me. This pool sits at ${READ.cold(r)}, the whole year round, with the sun on it. Germs like that as much as you'd like a holiday. In a drop, they can ride the wind for kilometres, and somebody breathes them in.`),
      on('beat_04_back', 'Put them back', 'drop_catcher', undefined, ({ result: r }) =>
        `So put the slats back. Getting past them now: ${READ.drift(r)}. The cloud looks the same, the water's just as cold, and no gauge on the wall has moved. That's the trouble with this part. When it's missing, the tower is fine. It's the town that isn't.`, { catcher: 'in place' }),
    ],
  },
];

export const COOLING_TOWER_GUIDE = episodeCatalog<CoolingTowerInput, CoolingTowerResult, Tab>('Cooling tower', 'operate', EPISODES);
