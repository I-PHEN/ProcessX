/**
 * "Follow one drop": a glowing drop of water goes once round the power station while Gibbs talks. Every number is read
 * from the solved station, and every claim is proved by `validate:power`.
 */
import type { DirectorBeat, DirectorScript } from '@/lib/arena/directorTypes';
import { boilingAt, WATER } from '@/lib/fluids/water';
import { LOOP_WATER_KG } from '@/lib/power/evening';
import { COLD_WATER, CONDENSATE, FEEDWATER, MAIN_STEAM, PYLONS, STAGES, TOWER, AXIS, CONDENSER, WARM_WATER } from '@/lib/power/layout';
import type { DropKind } from '@/lib/power/live';
import { expansion, solveStation, STATION, STATION_BASELINE, type StationInput, type StationResult } from '@/lib/power/station';
import type { V3 } from '@/lib/three/pipingKit';

const mw = (kw: number) => `${(kw / 1000).toFixed(1)} MW`;
/** Share of the turbine's work that comes from expanding below the pressure of the air outside. */
export function vacuumShare(r: StationResult): number {
  return 1 - expansion(r.steamBar, boilingAt(1.013, 0).tempC).workKJkg / expansion(r.steamBar, r.exhaustC).workKJkg;
}
/** How many times more room the steam takes up when it leaves the turbine. */
const swell = (r: StationResult) => {
  const { exhaust } = r.loop.streams;
  return (exhaust.vapourFrac / boilingAt(exhaust.pressureBar, 1).rhoKgM3) * WATER.at({ H2O: 1 }, r.steamC, r.steamBar).rhoKgM3;
};

/** The only way a number gets into the story. */
export const SAY = {
  water: (r) => `${Math.round(r.steamKgS)} kilos`,
  bar: (r) => `${Math.round(r.steamBar)} bar`,
  pump: (r) => mw(r.loop.units.PUMP.powerKW),
  hot: (r) => `${Math.round(r.steamC)} °C`,
  swell: (r) => `${(Math.round(swell(r) / 10) * 10).toLocaleString('en-US')} times`,
  turns: () => `${STATION.rpm.toLocaleString('en-US')} times a minute`,
  made: (r) => mw(r.generatorKW),
  city: (r) => mw(r.cityKW),
  homes: (r) => `${(Math.round(r.homes / 100) * 100).toLocaleString('en-US')} homes`,
  tired: (r) => `${Math.round(r.exhaustC)} °C`,
  cloud: (r) => `${Math.round(r.tower.evaporatedKgS)} kilos`,
  thrown: (r) => mw(r.rejectedKW),
  lap: (r) => `${Math.round(LOOP_WATER_KG / r.steamKgS / 60)} minutes`,
} satisfies Record<string, (r: StationResult) => string>;
export type PowerReadout = keyof typeof SAY;

export interface StoryStop {
  /** One live number, pinned in the scene. */
  label?: { at: V3; title: string; read: PowerReadout; side?: 'left' | 'right' };
  /** Where the drop runs during this step. */
  drop: { path: ReadonlyArray<V3>; kind: DropKind; speed: number };
  claims: ReadonlyArray<{ says: string; holds: (r: StationResult) => boolean }>;
}

type Beat = DirectorBeat<StationInput, StationResult>;
const STORY = 'power_one_drop';
const beat = (id: string, title: string, cameraPreset: string, buildNarration: Beat['buildNarration']): Beat => ({ id, title, audioKey: `${STORY}/${id}`, cameraPreset, buildNarration });

export const POWER_STORY: DirectorScript<StationInput, StationResult> = {
  id: STORY,
  title: 'Follow one drop',
  source: 'guide',
  beats: [
    { ...beat('stop_01_drop', 'One drop of water', 'overview', ({ result: r }) =>
      `See that spark? It's one drop of water. In the next few minutes it's going to boil, spin a machine and light up a street. And then it'll be right back here, just a drop again. ${SAY.water(r)} of water run past this spot every second. We'll follow one.`), inputPatch: { ...STATION_BASELINE } },
    beat('stop_02_push', 'First, a shove', 'feedpump', ({ result: r }) =>
      `First, a shove. The boiler is packed with steam at ${SAY.bar(r)}, and it pushes back. If this pump didn't push harder, our drop would never get in. You'd think that's expensive. It takes ${SAY.pump(r)}. Water hardly squeezes, so pushing it is cheap. Hold on to that thought.`),
    beat('stop_03_fire', 'Then, the fire', 'boiler', ({ result: r }) =>
      `Now the fire. Our drop climbs a tube with a flame roaring on the other side. It boils. And it doesn't stop there. It gets hotter and hotter, all the way to ${SAY.hot(r)}. That's not a drop any more. It's steam, it's angry, and it wants out.`),
    beat('stop_04_blades', 'One way out', 'turbine-inside', ({ result: r }) =>
      `There's only one way out, and it's through here. It tears past row after row of blades, and gives every row a push. See how they grow? That's because the steam does. By the last row it takes up ${SAY.swell(r)} the space it started with, so it needs a bigger door.`),
    beat('stop_05_magnet', 'A magnet that never rests', 'generator-inside', ({ result: r }) =>
      `All that pushing turns one shaft, ${SAY.turns()}. And on the end of it there's a magnet, spinning inside coils of copper. That's it. That's the whole secret. Move a magnet past a wire, and electricity runs. Move this one, and you get ${SAY.made(r)}.`),
    beat('stop_06_city', 'Across the river', 'city', ({ result: r }) =>
      `And it's gone. Over the river, faster than you can blink. Kettles, street lights, the hospital, somebody's homework. ${SAY.homes(r)}, all living off that fire. But our drop never crossed the river. It's still back there, and it's worn out.`),
    beat('stop_07_empty', 'The pull of nothing', 'condenser', ({ result: r }) =>
      `Here it is, under the turbine. Only ${SAY.tired(r)} now. It touches a cold pipe, and it's a drop again. And when steam turns to water it shrinks, so hard that it leaves almost nothing behind. That nothing pulls on the turbine from below. A quarter of all the power comes from it.`),
    beat('stop_08_cloud', 'It isn’t smoke', 'tower', ({ result: r }) =>
      `But the cold pipes are warm now, and that heat has to go somewhere. It goes up here. That cloud isn't smoke. It's water, ${SAY.cloud(r)} of it a second, carrying off ${SAY.thrown(r)}. About twice what the city gets. That's the price of turning heat into light, and nobody has ever talked it down to nothing.`),
    beat('stop_09_again', 'And round again', 'overview', ({ result: r }) =>
      `And our drop? Cool, quiet, back where it started. In about ${SAY.lap(r)} it's done the whole trip, and it never wears out. Fire in, light out, and one drop doing all the running. Only somebody has to mind the fire. It's nearly evening, and people are coming home. You're on.`),
  ],
};

const blades: V3[] = Array.from({ length: 40 }, (_, i) => {
  const u = i / 39;
  const r = 0.75 * (0.36 + 0.7 * u ** 1.55);
  const a = u * Math.PI * 5;
  return [STAGES[0].x - 0.2 + 2.7 * u, AXIS.y + Math.sin(a) * r, AXIS.z + Math.abs(Math.cos(a)) * r];
});
const wires: V3[] = PYLONS.map((p) => [p.at[0], p.at[1] + p.h - 0.15, p.at[2]]);

/** What the scene does at each stop, and why each thing said is so. */
export const POWER_STOPS: Readonly<Record<string, StoryStop>> = {
  stop_01_drop: {
    drop: { path: CONDENSATE, kind: 'water', speed: 1.1 },
    claims: [{ says: 'the water really goes round: what enters the boiler left the condenser', holds: (r) => r.loop.balance.massErrRel < 1e-8 }],
  },
  stop_02_push: {
    label: { at: [-2.95, 1.25, 2.95], title: 'Pushing up to', read: 'bar', side: 'right' },
    drop: { path: [...CONDENSATE.slice(-1), [-2.95, 0.62, 2.95], ...FEEDWATER], kind: 'water', speed: 1.2 },
    claims: [
      { says: 'the pump beats the boiler’s pressure', holds: (r) => r.loop.streams.feedwater.pressureBar >= r.steamBar - 1e-9 },
      { says: 'it takes about a hundredth of what the turbine gives', holds: (r) => r.shaftKW / r.loop.units.PUMP.powerKW > 60 },
    ],
  },
  stop_03_fire: {
    label: { at: [-7.0, 5.2, -0.9], title: 'Steam', read: 'hot' },
    drop: { path: [[-4.4, 1.2, -0.6], [-5.2, 0.85, 1.7], [-6.2, 1.6, 1.9], [-6.2, 3.2, 1.8], [-6.2, 3.9, 0.4], [-6.165, 4.4, -0.975], ...MAIN_STEAM], kind: 'steam', speed: 1.5 },
    claims: [{ says: 'it goes well past boiling', holds: (r) => r.steamC > boilingAt(r.steamBar, 0).tempC + 150 }],
  },
  stop_04_blades: {
    label: { at: [1.2, 3.9, 1.72], title: 'The steam has swollen', read: 'swell', side: 'right' },
    drop: { path: blades, kind: 'steam', speed: 1.1 },
    claims: [{ says: 'it swells hundreds of times', holds: (r) => swell(r) > 200 && swell(r) < 600 }, { says: 'the blades grow', holds: () => STAGES[8].tip > 2 * STAGES[0].tip }],
  },
  stop_05_magnet: {
    label: { at: [4.0, 4.0, 0.9], title: 'It makes', read: 'made' },
    drop: { path: [[1.9, AXIS.y, AXIS.z + 0.2], [3.1, AXIS.y, AXIS.z + 0.35], [4.9, AXIS.y, AXIS.z + 0.42]], kind: 'spark', speed: 0.9 },
    claims: [{ says: 'the generator turns nearly all of the shaft’s power into electricity', holds: (r) => r.generatorKW / r.shaftKW > 0.97 }],
  },
  stop_06_city: {
    label: { at: [-3.4, 8.2, -28], title: 'Enough for', read: 'homes' },
    drop: { path: wires, kind: 'spark', speed: 7 },
    claims: [{ says: 'it is a town’s worth', holds: (r) => r.homes > 20_000 && r.homes < 60_000 }],
  },
  stop_07_empty: {
    label: { at: [1.85, 1.5, 2.1], title: 'Steam turns to water at', read: 'tired' },
    drop: { path: [[1.8, 3.1, 1.3], [1.8, 2.0, 1.5], [1.7, 1.45, 1.9], [1.62, 1.1, 2.1], [1.6, 0.6, 2.1], [(CONDENSER.x0 + CONDENSER.x1) / 2, 0.5, 2.1], [1.3, 0.62, 2.2]], kind: 'water', speed: 0.55 },
    claims: [
      { says: 'it is nearly empty in there', holds: (r) => r.exhaustBar < 0.12 },
      { says: 'a quarter of the power comes from below the pressure of the air', holds: (r) => Math.abs(vacuumShare(r) - 0.25) < 0.02 },
    ],
  },
  stop_08_cloud: {
    label: { at: [TOWER.x, 9.6, TOWER.z], title: 'Rising every second', read: 'cloud' },
    drop: { path: [...WARM_WATER.slice(2), [TOWER.x - 0.6, 2.75, TOWER.z + 1.4], [TOWER.x - 0.5, 0.25, TOWER.z + 1.8], ...COLD_WATER.slice(0, 2)], kind: 'water', speed: 1.3 },
    claims: [
      { says: 'it carries off about twice what the city gets', holds: (r) => r.rejectedKW / r.cityKW > 1.85 && r.rejectedKW / r.cityKW < 2.15 },
      { says: 'most of it leaves as vapour', holds: (r) => (r.tower.evaporatedKgS * 2430) / r.rejectedKW > 0.6 },
    ],
  },
  stop_09_again: {
    drop: { path: [...CONDENSATE, ...FEEDWATER], kind: 'water', speed: 2.2 },
    claims: [{ says: 'a lap takes minutes, not hours', holds: (r) => LOOP_WATER_KG / r.steamKgS < 1800 }],
  },
};

export const baselineStation = (): StationResult => (_base ??= solveStation(STATION_BASELINE));
let _base: StationResult | null = null;
