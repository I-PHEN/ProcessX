/**
 * How hard the wheels push at each flow, in numbers without units: x is flow over design flow at this
 * speed, head is head over design head at this speed squared (the affinity laws).
 *
 * The curve is the Moore-Greitzer cubic (1986). Its top is the surge point; the falling branch to the
 * right is where a compressor runs, and the rest, reverse flow included, is what the surge model needs.
 * One curve serves both, so the map and the surge cycle cannot disagree.
 */

/** The top of the curve, where surge begins: 70 % of design flow. */
export const SURGE_X = 0.7;
/** The valley sits just past zero flow, so a compressor with its valve shut surges too. */
const VALLEY_X = -0.06;
const W = (SURGE_X - VALLEY_X) / 2;
const H = 0.11;
const VALLEY = 0.91;
export const PEAK_EFFICIENCY = 0.825;
/** Mean radius where gas enters the first wheel, and the open area it squeezes through. */
const THROAT_R = 0.1;
const THROAT_M2 = 0.0083;
const GAMMA = 1.27;

/** `q` is flow over the flow at which the throat reaches the speed of sound. */
export function characteristic(x: number, q: number): { head: number; efficiency: number } {
  const u = (x - VALLEY_X) / W - 1;
  const choke = q > 0 ? Math.max(0, 1 - q ** 12) : 1;
  return {
    head: (VALLEY + H * (1 + 1.5 * u - 0.5 * u ** 3)) * choke,
    efficiency: PEAK_EFFICIENCY * (1 - 0.5 * (x - 0.97) ** 2) * choke,
  };
}

/** Stonewall: suction volume flow (m3/s) at which the turning throat chokes (Dixon & Hall, ch. 7). */
export function chokeFlowM3s(sound: number, rpm: number, foulingPct: number): number {
  const mach = (((2 * Math.PI * rpm) / 60) * THROAT_R) / sound;
  const g = GAMMA;
  return THROAT_M2 * (1 - 0.06 * (foulingPct / 100)) * sound * ((2 + (g - 1) * mach * mach) / (g + 1)) ** ((g + 1) / (2 * (g - 1)));
}
