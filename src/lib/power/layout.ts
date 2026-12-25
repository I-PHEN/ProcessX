/**
 * Where everything in the power station scene stands. Y is up, the station is on the near bank and the city on the
 * far one. A model, not a survey: the machines are drawn large and close together so that all of them fit in one look.
 * The 3D, the camera views and the validator read these numbers. No React.
 */
import { FEED_LINE as B101_FEED, RELIEF, STEAM_NOZZLE } from '@/lib/boiler/layout';
import { flowLine } from '@/lib/three/flowLines';
import type { V3 } from '@/lib/three/pipingKit';
import type { CameraPreset } from '@/lib/three/types';

/** B-101 from the boiler lab, a little larger. */
export const BOILER = { at: [-7.4, 0, 0] as V3, scale: 1.3 } as const;
const fromBoiler = ([x, y, z]: V3): V3 => [BOILER.at[0] + x * BOILER.scale, BOILER.at[1] + y * BOILER.scale, BOILER.at[2] + z * BOILER.scale];
export const DRUM_NOZZLE = fromBoiler(STEAM_NOZZLE);
export const DRUM_FEED = fromBoiler(B101_FEED[B101_FEED.length - 1]);
export const RELIEF_VENT = fromBoiler([RELIEF[0] - 0.32, RELIEF[1] + 1.11, RELIEF[2]]);

/** The turbine floor, and the shaft above it. */
export const DECK = { x0: -2.6, x1: 6.2, z0: -0.75, z1: 2.55, top: 2.05, thick: 0.2 } as const;
export const AXIS = { y: 3.4, z: 0.9 } as const;
export const TURBINE = { x0: -1.75, x1: 1.35, hoodX1: 2.4, hoodR: 1.28 } as const;
/** Each ring of moving blades: where it sits, and the radius of its root and tip. Steam swells, so they grow. */
export const STAGES = Array.from({ length: 9 }, (_, i) => {
  const u = i / 8;
  return { x: -1.12 + 2.28 * u ** 0.94, hub: 0.24 + 0.17 * u, tip: 0.36 + 0.7 * u ** 1.55, blades: 30 + 3 * i } as const;
});
export const GENERATOR = { x0: 3.0, x1: 5.05, r: 0.8 } as const;
export const CONDENSER = { x0: 0.75, x1: 2.95, y0: 0.3, y1: 1.72, z0: -0.35, z1: 2.15 } as const;
export const FEED_PUMP: V3 = [-2.95, 0.62, 2.95];
export const TOWER = { x: 11.3, z: -3.3, h: 9.2, r0: 3.25, throat: 1.95, top: 2.15, legs: 1.15 } as const;
export const COOLING_PUMPS: readonly V3[] = [[6.7, 0.7, 1.55], [7.9, 0.7, 1.55]];
export const TRANSFORMER: V3 = [4.4, 0, -3.7];
/** Lines hang from here to here: gantry, near bank, islet, far bank. */
export const PYLONS: ReadonlyArray<{ at: V3; h: number }> = [
  { at: [4.4, 0, -5.4], h: 4.2 },
  { at: [2.6, 0, -7.6], h: 6.4 },
  { at: [-0.6, -0.3, -16.5], h: 7.0 },
  { at: [-4.2, 0, -26.2], h: 6.4 },
];

export const BANK_Z = -8.6;
export const SHORE_Z = -25.2;
export const WATER_Y = -0.55;

// ---------------------------------------------------------------- pipes

const STEAM_Y = 6.05;
export const MAIN_STEAM: ReadonlyArray<V3> = [DRUM_NOZZLE, [DRUM_NOZZLE[0], STEAM_Y, DRUM_NOZZLE[2]], [-1.4, STEAM_Y, DRUM_NOZZLE[2]], [-1.4, STEAM_Y, AXIS.z], [-1.4, 4.18, AXIS.z]];
export const CONDENSATE: ReadonlyArray<V3> = [[1.3, 0.62, CONDENSER.z1], [1.3, 0.62, 2.95], [FEED_PUMP[0] + 0.42, 0.62, 2.95]];
export const FEEDWATER: ReadonlyArray<V3> = [[-2.95, 1.0, 2.95], [-2.95, 1.62, 2.95], [-2.95, 1.62, DRUM_FEED[2]], [-2.95, DRUM_FEED[1], DRUM_FEED[2]], DRUM_FEED];
export const COLD_WATER: ReadonlyArray<V3> = [[9.7, 0.7, -0.45], [9.7, 0.7, 1.55], [3.3, 0.7, 1.55]];
export const WARM_WATER: ReadonlyArray<V3> = [[3.3, 1.32, 0.35], [8.1, 1.32, 0.35], [8.1, 2.75, 0.35], [8.1, 2.75, -2.1], [8.95, 2.75, -2.1]];

export const PIPES = { steam: { r: 0.13, lag: 0.05 }, condensate: { r: 0.085, lag: 0 }, feed: { r: 0.085, lag: 0 }, cooling: { r: 0.2, lag: 0 } } as const;
/** Wider than the pipes themselves, so an arrow's tip still stands clear of a fat pipe. */
export const POWER_FLOW_LINES = [
  flowLine('steam', MAIN_STEAM, PIPES.steam.r, 0.18),
  flowLine('condensate', CONDENSATE, PIPES.condensate.r, 0.06),
  flowLine('feed', FEEDWATER, PIPES.feed.r, 0.06),
  flowLine('cold', COLD_WATER, PIPES.cooling.r, 0.14),
  flowLine('warm', WARM_WATER, PIPES.cooling.r, 0.14),
];

// ---------------------------------------------------------------- the city

/** Along the far bank, in the order of `DISTRICTS`: stadium, harbour, market, hillside, old town, hospital. */
export const CITY_PLOTS: ReadonlyArray<{ x0: number; x1: number; low: number; high: number; count: number; hill: number }> = [
  { x0: 4, x1: 13, low: 1.6, high: 5.2, count: 30, hill: 0 },
  { x0: -35, x1: -23.5, low: 2, high: 7.5, count: 40, hill: 0 },
  { x0: -12.5, x1: -3.6, low: 4, high: 12.5, count: 46, hill: 0 },
  { x0: 13.5, x1: 36, low: 0.9, high: 2.6, count: 74, hill: 4.2 },
  { x0: -23, x1: -13, low: 1.3, high: 3.8, count: 52, hill: 0 },
  { x0: -3, x1: 3.5, low: 2.5, high: 8.5, count: 28, hill: 0 },
];
export const CITY_DEPTH = { z0: -27.2, z1: -43 } as const;

// ---------------------------------------------------------------- machines and views

export const POWER_MACHINES = ['boiler', 'turbine', 'generator', 'condenser', 'tower', 'feedpump', 'transformer', 'city'] as const;
export type PowerMachineId = (typeof POWER_MACHINES)[number];
export const isPowerMachine = (id: string | null | undefined): id is PowerMachineId => (POWER_MACHINES as readonly string[]).includes(id ?? '');

export const POWER_VIEWS: CameraPreset[] = [
  { id: 'overview', label: 'Whole station', position: [4.4, 8.3, 23], target: [0.5, 3.3, -3.5], fov: 38 },
  { id: 'boiler', label: 'Boiler', position: [-5.6, 4.4, 10.4], target: [-7.7, 2.9, 0], fov: 38, portraitSwing: false },
  { id: 'turbine', label: 'Turbine', position: [0.7, 5.2, 7.2], target: [0.35, 3.25, 0.9], fov: 38, portraitSwing: false },
  { id: 'generator', label: 'Generator', position: [6.2, 4.9, 6.2], target: [4.1, 3.2, 0.9], fov: 38, portraitSwing: false },
  { id: 'condenser', label: 'Condenser', position: [2.7, 2.1, 7.4], target: [1.85, 1.25, 1], fov: 36, portraitSwing: false },
  { id: 'tower', label: 'Cooling tower', position: [8.6, 5.6, 16.5], target: [10.6, 5.1, -3.3], fov: 40, portraitSwing: false },
  { id: 'feedpump', label: 'Feed pump', position: [-1.6, 1.9, 6.4], target: [-2.75, 0.85, 2.9], fov: 36, portraitSwing: false },
  { id: 'transformer', label: 'Power lines', position: [8.2, 4.6, 2.6], target: [2.6, 3.0, -7.5], fov: 42, portraitSwing: false },
  { id: 'city', label: 'City', position: [0.5, 5.6, -4.8], target: [-2.4, 3.6, -30], fov: 46, portraitSwing: false },
];
/** The game looks over the station at the city, a little closer in. */
export const GAME_VIEW: CameraPreset = { id: 'game', label: 'Evening', position: [2.6, 8.0, 18.2], target: [-0.9, 3.2, -9], fov: 42 };
/** Tall screens cannot hold the whole station, so they frame what the player works with: the fire, the turbine and the city. */
export const TALL_VIEWS: CameraPreset[] = [
  { ...POWER_VIEWS[0], position: [-2.2, 7.6, 15.2], target: [-4.1, 3.5, -5], fov: 46, portraitSwing: false },
  { ...GAME_VIEW, position: [-2.0, 7.4, 13.4], target: [-4.2, 3.7, -7], fov: 48, portraitSwing: false },
];
/** Looking inside: the bottom of the tower, where water falls through rising air. */
export const INSIDE_VIEWS: CameraPreset[] = [
  { id: 'tower-inside', label: 'Inside the tower', position: [9.7, 2.6, 4.6], target: [11, 1.9, -3], fov: 36, portraitSwing: false },
  { id: 'turbine-inside', label: 'Along the blades', position: [2.1, 4.3, 3.9], target: [0.3, 3.35, 0.9], fov: 36, portraitSwing: false },
  { id: 'generator-inside', label: 'Inside the generator', position: [4.7, 4.3, 3.7], target: [4.0, 3.35, 0.9], fov: 36, portraitSwing: false },
];
