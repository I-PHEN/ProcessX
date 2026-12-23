/**
 * Where everything on B-101 sits (metres, Y up). A D-type boiler: the steam drum lies along X straight
 * above the mud drum at the back, the generating bank joins them, and the furnace tubes leave the steam
 * drum, cross the roof, come down the front wall (+Z) and return under the floor to the mud drum.
 * The 3D model, the camera targets and nothing else read these numbers.
 */
import type { V3 } from '@/lib/three/pipingKit';

export const HALF_L = 1.9;
export const STEAM_DRUM = { y: 3.05, z: -0.75, r: 0.55, halfL: 2.0 } as const;
export const MUD_DRUM = { y: 0.75, z: -0.75, r: 0.38, halfL: 2.0 } as const;
/** Furnace box inside the tubes. */
export const FURNACE = { z0: -0.1, z1: 1.35, y0: 0.6, y1: 2.8 } as const;
export const TUBE_R = 0.032;
export const WALL_TUBES = 34;
export const BANK = { rowsZ: 5, colsX: 26, pitchZ: 0.13, r: 0.0255 } as const;
export const CASING = { x: 2.02, y0: 0.32, y1: 3.0, z0: -1.4, z1: 1.52 } as const;
export const BURNER: V3 = [-CASING.x, 1.65, 0.62];
export const FAN: V3 = [-3.45, 0.62, 0.62];
export const STACK: { x: number; z: number; r: number; top: number } = { x: -1.45, z: -1.85, r: 0.3, top: 5.6 };
/** Half the gauge glass, the same as the solver's `glassHalfM`. */
export const GLASS_HALF = 0.25;
export const GLASS: V3 = [-STEAM_DRUM.halfL - 0.3, STEAM_DRUM.y, STEAM_DRUM.z + 0.28];
export const GAUGE: V3 = [-1.45, STEAM_DRUM.y + STEAM_DRUM.r + 0.34, STEAM_DRUM.z];
export const RELIEF: V3 = [-0.5, STEAM_DRUM.y + STEAM_DRUM.r + 0.32, STEAM_DRUM.z];
export const STEAM_NOZZLE: V3 = [0.95, STEAM_DRUM.y + STEAM_DRUM.r + 0.12, STEAM_DRUM.z];

const FX = STEAM_DRUM.halfL + 0.32;
export const STEAM_LINE: ReadonlyArray<V3> = [STEAM_NOZZLE, [0.95, 4.35, -0.75], [3.3, 4.35, -0.75], [3.3, 0.04, -0.75]];
export const FEED_LINE: ReadonlyArray<V3> = [[3.3, 0.04, 0.55], [3.3, 1.35, 0.55], [2.75, 1.35, 0.55], [2.75, 1.35, -0.1], [2.75, 2.85, -0.1], [2.75, 2.85, -0.75], [FX, 2.85, -0.75]];
export const FEED_VALVE: V3 = [3.3, 0.8, 0.55];
export const BLOWDOWN_LINE: ReadonlyArray<V3> = [[FX, MUD_DRUM.y, -0.75], [2.75, MUD_DRUM.y, -0.75], [2.75, 0.04, -0.75]];
export const BLOWDOWN_VALVE: V3 = [2.75, 0.4, -0.75];

/** Travel at full teardown: casing and stack back, then the furnace tubes forward, then drum up and burner out. */
export const TEARDOWN = { casingZ: -2.2, tubesZ: 1.15, drumY: 0.95, burnerX: -0.55 } as const;

/** Centre-line of one furnace tube in the Y-Z plane: [y, z]. */
export const WALL_TUBE_PATH: ReadonlyArray<readonly [number, number]> = [
  [STEAM_DRUM.y - 0.12, STEAM_DRUM.z + STEAM_DRUM.r - 0.03],
  [FURNACE.y1 + 0.03, 0.05],
  [FURNACE.y1, FURNACE.z1 - 0.2],
  [FURNACE.y1 - 0.2, FURNACE.z1],
  [FURNACE.y0 + 0.2, FURNACE.z1],
  [FURNACE.y0, FURNACE.z1 - 0.2],
  [FURNACE.y0 - 0.03, 0.05],
  [MUD_DRUM.y - 0.05, MUD_DRUM.z + MUD_DRUM.r - 0.03],
];
