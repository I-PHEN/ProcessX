/**
 * Liquid water properties for the P-100 feed (the dilute aqueous feed behaves as water for
 * hydraulics). Correlations:
 *  - density: Kell / Tanaka-style fit to IAPWS-95 at 1 atm (±0.05 kg/m³, 0–100 °C)
 *  - viscosity: Vogel equation (A = 2.414e-5 Pa·s, B = 247.8 K, C = 140 K), ±1 % 0–100 °C
 *  - vapour pressure: Antoine constants for water (NIST / Dortmund), two ranges
 */

export interface PumpFluidProps {
  rhoKgM3: number;
  muPaS: number;
  cpJKgK: number;
  vapourPressureKPa: number;
}

const MMHG_TO_KPA = 0.133322368;

/** Antoine constants for water, log10(P / mmHg) = A - B / (C + T/°C). */
const ANTOINE_LOW = { A: 8.07131, B: 1730.63, C: 233.426 }; // 1–100 °C
const ANTOINE_HIGH = { A: 8.14019, B: 1810.94, C: 244.485 }; // 99–374 °C

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function waterVapourPressureKPa(tempC: number): number {
  const k = tempC <= 100 ? ANTOINE_LOW : ANTOINE_HIGH;
  return Math.pow(10, k.A - k.B / (k.C + tempC)) * MMHG_TO_KPA;
}

/** Boiling temperature of water at an absolute pressure (°C). */
export function waterSaturationTempC(pressureKPa: number): number {
  const mmHg = Math.max(1, pressureKPa) / MMHG_TO_KPA;
  const low = ANTOINE_LOW.B / (ANTOINE_LOW.A - Math.log10(mmHg)) - ANTOINE_LOW.C;
  if (low <= 100) return low;
  return ANTOINE_HIGH.B / (ANTOINE_HIGH.A - Math.log10(mmHg)) - ANTOINE_HIGH.C;
}

export function getPumpFluidProps(tempC: number): PumpFluidProps {
  const T = clamp(tempC, 1, 99);
  // Thiesen-type density fit to IAPWS-95 at 1 atm.
  const rhoKgM3 =
    1000 * (1 - ((T + 288.9414) / (508929.2 * (T + 68.12963))) * (T - 3.9863) * (T - 3.9863));
  const muPaS = 2.414e-5 * Math.pow(10, 247.8 / (T + 273.15 - 140));
  const cpJKgK = 4217.4 - 3.720283 * T + 0.1412855 * T * T - 2.654387e-3 * T ** 3 + 2.093236e-5 * T ** 4;
  return { rhoKgM3, muPaS, cpJKgK, vapourPressureKPa: waterVapourPressureKPa(T) };
}
