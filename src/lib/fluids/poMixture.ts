/**
 * Propylene oxide, methanol, water and propylene glycol, as the PG plant's machines already describe them:
 * phase split, heat capacity and heat of boiling from the V-102 drum (src/lib/flash/thermo.ts), liquid
 * density and viscosity from the R-100 reactor (src/lib/cstr/properties.ts). Nothing new is fitted here.
 */
import { getReactionMixtureProperties } from '@/lib/cstr/properties';
import { solveBeta } from '@/lib/flash/solver';
import {
  bubbleTempC, dewTempC, FLASH_SPECIES, fractions, kValue, latentKJkmol, mapVec, mixMw, SPECIES_DATA, type SpeciesVec, vapourDensity,
} from '@/lib/flash/thermo';
import { type Amounts, bisectRising, type Fluid, type FluidState, OutOfRangeError, requireInRange } from './types';

const KEYS = { po: 'PO', meoh: 'CH3OH', h2o: 'H2O', pg: 'PG' } as const;

export function toFlashVec(n: Amounts): SpeciesVec {
  return mapVec((sp) => n[KEYS[sp]] ?? 0);
}

export function fromFlashVec(v: SpeciesVec): Record<string, number> {
  return { PO: v.po, CH3OH: v.meoh, H2O: v.h2o, PG: v.pg };
}

/**
 * How far the oxide has turned into glycol, read from the mixture itself. The reactor's density, heat
 * capacity and viscosity are fitted to this.
 */
export function conversionOf(n: Amounts): number {
  const po = n.PO ?? 0;
  const pg = n.PG ?? 0;
  return po + pg > 0 ? pg / (po + pg) : 0;
}

function state(z: SpeciesVec, conversion: number, tempC: number, pressureBar: number): FluidState {
  const k = mapVec((sp) => kValue(sp, tempC, pressureBar));
  const beta = solveBeta(z, k);
  const x = mapVec((sp) => z[sp] / (1 + beta * (k[sp] - 1)));
  const y = mapVec((sp) => k[sp] * x[sp]);
  const mw = mixMw(z);
  let cp = 0;
  let latent = 0;
  for (const sp of FLASH_SPECIES) {
    cp += z[sp] * SPECIES_DATA[sp].cpLKJkmolK;
    latent += beta * y[sp] * latentKJkmol(sp, tempC);
  }
  const liquid = getReactionMixtureProperties(tempC, conversion);
  const vapourMass = beta > 0 ? (beta * mixMw(y)) / mw : 0;
  const volume = (1 - vapourMass) / liquid.rhoKgM3 + (beta > 0 ? vapourMass / vapourDensity(y, tempC, pressureBar) : 0);
  return {
    tempC, pressureBar,
    phase: beta <= 0 ? 'liquid' : beta >= 1 ? 'vapour' : 'two-phase',
    vapourFrac: beta,
    hKJkg: (cp * (tempC - 20) + latent) / mw,
    sKJkgK: null,
    rhoKgM3: 1 / volume,
    cpKJkgK: beta > 0 && beta < 1 ? null : cp / mw,
    muPaS: beta > 0 ? null : liquid.muPaS,
  };
}

export const PO_MIXTURE: Fluid = {
  id: 'po-hydrolysis',
  name: 'Propylene oxide, methanol, water and glycol',
  species: {
    PO: { name: SPECIES_DATA.po.label, mw: SPECIES_DATA.po.mw },
    CH3OH: { name: SPECIES_DATA.meoh.label, mw: SPECIES_DATA.meoh.mw },
    H2O: { name: SPECIES_DATA.h2o.label, mw: SPECIES_DATA.h2o.mw },
    PG: { name: SPECIES_DATA.pg.label, mw: SPECIES_DATA.pg.mw },
  },
  zero: 'the unmixed liquids at 20 °C, without heats of formation: a reactor must state the heat it releases',
  range: {
    tempC: [0, 180],
    pressureBar: [0.05, 6],
    note: 'Teaching grade. Constant activity coefficients suit a water-rich mixture and make nearly pure methanol or oxide boil a few degrees too early.',
  },
  sources: [
    'Antoine constants and Watson heats of boiling, src/lib/flash/thermo.ts',
    'Reaction mixture density and viscosity, src/lib/cstr/properties.ts',
  ],
  at(n, tempC, pressureBar) {
    requireInRange(PO_MIXTURE, n, tempC, pressureBar);
    return state(fractions(toFlashVec(n)), conversionOf(n), tempC, pressureBar);
  },
  atEnthalpy(n, hKJkg, pressureBar) {
    requireInRange(PO_MIXTURE, n, null, pressureBar);
    const z = fractions(toFlashVec(n));
    const x = conversionOf(n);
    const [lo, hi] = PO_MIXTURE.range.tempC;
    if (!(hKJkg >= state(z, x, lo, pressureBar).hKJkg && hKJkg <= state(z, x, hi, pressureBar).hKJkg)) {
      throw new OutOfRangeError(`${PO_MIXTURE.name} has no ${hKJkg.toFixed(1)} kJ/kg between ${lo} and ${hi} °C at ${pressureBar} bar.`);
    }
    return state(z, x, bisectRising((t) => state(z, x, t, pressureBar).hKJkg - hKJkg, lo, hi), pressureBar);
  },
  bubbleTempC(n, pressureBar) {
    requireInRange(PO_MIXTURE, n, null, pressureBar);
    return bubbleTempC(fractions(toFlashVec(n)), pressureBar);
  },
  dewTempC(n, pressureBar) {
    requireInRange(PO_MIXTURE, n, null, pressureBar);
    return dewTempC(fractions(toFlashVec(n)), pressureBar);
  },
};
