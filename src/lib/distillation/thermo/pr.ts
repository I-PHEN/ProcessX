import { N_SP, RG, SP, SPECIES } from './species';

/**
 * Peng–Robinson (1976) equation of state with quadratic van der Waals
 * mixing rules (k_ij = 0 — no binary interaction parameters; acceptable
 * teaching-grade assumption for NH3–H2–N2–CH4–Ar at 253 K/14.5 MPa,
 * documented limitation. Research C2: cubic EOS is the right tool here;
 * CoolProp/Cantera cannot do this flash.)
 */

function kappa(omega: number): number {
  return 0.37464 + 1.54226 * omega - 0.26992 * omega * omega;
}

const bArr = new Float64Array(N_SP);
const sqrtAc = new Float64Array(N_SP);
const kappaArr = new Float64Array(N_SP);
const invSqrtTc = new Float64Array(N_SP);
const sqABuf = new Float64Array(N_SP);

for (let i = 0; i < N_SP; i++) {
  const sp = SP[SPECIES[i]];
  bArr[i] = 0.0778 * (RG * sp.tc) / sp.pc;
  sqrtAc[i] = Math.sqrt(0.45724 * (RG * RG * sp.tc * sp.tc) / sp.pc);
  kappaArr[i] = kappa(sp.omega);
  invSqrtTc[i] = 1 / Math.sqrt(sp.tc);
}

/**
 * Allocation-free cubic root of Z³ − (1−B)Z² + (A−3B²−2B)Z − (AB−B²−B³) = 0.
 * Returns the vapor-like (largest) or liquid-like (smallest) real root.
 */
function cubicRoot(A: number, B: number, phase: 'vapor' | 'liquid'): number {
  const c2 = -(1 - B);
  const c1 = A - 3 * B * B - 2 * B;
  const c0 = -(A * B - B * B - B * B * B);
  // depress: Z = x − c2/3
  const p = c1 - (c2 * c2) / 3;
  const q = (2 * c2 * c2 * c2) / 27 - (c2 * c1) / 3 + c0;
  const shift = -c2 / 3;
  const disc = (q * q) / 4 + (p * p * p) / 27;
  if (disc > 1e-14) {
    const sq = Math.sqrt(disc);
    const u = Math.cbrt(-q / 2 + sq);
    const v = Math.cbrt(-q / 2 - sq);
    return u + v + shift;
  }
  const r = Math.sqrt(Math.max(0, -(p * p * p) / 27));
  const phi = Math.acos(Math.max(-1, Math.min(1, -q / (2 * r))));
  const m = 2 * Math.sqrt(Math.max(0, -p / 3));
  const r0 = m * Math.cos(phi / 3) + shift;
  const r1 = m * Math.cos((phi + 2 * Math.PI) / 3) + shift;
  const r2 = m * Math.cos((phi + 4 * Math.PI) / 3) + shift;
  return phase === 'vapor' ? Math.max(r0, r1, r2) : Math.min(r0, r1, r2);
}

export interface PrMixture {
  Z: number;
  /** ln φ_i */
  lnPhi: number[];
}

/**
 * Fugacity coefficients of every species in a mixture at (y, T, P) in O(N).
 * Z selection: largest root (vapor-like) by default; pass 'liquid' for smallest.
 */
export function prFugacity(y: number[], T: number, P: number, phase: 'vapor' | 'liquid' = 'vapor'): PrMixture {
  const sqrtT = Math.sqrt(T);
  let S = 0;
  let bMix = 0;
  for (let i = 0; i < N_SP; i++) {
    const s = Math.abs(sqrtAc[i] * (1 + kappaArr[i] * (1 - sqrtT * invSqrtTc[i])));
    sqABuf[i] = s;
    const yi = y[i];
    if (yi !== 0) {
      bMix += yi * bArr[i];
      S += yi * s;
    }
  }
  const aMix = S * S;
  const A = (aMix * P) / (RG * RG * T * T);
  const B = (bMix * P) / (RG * T);
  const Z = cubicRoot(A, B, phase);

  const lnPhi: number[] = new Array(N_SP);
  const sqrt2 = Math.SQRT2;
  const logZB = Math.log(Math.max(Z - B, 1e-12)); // ln(Z − B)
  const AbyB = A / (2 * sqrt2 * B);
  const logTerm = Math.log(Math.max((Z + (1 + sqrt2) * B) / Math.max(Z + (1 - sqrt2) * B, 1e-12), 1e-300));
  const invBMix = bMix > 0 ? 1 / bMix : 0;
  const twoOverS = S > 0 ? 2 / S : 0;
  for (let i = 0; i < N_SP; i++) {
    const biOverB = bArr[i] * invBMix;
    const bracket = sqABuf[i] * twoOverS - biOverB;
    lnPhi[i] = biOverB * (Z - 1) - logZB - AbyB * bracket * logTerm;
  }
  return { Z, lnPhi };
}

/**
 * Allocation-free binary Peng–Robinson fugacity coefficients for (iL, iH).
 * Evaluates only the two active species at mole fractions [xL, 1 − xL].
 */
export function prFugacityBinary(
  iL: number,
  iH: number,
  xL: number,
  T: number,
  P: number,
  phase: 'vapor' | 'liquid',
): [number, number] {
  const xH = 1 - xL;
  const sqrtT = Math.sqrt(T);
  const sL = Math.abs(sqrtAc[iL] * (1 + kappaArr[iL] * (1 - sqrtT * invSqrtTc[iL])));
  const sH = Math.abs(sqrtAc[iH] * (1 + kappaArr[iH] * (1 - sqrtT * invSqrtTc[iH])));
  const S = xL * sL + xH * sH;
  const bL = bArr[iL];
  const bH = bArr[iH];
  const bMix = xL * bL + xH * bH;

  const A = (S * S * P) / (RG * RG * T * T);
  const B = (bMix * P) / (RG * T);
  const Z = cubicRoot(A, B, phase);

  const sqrt2 = Math.SQRT2;
  const logZB = Math.log(Math.max(Z - B, 1e-12));
  const AbyB = A / (2 * sqrt2 * B);
  const logTerm = Math.log(Math.max((Z + (1 + sqrt2) * B) / Math.max(Z + (1 - sqrt2) * B, 1e-12), 1e-300));
  const invBMix = bMix > 0 ? 1 / bMix : 0;
  const twoOverS = S > 0 ? 2 / S : 0;

  const biL = bL * invBMix;
  const biH = bH * invBMix;
  const lnPhiL = biL * (Z - 1) - logZB - AbyB * (sL * twoOverS - biL) * logTerm;
  const lnPhiH = biH * (Z - 1) - logZB - AbyB * (sH * twoOverS - biH) * logTerm;
  return [lnPhiL, lnPhiH];
}

/** Compressibility factor of a mixture (vapor root) — for compressor work */
export function prZ(y: number[], T: number, P: number): number {
  return prFugacity(y, T, P, 'vapor').Z;
}

/**
 * Allocation-free binary Peng–Robinson compressibility factor for (iL, iH).
 */
export function prZBinary(
  iL: number,
  iH: number,
  xL: number,
  T: number,
  P: number,
  phase: 'vapor' | 'liquid' = 'vapor',
): number {
  const xH = 1 - xL;
  const sqrtT = Math.sqrt(T);
  const sL = Math.abs(sqrtAc[iL] * (1 + kappaArr[iL] * (1 - sqrtT * invSqrtTc[iL])));
  const sH = Math.abs(sqrtAc[iH] * (1 + kappaArr[iH] * (1 - sqrtT * invSqrtTc[iH])));
  const S = xL * sL + xH * sH;
  const bMix = xL * bArr[iL] + xH * bArr[iH];

  const A = (S * S * P) / (RG * RG * T * T);
  const B = (bMix * P) / (RG * T);
  return cubicRoot(A, B, phase);
}

/**
 * PR residual (departure) enthalpy of a mixture, J/mol (O(N)).
 * H^R = RT(Z−1) + [T·∂a/∂T − a]/(2√2·b) · ln[(Z+(1+√2)B)/(Z+(1−√2)B)]
 * Captures latent heat across phase changes (condenser duty).
 */
export function prEnthalpyDep(y: number[], T: number, P: number, phase: 'vapor' | 'liquid'): number {
  const N = y.length;
  const sqrtT = Math.sqrt(T);
  const twoSqrtT = 2 * sqrtT;
  let S = 0;
  let dSdT = 0;
  let bMix = 0;
  for (let i = 0; i < N; i++) {
    const yi = y[i];
    if (yi === 0) continue;
    const raw = sqrtAc[i] * (1 + kappaArr[i] * (1 - sqrtT * invSqrtTc[i]));
    const dRaw = (-sqrtAc[i] * kappaArr[i] * invSqrtTc[i]) / twoSqrtT;
    const sign = raw >= 0 ? 1 : -1;
    S += yi * sign * raw;
    dSdT += yi * sign * dRaw;
    bMix += yi * bArr[i];
  }
  const aMix = S * S;
  const dAdT = 2 * S * dSdT;
  const Aa = (aMix * P) / (RG * RG * T * T);
  const Bb = (bMix * P) / (RG * T);
  const Z = cubicRoot(Aa, Bb, phase);
  const logArg = (Z + (1 + Math.SQRT2) * Bb) / Math.max(Z + (1 - Math.SQRT2) * Bb, 1e-12);
  const term = (T * dAdT - aMix) / (2 * Math.SQRT2 * bMix);
  return RG * T * (Z - 1) + term * Math.log(Math.max(logArg, 1e-300));
}
