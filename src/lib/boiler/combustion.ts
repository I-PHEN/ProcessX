/**
 * Natural gas (as methane) burned in air. Heat capacities: Smith, Van Ness & Abbott, table C.1.
 * Energies are measured from 25 °C with the water still vapour. Pure TypeScript.
 */
const R = 8.314462;
const T0 = 298.15;
/** Cp/R = a + b·T + d/T² (298 to 2000 K). */
const CP = {
  co2: [5.457, 1.045e-3, -1.157e5],
  co: [3.376, 0.557e-3, -0.031e5],
  h2o: [3.47, 1.45e-3, 0.121e5],
  n2: [3.28, 0.593e-3, 0.04e5],
  o2: [3.639, 0.506e-3, -0.227e5],
} as const;
const M = { ch4: 16.043, o2: 31.998, n2: 28.014, co2: 44.01, co: 28.01, h2o: 18.015 };
const N2_PER_O2 = 79.05 / 20.95;
/** Lower heating value of CO, kJ/kmol. */
const CO_KJ_KMOL = 282980;
/** Fuel and air never mix perfectly: spread of the local air ratio about its mean. */
const UNMIXED = 0.03;

export interface Flue {
  nCH4: number;
  /** Oxygen supplied with the air, kmol/s. */
  o2In: number;
  co2: number;
  co: number;
  h2o: number;
  n2: number;
  o2: number;
  airKgS: number;
  fluekgS: number;
  o2DryPct: number;
  coPpm: number;
  /** Fuel energy that leaves unburned as CO, kW. */
  coLossKW: number;
}

function normCdf(x: number): number {
  // Abramowitz & Stegun 26.2.17, error below 7.5e-8.
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const tail =
    (Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI)) *
    t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - tail : tail;
}

/** Share of the carbon that ends as CO: 4 × the average local shortage of air. */
function coShare(excess: number): number {
  const z = excess / UNMIXED;
  const shortage = UNMIXED * Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI) - excess * (1 - normCdf(z));
  return Math.min(1, Math.max(0, 4 * shortage));
}

export function burn(fuelKgS: number, excessAirPct: number): Flue {
  const n = fuelKgS / M.ch4;
  const e = excessAirPct / 100;
  const o2In = 2 * n * (1 + e);
  const x = coShare(e);
  const co = n * x;
  const co2 = n - co;
  const h2o = 2 * n;
  const o2 = Math.max(0, o2In - co2 - co / 2 - h2o / 2);
  const n2 = o2In * N2_PER_O2;
  const dry = co2 + co + n2 + o2;
  return {
    nCH4: n, o2In, co2, co, h2o, n2, o2,
    airKgS: o2In * M.o2 + n2 * M.n2,
    fluekgS: co2 * M.co2 + co * M.co + h2o * M.h2o + n2 * M.n2 + o2 * M.o2,
    o2DryPct: dry > 0 ? (100 * o2) / dry : 0,
    coPpm: dry > 0 ? (1e6 * co) / dry : 0,
    coLossKW: co * CO_KJ_KMOL,
  };
}

function hMolar([a, b, d]: readonly [number, number, number], T: number): number {
  return R * (a * (T - T0) + (b / 2) * (T * T - T0 * T0) - d * (1 / T - 1 / T0));
}

/** Heat carried by the flue gas above 25 °C (no condensation), kW. */
export function flueEnthalpyKW(f: Flue, tempC: number, wetOnly = false): number {
  const T = tempC + 273.15;
  const wet = f.h2o * hMolar(CP.h2o, T);
  if (wetOnly) return wet;
  return wet + f.co2 * hMolar(CP.co2, T) + f.co * hMolar(CP.co, T) + f.n2 * hMolar(CP.n2, T) + f.o2 * hMolar(CP.o2, T);
}
