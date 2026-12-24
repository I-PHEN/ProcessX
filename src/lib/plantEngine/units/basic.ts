/**
 * Plain machines that work on any fluid the library can expand and boil: enough to close a steam cycle and
 * join pipes. Each is a balance and an efficiency, not a lab. The turbine lab will bring its own under the
 * same contract. Pure TypeScript.
 */
import { getFluid } from '@/lib/fluids/registry';
import type { FluidState } from '@/lib/fluids/types';
import { emptied, massKgH, scaled, specificH, type Stream, streamOf } from '../stream';
import { type UnitModel, UnitRefusal, type UnitWarning } from '../unit';

const pipe = (id: string, label: string, direction: 'in' | 'out') => ({ id, label, kind: 'material', direction, nominalUnit: 'kg/h' }) as const;
const power = (id: string, label: string, kind: 'thermal' | 'shaft' | 'electrical', direction: 'in' | 'out') => ({ id, label, kind, direction, nominalUnit: 'kW' }) as const;

function flowing(s: Stream, what: string): number {
  const m = massKgH(s);
  if (!(m > 0)) throw new UnitRefusal(`no flow at the ${what}.`);
  return m;
}
const gain = (from: Stream, to: Stream) => to.enthalpyKW - from.enthalpyKW;
const share = (pct: number, what: string) => {
  if (!(pct > 0 && pct <= 100)) throw new UnitRefusal(`${what} must be above 0 and at most 100 %, not ${pct}.`);
  return pct / 100;
};

/** The state after a perfect, frictionless change of pressure. */
function isentropic(s: Stream, toBar: number): FluidState {
  const fluid = getFluid(s.fluid);
  const sKJ = fluid.atEnthalpy(s.kmolH, specificH(s), s.pressureBar).sKJkgK;
  if (sKJ === null || !fluid.atEntropy) throw new UnitRefusal(`${fluid.name} has no entropy in the fluid library, so its expansion cannot be worked out.`);
  return fluid.atEntropy(s.kmolH, sKJ, toBar);
}

export const STEAM_GENERATOR: UnitModel<{ steamTempC: number | null }, { heatKJkg: number }> = {
  slug: 'steam-generator',
  name: 'Steam generator',
  ports: [pipe('water_in', 'Feedwater', 'in'), pipe('steam_out', 'Steam', 'out'), power('heat_in', 'Heat from the fire', 'thermal', 'in')],
  /** Null: saturated steam, straight from the drum. */
  baseline: { steamTempC: null },
  solve({ in: { water_in: w }, controls }) {
    const m = flowing(w, 'feedwater inlet');
    const fluid = getFluid(w.fluid);
    if (!fluid.atBoiling) throw new UnitRefusal(`${fluid.name} has no boiling line in the fluid library.`);
    const drum = fluid.atBoiling(w.kmolH, w.pressureBar, 1);
    if (controls.steamTempC !== null && controls.steamTempC < drum.tempC) {
      throw new UnitRefusal(`steam at ${w.pressureBar.toFixed(1)} bar cannot be colder than ${drum.tempC.toFixed(1)} °C, and ${controls.steamTempC} °C was asked for.`);
    }
    const steam = streamOf(w.fluid, w.kmolH, controls.steamTempC === null ? drum : fluid.at(w.kmolH, controls.steamTempC, w.pressureBar));
    const heat = gain(w, steam);
    return { out: { steam_out: steam }, energyKW: { heat_in: heat }, warnings: [], result: { heatKJkg: (3600 * heat) / m } };
  },
};

export const TURBINE: UnitModel<{ exhaustBar: number; isentropicPct: number }, { workKJkg: number; exhaustDryPct: number }> = {
  slug: 'turbine',
  name: 'Turbine (one expansion)',
  ports: [pipe('steam_in', 'Steam', 'in'), pipe('exhaust_out', 'Exhaust', 'out'), power('shaft', 'Shaft', 'shaft', 'out')],
  baseline: { exhaustBar: 0.08, isentropicPct: 85 },
  solve({ in: { steam_in: s }, controls }) {
    flowing(s, 'steam inlet');
    const eff = share(controls.isentropicPct, 'efficiency');
    if (!(controls.exhaustBar < s.pressureBar)) throw new UnitRefusal(`the exhaust at ${controls.exhaustBar} bar is not below the steam at ${s.pressureBar} bar, so nothing pushes it round.`);
    const h = specificH(s);
    const work = eff * (h - isentropic(s, controls.exhaustBar).hKJkg);
    const exhaust = streamOf(s.fluid, s.kmolH, getFluid(s.fluid).atEnthalpy(s.kmolH, h - work, controls.exhaustBar));
    const warnings: UnitWarning[] = [];
    if (exhaust.vapourFrac < 0.88) {
      warnings.push({ code: 'WET_EXHAUST', severity: 'warning', message: `The exhaust is ${(100 * (1 - exhaust.vapourFrac)).toFixed(0)} % water. Above about 12 % the droplets wear the last blades.` });
    }
    return { out: { exhaust_out: exhaust }, energyKW: { shaft: gain(s, exhaust) }, warnings, result: { workKJkg: work, exhaustDryPct: 100 * exhaust.vapourFrac } };
  },
};

export const CONDENSER: UnitModel<Record<string, never>, { heatKJkg: number }> = {
  slug: 'condenser',
  name: 'Condenser',
  ports: [pipe('steam_in', 'Exhaust steam', 'in'), pipe('water_out', 'Condensate', 'out'), power('cooling', 'Heat to the cooling water', 'thermal', 'out')],
  baseline: {},
  solve({ in: { steam_in: s } }) {
    const m = flowing(s, 'steam inlet');
    const fluid = getFluid(s.fluid);
    if (!fluid.atBoiling) throw new UnitRefusal(`${fluid.name} has no boiling line in the fluid library.`);
    const water = streamOf(s.fluid, s.kmolH, fluid.atBoiling(s.kmolH, s.pressureBar, 0));
    const heat = gain(s, water);
    if (heat > 0) throw new UnitRefusal('what arrives is already colder than boiling water, so there is nothing to condense.');
    return { out: { water_out: water }, energyKW: { cooling: heat }, warnings: [], result: { heatKJkg: (-3600 * heat) / m } };
  },
};

export const FEED_PUMP: UnitModel<{ dischargeBar: number; isentropicPct: number }, { workKJkg: number }> = {
  slug: 'feed-pump',
  name: 'Feed pump',
  ports: [pipe('water_in', 'Suction', 'in'), pipe('water_out', 'Discharge', 'out'), power('shaft', 'Shaft', 'shaft', 'in')],
  baseline: { dischargeBar: 80, isentropicPct: 80 },
  solve({ in: { water_in: w }, controls }) {
    const m = flowing(w, 'suction');
    const eff = share(controls.isentropicPct, 'efficiency');
    if (w.vapourFrac > 1e-6) throw new UnitRefusal(`${(100 * w.vapourFrac).toFixed(1)} % of what reaches the suction is vapour. A pump needs liquid.`);
    if (!(controls.dischargeBar >= w.pressureBar)) throw new UnitRefusal(`it is asked for ${controls.dischargeBar} bar and already receives ${w.pressureBar} bar.`);
    const h = specificH(w);
    const work = (isentropic(w, controls.dischargeBar).hKJkg - h) / eff;
    const out = streamOf(w.fluid, w.kmolH, getFluid(w.fluid).atEnthalpy(w.kmolH, h + work, controls.dischargeBar));
    return { out: { water_out: out }, energyKW: { shaft: gain(w, out) }, warnings: [], result: { workKJkg: (3600 * gain(w, out)) / m } };
  },
};

export const GENERATOR: UnitModel<{ efficiencyPct: number }, { electricKW: number }> = {
  slug: 'generator',
  name: 'Generator',
  ports: [power('shaft', 'Shaft', 'shaft', 'in'), power('electricity', 'Electricity', 'electrical', 'out'), power('losses', 'Heat lost', 'thermal', 'out')],
  baseline: { efficiencyPct: 98 },
  solve({ energyInKW, controls }) {
    const shaft = energyInKW.shaft;
    if (shaft === undefined) throw new UnitRefusal('nothing turns its shaft.');
    const electricKW = shaft * share(controls.efficiencyPct, 'efficiency');
    return { out: {}, energyKW: { shaft, electricity: -electricKW, losses: electricKW - shaft }, warnings: [], result: { electricKW } };
  },
};

export const MIXER: UnitModel<Record<string, never>, null> = {
  slug: 'mixer',
  name: 'Mixer',
  ports: [pipe('in_a', 'First inlet', 'in'), pipe('in_b', 'Second inlet', 'in'), pipe('out', 'Mixed', 'out')],
  baseline: {},
  solve({ in: { in_a: a, in_b: b } }) {
    if (a.fluid !== b.fluid) throw new UnitRefusal(`${a.fluid} and ${b.fluid} meet here, and the library has no model of the two together.`);
    const ma = massKgH(a);
    const mb = massKgH(b);
    const done = (out: Stream) => ({ out: { out }, energyKW: {}, warnings: [], result: null });
    if (!(mb > 0)) return done(a);
    if (!(ma > 0)) return done(b);
    const kmolH: Record<string, number> = { ...a.kmolH };
    for (const id of Object.keys(b.kmolH)) kmolH[id] = (kmolH[id] ?? 0) + b.kmolH[id];
    const enthalpyKW = a.enthalpyKW + b.enthalpyKW;
    // Both arrive at the lower of the two pressures; the other is throttled on the way in.
    const state = getFluid(a.fluid).atEnthalpy(kmolH, (3600 * enthalpyKW) / (ma + mb), Math.min(a.pressureBar, b.pressureBar));
    return done({ ...streamOf(a.fluid, kmolH, state), enthalpyKW });
  },
};

export const SPLITTER: UnitModel<{ toAPct: number }, null> = {
  slug: 'splitter',
  name: 'Splitter',
  ports: [pipe('in', 'Inlet', 'in'), pipe('out_a', 'First outlet', 'out'), pipe('out_b', 'Second outlet', 'out')],
  baseline: { toAPct: 50 },
  solve({ in: { in: s }, controls }) {
    if (!(controls.toAPct >= 0 && controls.toAPct <= 100)) throw new UnitRefusal(`a share of ${controls.toAPct} % cannot be sent anywhere.`);
    const part = (x: number): Stream => (x > 0 ? { ...s, kmolH: scaled(s.kmolH, x), enthalpyKW: s.enthalpyKW * x } : emptied(s));
    const a = controls.toAPct / 100;
    return { out: { out_a: part(a), out_b: part(1 - a) }, energyKW: {}, warnings: [], result: null };
  },
};
