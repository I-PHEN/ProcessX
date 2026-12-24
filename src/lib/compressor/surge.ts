/**
 * What happens when no steady flow exists. Greitzer's lumped model (1976): the gas in the duct is a
 * plug with mass, the volume up to the check valve is a spring, and the wheels push along their curve.
 *
 *   dm/dt = (A/L) (p_wheels(m) - p)        dp/dt = (c²/V) (m - m_out(p))
 *
 * It gives the rate of the beat, how far the gas turns back and how far the pressure swings. It says
 * nothing about what breaks, and it takes the wheel speed and the suction as steady.
 */
export interface SurgeDuct {
  areaM2: number;
  lengthM: number;
  plenumM3: number;
  /** Speed of sound in the plenum, m/s. */
  sound: number;
  tipMs: number;
}

export interface SurgeCycle {
  periodS: number;
  hz: number;
  /** The duct's own ringing note, and Greitzer's B: above about 0.8 the whole flow surges. */
  helmholtzHz: number;
  greitzerB: number;
  minTph: number;
  maxTph: number;
  minBar: number;
  maxBar: number;
  /** Mean flow through the wheels, and mean of its size whichever way it goes (kg/s). */
  meanKgS: number;
  meanAbsKgS: number;
  /** What left the plenum for the pipeline and the recycle, on average. */
  meanOutKgS: number;
  meanBar: number;
  /** Gas that comes back, over gas that went forward. */
  returned: number;
  /** One whole beat, for the 3D and the chart: flow over the largest flow (-1..1) and pressure 0..1. */
  flow: number[];
  pressure: number[];
}

export const TRACE_N = 48;

/** `push(m)` is discharge pressure (bar) at mass flow m; `out(p)` is what leaves the plenum (kg/s). */
export function surgeCycle(duct: SurgeDuct, push: (kgS: number) => number, out: (bar: number) => number, start: { kgS: number; bar: number }, refine = 1): SurgeCycle | null {
  const omega = duct.sound * Math.sqrt(duct.areaM2 / (duct.plenumM3 * duct.lengthM));
  const inertia = (1e5 * duct.areaM2) / duct.lengthM;
  const spring = (duct.sound * duct.sound) / duct.plenumM3 / 1e5;
  // Small against the ringing of the duct, and against the steep ends of the curve.
  const dt = Math.min(1 / (omega * 24), 0.0012) / refine;
  let m = start.kgS;
  let p = start.bar;
  const dm = (mm: number, pp: number) => inertia * (push(mm) - pp);
  const dp = (mm: number, pp: number) => spring * (mm - out(pp));
  const step = () => {
    const [a1, b1] = [dm(m, p), dp(m, p)];
    const [a2, b2] = [dm(m + (dt / 2) * a1, p + (dt / 2) * b1), dp(m + (dt / 2) * a1, p + (dt / 2) * b1)];
    const [a3, b3] = [dm(m + (dt / 2) * a2, p + (dt / 2) * b2), dp(m + (dt / 2) * a2, p + (dt / 2) * b2)];
    const [a4, b4] = [dm(m + dt * a3, p + dt * b3), dp(m + dt * a3, p + dt * b3)];
    m += (dt / 6) * (a1 + 2 * a2 + 2 * a3 + a4);
    p += (dt / 6) * (b1 + 2 * b2 + 2 * b3 + b4);
  };
  const mark = start.kgS / 2;
  const limit = Math.round(14 / dt);
  /** Forward again after having gone back: one beat has passed. */
  const beat = (each?: () => void): number | null => {
    let below = false;
    for (let i = 1; i <= limit; i++) {
      const was = m;
      step();
      each?.();
      if (m < mark * 0.5) below = true;
      if (below && was < mark && m >= mark) return i * dt;
    }
    return null;
  };
  // Let the start wear off, then measure one beat.
  for (let i = 0; i < 3; i++) if (beat() === null) return null;
  const ms: number[] = [];
  const ps: number[] = [];
  const periodS = beat(() => {
    ms.push(m);
    ps.push(p);
  });
  if (periodS === null) return null;
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const forward = mean(ms.map((x) => Math.max(0, x)));
  const back = mean(ms.map((x) => Math.max(0, -x)));
  const [minM, maxM, minP, maxP] = [Math.min(...ms), Math.max(...ms), Math.min(...ps), Math.max(...ps)];
  const at = (k: number) => Math.min(ms.length - 1, Math.round((k * ms.length) / TRACE_N));
  return {
    periodS,
    hz: 1 / periodS,
    helmholtzHz: omega / (2 * Math.PI),
    greitzerB: duct.tipMs / (2 * omega * duct.lengthM),
    minTph: minM * 3.6,
    maxTph: maxM * 3.6,
    minBar: minP,
    maxBar: maxP,
    meanKgS: forward - back,
    meanAbsKgS: forward + back,
    meanOutKgS: mean(ps.map(out)),
    meanBar: mean(ps),
    returned: forward > 0 ? back / forward : 1,
    flow: Array.from({ length: TRACE_N }, (_, k) => ms[at(k)] / Math.max(maxM, -minM)),
    pressure: Array.from({ length: TRACE_N }, (_, k) => (ps[at(k)] - minP) / Math.max(1e-6, maxP - minP)),
  };
}
