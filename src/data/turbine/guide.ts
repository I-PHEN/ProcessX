/** Four short episodes about the steam turbine. Every number is read from the solved machine at that step. */
import { type Episode, episodeCatalog, onPart } from '@/lib/arena/episodes';
import { READ } from '@/lib/turbine/parts';
import { BASELINE_TURBINE_INPUT as B, type TurbineInput, type TurbineResult } from '@/lib/turbine/schema';
import { solveTurbine } from '@/lib/turbine/solver';

type Tab = 'operate' | 'chart' | 'provenance';
const on = onPart<TurbineInput, TurbineResult>;
const well = solveTurbine(B);

const EPISODES: Array<Episode<TurbineInput, TurbineResult, Tab>> = [
  {
    id: 'ep1_nothing', title: 'Can nothing push something?',
    card: {
      tagline: 'The strongest pull in this machine comes from an empty box.', narrative: 'Under the last blades there is a box with almost nothing in it. Let a little air in, and see what it was worth.',
      targetPartId: 'exhaust', cameraPreset: 'exhaust', keyTakeaways: ['Steam works until it reaches the pressure below it. The lower that is, the longer it works.', 'Cold cooling water makes the vacuum. The turbine is only as good as its condenser.'], provenanceIds: ['if97', 'leaving'],
    },
    beats: [
      on('beat_01_box', 'An empty box', 'exhaust', 'exhaust', ({ result: r }) =>
        `Under these last blades there's a big steel box, and the pressure in it is ${READ.out(r)}. The air in your room is at about one. So it's nearly empty in there. And that's not an accident. Somebody works very hard to keep it that way. Why would you pay for nothing?`, { ...B }),
      on('beat_02_leak', 'Let a little air in', 'vacuum_gauge', 'exhaust', ({ result: r }) =>
        `So let a little air leak in. The needle creeps up to ${READ.out(r)}. That still sounds like nothing, doesn't it? Same fire, same steam, same blades. But the power has gone from ${READ.power(well)} to ${READ.power(r)}. A leak you could cover with your thumb just switched off a small town.`, { exhaustBar: 0.2 }),
      on('beat_03_why', 'It was still pushing', 'last_blades', 'last', ({ result: r }) =>
        `Here's why. Steam pushes for as long as there's less pressure ahead than behind. Before, it could stretch right down to ${READ.out(well)}, shoving blades all the way. Now it runs into a wall of air at ${READ.out(r)} and stops early. The last rows are only along for the ride.`),
      on('beat_04_more', 'So pull harder?', 'exhaust', 'exhaust', ({ result: r }) =>
        `Then let's pull even harder: ${READ.out(r)}. We get ${READ.power(r)}, so a bit more. Only a bit. Because now the steam is so thin that it rushes out before the blades can catch it, and it takes ${READ.leaving(r)} with it. Even nothing has a point where more of it stops helping.`, { exhaustBar: 0.04 }),
    ],
  },
  {
    id: 'ep2_faster', title: 'Why won’t it go faster?',
    card: {
      tagline: 'You open the valve, and the speed does not move at all.', narrative: 'More steam should mean more speed. The shaft disagrees. Somebody is holding it.',
      targetPartId: 'coupling', cameraPreset: 'grid', keyTakeaways: ['On the grid, more steam means more power at the same speed.', 'Every machine on the grid turns in step. One of them cannot leave.', 'Off the grid, the valve is all you have.'], provenanceIds: ['swing', 'stodola'],
    },
    beats: [
      on('beat_01_less', 'Turn it down', 'governor_valve', 'governor', ({ result: r }) =>
        `Close this valve to ${READ.valve(r)}. Less steam gets in, ${READ.steam(r)}, and the power drops to ${READ.power(r)}. Fine. Now what do you think the speed did? Half the steam, so it must have slowed down. Go on, look at the gauge.`, { ...B, valvePct: 30 }),
      on('beat_02_same', 'Not one turn', 'speed_gauge', 'bearing', ({ result: r }) =>
        `${READ.rpm(r)}. Not one turn less. Something out there is holding this shaft, and it's stronger than the steam. It's every other machine on the grid, hundreds of them, all turning in step. If this one tries to slow down, the rest drag it along.`),
      on('beat_03_up', 'So push', 'coupling', 'grid', ({ result: r }) =>
        `Now open it all the way. ${READ.power(r)}, and still ${READ.rpm(r)}. You can't win a race here. You can only carry more of the load. It's like walking in a crowd: lean as hard as you like, and all you do is help push.`, { valvePct: 100 }),
      on('beat_04_alone', 'Alone', 'shaft', 'overview', ({ result: r }) =>
        `Then the line breaks, and it's alone. For a moment every bit of that push goes into speed, and it jumps to ${READ.peak(r)}. This time the valve was quick, and caught it. Now it's turning at full speed for nobody. The strongest machine in town, and nothing to do.`, { load: 'lost' }),
    ],
  },
  {
    id: 'ep3_rain', title: 'It rains in here',
    card: {
      tagline: 'Tiny drops of water are cutting steel.', narrative: 'The boiler crew saves a little fuel and sends cooler steam. Nobody hears the rain start.',
      targetPartId: 'last_blades', cameraPreset: 'last', keyTakeaways: ['Steam cools as it works, and some of it turns to water inside the turbine.', 'Hotter steam stays dry longer. That is why boilers heat steam far past boiling.'], provenanceIds: ['baumann', 'if97'],
    },
    beats: [
      on('beat_01_dry', 'Hot on purpose', 'stop_valve', 'governor', ({ result: r }) =>
        `This steam comes in at ${READ.hot(r)}. It boiled long before that. So why keep heating it? You'd think it's to get more push, and that's true. But there's a second reason, and you'll only find it at the other end of the machine.`, { ...B }),
      on('beat_02_wet', 'Rain', 'last_blades', 'last', ({ result: r }) =>
        `Work cools steam down, and cold steam rains. By the last row, ${READ.wet(r)} of it is already water. That's allowed, just. Now the boiler crew saves some fuel and sends it at ${READ.hot(r)}. Hear anything? No. But it's raining in here, and these tips are moving at ${READ.tip(r)}.`, { steamC: 420 }),
      on('beat_03_sand', 'Like sand', 'last_blades', undefined, () =>
        "At that speed a drop of water isn't soft. It hits like sand from a blaster. Every drop takes a crumb of steel, millions of times an hour. In a few months the front edge of these blades looks like an old saw. And the blade next to the drop, the one that has to hold on, gets thinner."),
      on('beat_04_cure', 'The cheap fuel', 'moving_blades', 'blades', ({ result: r }) =>
        `So heat it properly again. ${READ.wet(r)} at the end, and ${READ.power(r)} at the shaft. The fuel they saved would have bought them a new set of blades, one very expensive set. Hot steam isn't a luxury. It's an umbrella.`, { steamC: 510 }),
    ],
  },
  {
    id: 'ep4_salt', title: 'Who put salt in my turbine?',
    card: {
      tagline: 'The gauge says more pressure. The meter says less power.', narrative: 'For months the first gauge has crept up while the power crept down. Both are telling the truth.',
      targetPartId: 'moving_blades', cameraPreset: 'blades', keyTakeaways: ['Pressure up and power down at the same valve means the way through is blocked.', 'Salt that narrows the blades also glues the valve that should save you.'], provenanceIds: ['stodola', 'baumann'],
    },
    beats: [
      on('beat_01_two', 'Two gauges argue', 'pressure_gauge', 'overview', ({ result: r }) =>
        `Two gauges are having an argument. This one says the pressure at the first row has gone up, to ${READ.first(r)}. Good news, surely? The other one says the power's gone down, to ${READ.power(r)}. The valve hasn't moved. They can't both be right. Or can they?`, { ...B, saltPct: 80 }),
      on('beat_02_salt', 'Not dirt. Salt.', 'moving_blades', 'blades', ({ result: r }) =>
        `They can. Look at the blades. The boiler water carried a little salt, and steam took it along. When the steam cools, it can't hold it any more, and it bakes on right here. The gaps get narrow. Pressure piles up in front of them, and only ${READ.steam(r)} squeezes through.`),
      on('beat_03_stem', 'It goes for the valve too', 'governor_valve', 'governor', () =>
        "And here's the part that should keep you awake. That same salt gets in here, around the stem of the governor valve. A valve that sits still for months, with salt round it, slowly becomes a valve that can't move. You won't see it on any gauge. You find out on the night you need it."),
      on('beat_04_wash', 'Wash it', 'moving_blades', undefined, ({ result: r }) =>
        `The cure is almost silly. Run it gently and let wet steam wash the salt away. Then ${READ.power(r)} again, the gauges stop arguing, and the valve slides. Then go and have a word with whoever looks after the boiler water. That's where this started.`, { saltPct: 0 }),
    ],
  },
];

export const TURBINE_GUIDE = episodeCatalog<TurbineInput, TurbineResult, Tab>('Steam turbine', 'operate', EPISODES);
