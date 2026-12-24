/**
 * K-101: a three-wheel centrifugal compressor that lifts natural gas from about 35 to 70 bar for a
 * pipeline, driven by a variable-speed motor through a gearbox.
 *
 * Steady state: the flow at which what the wheels push equals what the pipeline and the recycle take.
 * Such a flow exists only on the falling branch of the map. When the balance would sit left of its top
 * there is no steady answer, and the surge model (surge.ts) runs instead. Pure TypeScript.
 */
import { naturalGas, stateAt, stateFromH, type Gas, type GasState } from './gas';
import { characteristic, chokeFlowM3s, SURGE_X } from './map';
import type { CompressorInput, CompressorResult, CompressorWarning } from './schema';
import { surgeCycle, type SurgeCycle } from './surge';

export const K101 = {
  wheels: 3,
  impellerM: 0.4,
  blades: 17,
  designRpm: 12000,
  designM3s: 1.72,
  designHeadKJkg: 98,
  motorRatedKW: 6800,
  /** Trips at this share of the motor's rating. */
  overloadPct: 105,
  /** Motor, drive and gearbox together. */
  driveEfficiency: 0.945,
  /** Bearings and shaft seals at design speed; grows with speed squared. */
  bearingKW: 75,
  /** Flow the controller keeps between the machine and surge, % of its own flow. */
  controlRoomPct: 10,
  /** bar per (kg/s)² over density, clean strainer. */
  strainerK: 0.00012,
  /** What the strainer basket can hold back before it folds. */
  strainerLimitBar: 3.5,
  coolerK: 0.021,
  coolerOutC: 40,
  /** kg/s through the wide-open valve per root of (bar × kg/m³). */
  valveCv: 6,
  recycleCv: 1.05,
  ductAreaM2: 0.05,
  ductLengthM: 4,
  /** From the discharge flange to the check valve, cooler included. */
  plenumM3: 2.5,
} as const;

/** Past this share of the choking flow the wheels are in stonewall. */
const STONEWALL_SHARE = 0.9;

/** The gas climbs in small steps: dP = density × dHead, dEnthalpy = dHead / efficiency. */
export function squeeze(g: Gas, tK: number, pBar: number, headKJkg: number, efficiency: number, steps = 10): GasState[] {
  const out = [stateAt(g, tK, pBar)];
  const d = headKJkg / steps;
  for (let i = 0; i < steps; i++) {
    const a = out[i];
    const mid = stateFromH(g, a.h + d / 2 / efficiency, a.pBar + (a.rho * d) / 200, a.tK + 2);
    out.push(stateFromH(g, a.h + d / efficiency, a.pBar + (mid.rho * d) / 100, mid.tK + 2));
  }
  return out;
}

const bisect = (lo: number, hi: number, f: (x: number) => number, steps = 34) => {
  for (let i = 0; i < steps; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
};

const root = (v: number) => Math.sqrt(Math.max(0, v));

/** A finer time step or another volume behind the machine, for checks; or the gas of a machine upstream. */
export interface SolveOptions {
  surgeSteps?: number;
  plenumM3?: number;
  /** The gas another machine sends it, in place of the one the two gas controls describe. */
  gas?: Gas;
}

export function solveCompressor(input: CompressorInput, opts: SolveOptions = {}): CompressorResult {
  const g = opts.gas ?? naturalGas(input.heaviesPct, input.hydrogenPct);
  const header = stateAt(g, input.suctionTempC + 273.15, input.suctionPressureBar);
  const speed = input.speedRpm / K101.designRpm;
  const dirt = input.foulingPct / 100;
  // Caked wheels pass less and push less; the slopes are this lab's own (see Sources).
  const unitM3s = K101.designM3s * speed * (1 - 0.06 * dirt);
  const unitHead = K101.designHeadKJkg * speed * speed * (1 - 0.1 * dirt);
  const unitEff = 1 - 0.1 * dirt;
  const strainerK = K101.strainerK / (1 - input.strainerPct / 100) ** 2;

  /** The machine at one point of its curve, drawing suction gas with this enthalpy. */
  const at = (x: number, h1: number) => {
    let p1 = input.suctionPressureBar;
    let s1 = header;
    for (let i = 0; i < 5; i++) {
      s1 = stateFromH(g, h1, p1, s1.tK);
      const m = x * unitM3s * s1.rho;
      p1 = Math.max(0.55 * input.suctionPressureBar, input.suctionPressureBar - (strainerK * m * m * 27) / s1.rho);
    }
    const kgS = x * unitM3s * s1.rho;
    const chokeM3s = chokeFlowM3s(s1.sound, input.speedRpm, input.foulingPct);
    const c = characteristic(x, (x * unitM3s) / chokeM3s);
    const head = Math.max(0.01, c.head) * unitHead;
    const eff = Math.max(0.02, c.efficiency * unitEff);
    const s2 = squeeze(g, s1.tK, s1.pBar, head, eff).at(-1)!;
    const p3 = s2.pBar - (K101.coolerK * kgS * kgS) / s2.rho;
    const cold = stateAt(g, K101.coolerOutC + 273.15, p3);
    return { x, kgS, s1, s2, cold, head, eff, chokeM3s };
  };
  type Point = ReturnType<typeof at>;
  const toLine = (o: { cold: GasState }) => K101.valveCv * (input.valvePct / 100) * root((o.cold.pBar - input.linePressureBar) * o.cold.rho);
  const recycleCap = (o: { cold: GasState }) => K101.recycleCv * root((o.cold.pBar - input.suctionPressureBar) * o.cold.rho);
  const auto = input.recycleMode === 'auto';
  const held = auto ? 0 : input.recycleManualPct / 100;
  const spare = (o: Point) => toLine(o) + held * recycleCap(o) - o.kgS;

  const controlX = SURGE_X / (1 - K101.controlRoomPct / 100);
  let h1 = header.h;
  let point = at(1, h1);
  let recycleKgS = 0;
  let surging = false;
  // Recycled gas comes back a little warmer or cooler than the header, so go round until it settles.
  for (let round = 0; round < 4; round++) {
    const edgeX = auto ? controlX : SURGE_X;
    const edge = at(edgeX, h1);
    const short = -spare(edge);
    if (short > 0) {
      point = edge;
      recycleKgS = auto ? short : held * recycleCap(edge);
      surging = !auto || short > recycleCap(edge);
    } else {
      const top = (chokeFlowM3s(edge.s1.sound, input.speedRpm, input.foulingPct) / unitM3s) * 0.9995;
      point = at(bisect(edgeX, top, (x) => spare(at(x, h1)), 24), h1);
      recycleKgS = held * recycleCap(point);
      surging = false;
    }
    if (recycleKgS <= 0) break;
    const share = Math.min(1, recycleKgS / point.kgS);
    h1 = (1 - share) * header.h + share * point.cold.h;
  }
  if (surging && auto) {
    // The valve is wide open and it is still not enough.
    point = at(SURGE_X, header.h);
    recycleKgS = recycleCap(point);
  }

  const surgeM3h = SURGE_X * unitM3s * 3600;
  const chokeM3h = point.chokeM3s * 3600;
  const tipMs = (Math.PI * K101.impellerM * input.speedRpm) / 60;
  const lossKW = K101.bearingKW * speed * speed;
  let cycle: SurgeCycle | null = null;
  let throughKgS = point.kgS;
  let workKgS = point.kgS;
  let deliveredKgS = point.kgS - recycleKgS;
  let dischargeBar = point.s2.pBar;
  let dischargeTempC = point.s2.tK - 273.15;

  if (surging) {
    const open = auto ? 1 : held;
    const rise = squeeze(g, point.s1.tK, point.s1.pBar, 2.4 * unitHead, 0.8, 12).map((q) => q.pBar);
    const pressureAt = (head: number) => {
      const u = Math.min(11.999, Math.max(0, head / (2.4 * unitHead)) * 12);
      const k = Math.floor(u);
      return rise[k] + (rise[k + 1] - rise[k]) * (u - k);
    };
    const kgPerX = unitM3s * point.s1.rho;
    const rho = (bar: number) => (point.cold.rho * bar) / point.cold.pBar;
    const lineOut = (bar: number) => K101.valveCv * (input.valvePct / 100) * root((bar - input.linePressureBar) * rho(bar));
    const back = (bar: number) => open * K101.recycleCv * root((bar - input.suctionPressureBar) * rho(bar));
    cycle = surgeCycle(
      { areaM2: K101.ductAreaM2, lengthM: K101.ductLengthM, plenumM3: opts.plenumM3 ?? K101.plenumM3, sound: point.s2.sound, tipMs },
      (m) => {
        const x = Math.max(-1.2, m / kgPerX);
        return pressureAt(characteristic(x, Math.max(0, (x * unitM3s) / point.chokeM3s)).head * unitHead);
      },
      (bar) => lineOut(bar) + back(bar),
      { kgS: point.kgS, bar: point.s2.pBar },
      opts.surgeSteps,
    );
    if (cycle) {
      throughKgS = Math.max(0, cycle.meanKgS);
      workKgS = cycle.meanAbsKgS;
      dischargeBar = cycle.meanBar;
      const total = lineOut(dischargeBar) + back(dischargeBar);
      const share = total > 0 ? back(dischargeBar) / total : 0;
      recycleKgS = share * cycle.meanOutKgS;
      deliveredKgS = cycle.meanOutKgS - recycleKgS;
      dischargeTempC = point.s2.tK - 273.15 + cycle.returned * (point.s2.tK - point.s1.tK);
    }
  }

  const work = point.s2.h - point.s1.h;
  const gasKW = workKgS * work;
  const shaftKW = gasKW + lossKW;
  const motorKW = shaftKW / K101.driveEfficiency;
  const motorLoadPct = (100 * motorKW) / K101.motorRatedKW;
  const inletM3h = (3600 * throughKgS) / point.s1.rho;
  const recycleOpenPct = auto ? Math.min(100, (100 * recycleKgS) / Math.max(1e-9, recycleCap(point))) : input.recycleManualPct;
  const strainerDropBar = input.suctionPressureBar - point.s1.pBar;
  const roomPct = cycle ? 0 : Math.max(0, 100 * (1 - surgeM3h / inletM3h));
  const trip = !cycle && motorLoadPct > K101.overloadPct ? ('overload' as const) : null;
  const chokeShare = inletM3h / chokeM3h;
  const shared = { inputs: input, sound1: point.s1.sound, surgeM3h, chokeM3h, gasMw: g.mw, edgeBar: at(SURGE_X, header.h).s2.pBar };
  const stream = (tph: number, tempC: number, bar: number) => ({ kgH: 1000 * tph, tempC, bar, molFractions: g.y });

  if (trip) {
    return {
      ...shared, regime: 'stopped', trip, speedRpm: 0,
      suctionBar: input.suctionPressureBar, suctionTempC: input.suctionTempC, suctionRho: header.rho,
      dischargeBar: input.suctionPressureBar, dischargeTempC: input.suctionTempC, pressureRatio: 1,
      throughTph: 0, deliveredTph: 0, recycleTph: 0, inletM3h: 0, headKJkg: 0, efficiencyPct: 0, roomPct: 0,
      recycleOpenPct: 0, strainerDropBar: 0, shaftKW: 0, lossKW: 0, motorKW: 0, motorLoadPct: 0, wastedKW: 0, coolerKW: 0,
      books: { gas: 0, suctionH: header.h, dischargeH: header.h, headerH: header.h, cooledH: header.h },
      streams: { suction: stream(0, input.suctionTempC, input.suctionPressureBar), discharge: stream(0, K101.coolerOutC, input.linePressureBar) },
      surge: null,
      warnings: [{ code: 'TRIP_OVERLOAD', severity: 'critical', message: `The motor was asked for ${motorLoadPct.toFixed(0)} % of its rating and tripped. The compressor has stopped.` }],
    };
  }

  const warnings: CompressorWarning[] = [];
  const warn = (code: CompressorWarning['code'], severity: CompressorWarning['severity'], message: string) => warnings.push({ code, severity, message });
  if (cycle) warn('SURGE', 'critical', `Surge: the gas turns back ${(60 * cycle.hz).toFixed(0)} times a minute.`);
  else if (!auto && roomPct < K101.controlRoomPct - 0.5) warn('NEAR_SURGE', 'warning', `Only ${roomPct.toFixed(0)} % of the flow stands between this machine and surge.`);
  if (chokeShare > STONEWALL_SHARE) warn('STONEWALL', 'critical', `Stonewall: the gas is at ${(100 * chokeShare).toFixed(0)} % of the most these wheels can pass.`);
  if (motorLoadPct > 100) warn('MOTOR_HIGH', 'warning', `The motor is at ${motorLoadPct.toFixed(0)} % of its rating. It trips at ${K101.overloadPct} %.`);
  if (!cycle && recycleKgS > 0.01) warn('RECYCLING', 'info', `${(3.6 * recycleKgS).toFixed(0)} tonnes an hour only go round in a circle.`);
  if (!auto) warn('RECYCLE_HELD', 'warning', `The recycle valve is held at ${input.recycleManualPct.toFixed(0)} % by hand. It will not open by itself.`);
  if (strainerDropBar > K101.strainerLimitBar) warn('STRAINER_COLLAPSE', 'critical', `The strainer is holding back ${strainerDropBar.toFixed(1)} bar. It is built for ${K101.strainerLimitBar} bar.`);
  else if (strainerDropBar > 1) warn('STRAINER', 'warning', `The strainer costs ${strainerDropBar.toFixed(1)} bar before the gas reaches the machine.`);
  if (input.foulingPct > 30) warn('DIRTY', 'warning', 'The wheels are caked with dirt. They push less for the same power.');

  return {
    ...shared,
    regime: cycle ? 'surge' : chokeShare > STONEWALL_SHARE ? 'stonewall' : auto && recycleKgS > 0.01 ? 'recycling' : 'stable',
    trip: null,
    speedRpm: input.speedRpm,
    suctionBar: point.s1.pBar,
    suctionTempC: point.s1.tK - 273.15,
    suctionRho: point.s1.rho,
    dischargeBar,
    dischargeTempC,
    pressureRatio: dischargeBar / point.s1.pBar,
    throughTph: 3.6 * throughKgS,
    deliveredTph: 3.6 * deliveredKgS,
    recycleTph: 3.6 * recycleKgS,
    inletM3h,
    headKJkg: point.head,
    efficiencyPct: cycle ? 0 : 100 * point.eff,
    roomPct,
    recycleOpenPct,
    strainerDropBar,
    shaftKW,
    lossKW,
    motorKW,
    motorLoadPct,
    wastedKW: throughKgS > 0 ? (motorKW * recycleKgS) / throughKgS : 0,
    coolerKW: workKgS * (point.s2.h - point.cold.h),
    books: { gas: gasKW, suctionH: point.s1.h, dischargeH: point.s2.h, headerH: header.h, cooledH: point.cold.h },
    streams: {
      suction: stream(3.6 * deliveredKgS, input.suctionTempC, input.suctionPressureBar),
      discharge: stream(3.6 * deliveredKgS, point.cold.tK - 273.15, point.cold.pBar),
    },
    surge: cycle,
    warnings,
  };
}

/** Discharge pressure against suction flow at this speed and gas: the curve the machine lives on. */
export function pressureCurve(input: CompressorInput, points = 26): Array<{ m3h: number; bar: number }> {
  const g = naturalGas(input.heaviesPct, input.hydrogenPct);
  const s1 = stateAt(g, input.suctionTempC + 273.15, input.suctionPressureBar);
  const speed = input.speedRpm / K101.designRpm;
  const dirt = input.foulingPct / 100;
  const unitM3s = K101.designM3s * speed * (1 - 0.06 * dirt);
  const unitHead = K101.designHeadKJkg * speed * speed * (1 - 0.1 * dirt);
  const chokeM3s = chokeFlowM3s(s1.sound, input.speedRpm, input.foulingPct);
  const top = (0.96 * chokeM3s) / unitM3s;
  return Array.from({ length: points }, (_, i) => {
    const x = 0.45 + ((top - 0.45) * i) / (points - 1);
    const c = characteristic(x, (x * unitM3s) / chokeM3s);
    const s2 = squeeze(g, s1.tK, s1.pBar, Math.max(0.01, c.head) * unitHead, Math.max(0.05, c.efficiency), 5).at(-1)!;
    return { m3h: 3600 * x * unitM3s, bar: s2.pBar };
  });
}
