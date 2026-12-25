/**
 * ST-101, a condensing steam turbine of about 40 MW: the one in the power station, on its own. Steam from IF97, flow by
 * Stodola's ellipse, nine rows with Baumann's penalty for wet steam, the speed of the leaving steam, and what the shaft does
 * when the grid lets go. Pure TypeScript.
 */
import { WATER } from '@/lib/fluids/water';
import type { FluidState } from '@/lib/fluids/types';
import type { TurbineInput, TurbineResult, TurbineRow, TurbineTrip, TurbineWarning } from './schema';

const ONE = { H2O: 1 };

export const ST101 = {
  rows: 9,
  rpm: 3000,
  ratedMVA: 45,
  /** Share of each row's perfect work it keeps, with dry steam and clean blades. */
  rowPct: 85,
  generatorPct: 98,
  /** Bearings, oil pump and windage at full speed, kW. */
  frictionKW: 420,
  /** Last row: tip and root radius, m; mass of one blade and the radius of its middle. */
  tipM: 1.06,
  rootM: 0.41,
  bladeKg: 3.2,
  bladeR: 0.74,
  /** Stored energy of the shaft in seconds of full load: Kundur, table 3.2, 2.5 to 6 for turbo-generators. */
  inertiaS: 5.5,
  tripRpm: 3300,
  vacuumTripBar: 0.25,
  bearingTripC: 110,
  bearingAlarmC: 95,
  wetLimitPct: 12,
  steamLimitC: 540,
} as const;

/** Stodola's constant for the rows, and the governor valve's size next to it: 36.8 kg/s with the valve 80 % open. */
const ROWS_K = (36.8 * Math.sqrt(510 + 273.15)) / Math.sqrt(72 ** 2 - 0.08 ** 2);
const VALVE_K = 2.58 * ROWS_K;
const ANNULUS = Math.PI * (ST101.tipM ** 2 - ST101.rootM ** 2);

interface Path {
  kgS: number;
  inlet: FluidState;
  rows: TurbineRow[];
  out: FluidState;
  workKJkg: number;
  perfectKJkg: number;
  leavingKJkg: number;
  leavingMs: number;
}

function path(i: TurbineInput): Path {
  const main = WATER.at(ONE, i.steamC, i.steamBar);
  const rowsK = ROWS_K * (1 - 0.0022 * i.saltPct);
  const valveK = (VALVE_K * i.valvePct) / 100;
  // Valve and rows in line: the pressure between them is where both pass the same flow.
  const p1 = Math.sqrt((valveK ** 2 * i.steamBar ** 2 + rowsK ** 2 * i.exhaustBar ** 2) / (valveK ** 2 + rowsK ** 2));
  const kgS = (rowsK * Math.sqrt(Math.max(0, p1 ** 2 - i.exhaustBar ** 2))) / Math.sqrt(i.steamC + 273.15);
  // A valve does no work: the steam keeps its heat and loses only pressure.
  const inlet = WATER.atEnthalpy(ONE, main.hKJkg, p1);
  const rows: TurbineRow[] = [];
  let now = inlet;
  let work = 0;
  for (let k = 1; k <= ST101.rows; k++) {
    const bar = p1 * (i.exhaustBar / p1) ** (k / ST101.rows);
    const ideal = now.hKJkg - WATER.atEntropy!(ONE, now.sKJkgK!, bar).hKJkg;
    const wetIn = 1 - now.vapourFrac;
    // Baumann (1921): one per cent of droplets costs about one per cent of the row's work.
    const eff = (ST101.rowPct / 100) * (1 - 0.0016 * i.saltPct) * (1 - wetIn);
    const did = eff * ideal;
    now = WATER.atEnthalpy(ONE, now.hKJkg - did, bar);
    work += did;
    rows.push({ bar, tempC: now.tempC, wetPct: 100 * (1 - now.vapourFrac), m3kg: 1 / now.rhoKgM3, workKJkg: did });
  }
  const leavingMs = Math.min(390, (kgS / now.rhoKgM3) / ANNULUS);
  const leaving = leavingMs ** 2 / 2000;
  return {
    kgS, inlet, rows, out: now, workKJkg: work - leaving, leavingKJkg: leaving, leavingMs,
    perfectKJkg: main.hKJkg - WATER.atEntropy!(ONE, main.sKJkgK!, i.exhaustBar).hKJkg,
  };
}

/**
 * The grid lets go. What the steam still gives goes into speed: ½Jω² grows by the power times the time. A working governor
 * shuts its valve in a third of a second; a stuck one waits for the trip at 110 %, and the stop valve then needs as long.
 */
export function letGo(shaftKW: number, governor: TurbineInput['governor']): { peakRpm: number; tripped: boolean; seconds: number; peakAtS: number } {
  const stored = ST101.inertiaS * ST101.ratedMVA * 1000;
  let energy = stored;
  let t = 0;
  let shutAt = governor === 'working' ? 0.1 : Infinity;
  let peak: number = ST101.rpm;
  let peakAtS = 0;
  let steam = 1;
  const dt = 0.002;
  while (t < 60) {
    const rpm = ST101.rpm * Math.sqrt(energy / stored);
    if (rpm >= ST101.tripRpm && shutAt === Infinity) shutAt = t + 0.1;
    // The valve closes in 0.25 s; steam already past it keeps pushing for a moment.
    const open = t < shutAt ? 1 : Math.max(0, 1 - (t - shutAt) / 0.25);
    steam += ((open - steam) * dt) / 0.18;
    const friction = ST101.frictionKW * (rpm / ST101.rpm) ** 3;
    const net = shaftKW * steam - friction;
    energy += net * dt;
    if (rpm > peak) {
      peak = rpm;
      peakAtS = t;
    }
    if (t > shutAt && net < 0) break;
    t += dt;
    if (shaftKW * steam < friction && shutAt === Infinity) break;
  }
  return { peakRpm: peak, tripped: governor === 'stuck' && peak >= ST101.tripRpm, seconds: t, peakAtS };
}

const pull = (rpm: number) => (ST101.bladeKg * ST101.bladeR * ((rpm * 2 * Math.PI) / 60) ** 2) / 9.81 / 1000;

export function solveTurbine(input: TurbineInput): TurbineResult {
  const p = path(input);
  let shaftKW = Math.max(0, p.kgS * p.workKJkg - ST101.frictionKW);
  let kgS = p.kgS;
  let rpm: number = ST101.rpm;
  let peakRpm: number = ST101.rpm;
  let runawayS = 0;
  let trip: TurbineTrip | null = null;
  const warnings: TurbineWarning[] = [];
  const warn = (code: TurbineWarning['code'], severity: TurbineWarning['severity'], message: string) => warnings.push({ code, severity, message });
  const bearingC = 48 + 24 / (input.oilPct / 100) ** 0.75;

  if (input.load === 'lost') {
    const r = letGo(shaftKW, input.governor);
    peakRpm = r.peakRpm;
    runawayS = r.peakAtS;
    shaftKW = 0;
    if (r.tripped) {
      trip = 'overspeed';
      warn('OVERSPEED', 'critical', `It ran away to ${Math.round(peakRpm).toLocaleString('en-US')} rpm before the last-chance valve shut. Every blade must now be inspected.`);
    } else {
      // Enough steam to turn itself and nothing else.
      kgS = ST101.frictionKW / Math.max(200, p.workKJkg);
      warn('LOAD_LOST', 'warning', `The grid let go. The governor caught it at ${Math.round(peakRpm).toLocaleString('en-US')} rpm, and it is idling.`);
    }
  } else if (input.governor === 'stuck') warn('GOVERNOR_STUCK', 'warning', 'The governor valve does not move. If the grid lets go now, nothing will hold the speed.');

  if (!trip && input.exhaustBar >= ST101.vacuumTripBar) {
    trip = 'vacuum';
    warn('VACUUM_TRIP', 'critical', `The condenser is at ${input.exhaustBar.toFixed(2)} bar. The vacuum is lost and the turbine has shut itself down.`);
  } else if (!trip && input.exhaustBar > 0.14) warn('POOR_VACUUM', 'warning', 'The condenser is not pulling hard enough. Power is being left in the steam.');
  if (!trip && bearingC >= ST101.bearingTripC) {
    trip = 'bearing';
    warn('BEARING_TRIP', 'critical', `A bearing reached ${bearingC.toFixed(0)} °C. The soft metal in it melts, so the turbine has shut itself down.`);
  } else if (!trip && bearingC >= ST101.bearingAlarmC) warn('BEARING_HOT', 'warning', `A bearing is at ${bearingC.toFixed(0)} °C. It needs more oil.`);

  const stopped = trip !== null;
  if (stopped) {
    rpm = 0;
    kgS = 0;
    shaftKW = 0;
  }
  const wet = 100 * (1 - p.out.vapourFrac);
  if (!stopped && input.load === 'grid' && wet > ST101.wetLimitPct) {
    warn('WET_STEAM', wet > 14.5 ? 'critical' : 'warning', `${wet.toFixed(1)} % of the steam is water by the last row. The droplets hit those blades like sand.`);
  }
  if (input.saltPct >= 35) warn('SALT', 'warning', 'Salt from the boiler has baked on to the blades and narrowed the way through.');
  if (input.steamC > ST101.steamLimitC) warn('HOT_STEAM', 'warning', `Steam above ${ST101.steamLimitC} °C makes the first blades stretch, slowly and for good.`);

  const powerKW = (shaftKW * ST101.generatorPct) / 100;
  return {
    inputs: input,
    regime: stopped ? 'tripped' : input.load === 'lost' ? 'idling' : wet > ST101.wetLimitPct ? 'wet' : 'running',
    trip,
    steamKgS: kgS,
    inletBar: p.inlet.pressureBar,
    inletC: p.inlet.tempC,
    rows: p.rows,
    shaftKW,
    powerKW,
    efficiencyPct: (100 * p.workKJkg) / p.perfectKJkg,
    exhaustC: p.out.tempC,
    exhaustWetPct: wet,
    swell: p.inlet.rhoKgM3 / p.out.rhoKgM3,
    exhaustMs: p.leavingMs,
    leavingKW: kgS * p.leavingKJkg,
    rpm,
    peakRpm,
    runawayS,
    bladePullT: pull(peakRpm),
    tipMs: (Math.PI * 2 * ST101.tipM * peakRpm) / 60,
    bearingC,
    steamPerMWh: powerKW > 0 ? (kgS * 3600) / (powerKW / 1000) / 1000 : 0,
    warnings,
  };
}
