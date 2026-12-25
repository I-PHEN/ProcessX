import type { ProbeSample, StageProbeHit } from '@/lib/three/probe';
import { HV101_X, STRAINER_X, SUCTION_FLANGE_X, TANK_BOTTOM_Y, TANK_HEIGHT } from './layout';
import { onSpare, type PumpResult } from './schema';

const G = 9.81;

const SUCTION_PARTS = new Set(['suction_line', 'strainer', 'hv101', 'pi101']);
const DISCHARGE_PARTS = new Set(['check_valve', 'pi102', 'discharge_line']);
const DRIVE_PARTS = new Set(['motor', 'coupling', 'vfd']);
const MECH_PARTS = new Set(['bearing_frame', 'mech_seal', 'baseplate']);

export function samplePumpProbe(hit: StageProbeHit, r: PumpResult): ProbeSample {
  const [px, py] = hit.point;
  const inp = r.inputs;
  const toBar = (m: number) => (r.rhoKgM3 * G * m) / 1e5;

  if (hit.partId === 't100') {
    // The tank is drawn to a compressed scale: its fill maps a -4..8 m level onto its height,
    // the same mapping the 3D model and the LI-100 dial use.
    const fill = Math.max(0, Math.min(1, (inp.tankLevelM + 4) / 12)) * 0.92 + 0.04;
    const surfaceY = TANK_BOTTOM_Y + fill * TANK_HEIGHT;
    const metresPerUnit = 12 / (0.92 * TANK_HEIGHT);
    const depth = Math.max(0, surfaceY - py) * metresPerUnit;
    const inLiquid = py <= surfaceY && py >= TANK_BOTTOM_Y;
    const pAbsKPa = inp.tankPressureKPa + (inLiquid ? (r.rhoKgM3 * G * depth) / 1000 : 0);
    return {
      title: inLiquid ? 'T-100 liquid' : 'T-100 gas space',
      subtitle: inLiquid ? `${depth.toFixed(2)} m below the surface` : undefined,
      readings: [
        { key: 'P', label: 'Pressure (abs)', value: pAbsKPa, unit: 'kPa', digits: 1 },
        { key: 'Pv', label: 'Vapour pressure', value: r.vapourPressureKPa, unit: 'kPa', digits: 2 },
        { key: 'T', label: 'Temperature', value: inp.liquidTempC, unit: '°C', digits: 1 },
      ],
      note: 'The gap between the pressure here and the vapour pressure is what keeps the pump from cavitating.',
    };
  }
  if (SUCTION_PARTS.has(hit.partId)) {
    // Pressure falls from the tank towards the pump flange: static, then each loss in turn.
    const span = Math.max(0.01, SUCTION_FLANGE_X - HV101_X);
    const f = Math.max(0, Math.min(1, (px - HV101_X) / span));
    const flangeBarG = r.suctionPressureBarG;
    const lossBar = toBar(r.suctionFrictionM);
    const passedStrainer = px > STRAINER_X;
    const localBarG = flangeBarG + lossBar * (1 - f) * (passedStrainer ? 0.35 : 1);
    return {
      title: 'Suction line',
      subtitle: passedStrainer ? 'after the strainer' : 'before the strainer',
      readings: [
        { key: 'P', label: 'Pressure here (est.)', value: localBarG, unit: 'barg', digits: 3 },
        { key: 'v', label: 'Velocity', value: r.suctionVelocityMs, unit: 'm/s', digits: 2 },
        { key: 'NPSHa', label: 'NPSH available', value: r.npshaM, unit: 'm', digits: 1 },
      ],
      note: 'Every loss on this side eats NPSH. Keep suction lines short, wide and fully open.',
    };
  }
  if (hit.partId === 'casing' || hit.partId === 'impeller' || hit.partId === 'wear_rings') {
    const atEye = px < -0.6;
    return {
      title: atEye ? 'Impeller eye' : 'Volute',
      subtitle: atEye ? 'lowest pressure in the system' : undefined,
      readings: atEye
        ? [
            { key: 'P', label: 'Suction pressure', value: r.suctionPressureBarG, unit: 'barg', digits: 2 },
            { key: 'NPSHr', label: 'NPSH required', value: r.npshrM, unit: 'm', digits: 1 },
            { key: 'm', label: 'Margin ratio', value: r.npshMarginRatio, unit: '×', digits: 2 },
          ]
        : [
            { key: 'P', label: 'Discharge pressure', value: r.dischargePressureBarG, unit: 'barg', digits: 2 },
            { key: 'H', label: 'Head', value: r.headM, unit: 'm', digits: 1 },
            { key: 'F', label: 'Radial load', value: r.radialLoadN, unit: 'N', digits: 0 },
          ],
      note: atEye
        ? 'Bubbles form at the vane tips just inside the eye, where the pressure dips below the flange value.'
        : 'The volute turns the speed the impeller gave the liquid into pressure.',
    };
  }
  if (DISCHARGE_PARTS.has(hit.partId)) {
    return {
      title: 'Discharge',
      readings: [
        { key: 'P', label: 'Pressure', value: r.dischargePressureBarG, unit: 'barg', digits: 2 },
        { key: 'v', label: 'Velocity', value: r.dischargeVelocityMs, unit: 'm/s', digits: 2 },
        { key: 'Q', label: 'Flow', value: r.flowM3h, unit: 'm³/h', digits: 1 },
      ],
      note: 'The check valve stops the line draining back through the pump when it stops.',
    };
  }
  if (hit.partId === 'fv100') {
    return {
      title: 'FV-100',
      readings: [
        { key: 'x', label: 'Opening', value: inp.valveOpeningPct, unit: '%', digits: 0 },
        { key: 'dP', label: 'Pressure drop', value: r.valveDpBar, unit: 'bar', digits: 2 },
        { key: 'W', label: 'Power burnt here', value: r.valveLossKW, unit: 'kW', digits: 2 },
      ],
      note: 'Throttling works, but the pressure dropped here is paid for at the motor.',
    };
  }
  if (hit.partId === 'ft100') {
    return {
      title: 'FT-100',
      readings: [
        { key: 'Q', label: 'Flow', value: r.flowM3h, unit: 'm³/h', digits: 1 },
        { key: 'v', label: 'Velocity', value: r.dischargeVelocityMs, unit: 'm/s', digits: 2 },
      ],
      note: `R-100 needs at least 13.5 m³/h.`,
    };
  }
  if (DRIVE_PARTS.has(hit.partId)) {
    return {
      title: 'Drive',
      readings: [
        { key: 'N', label: 'Speed', value: inp.speedRpm, unit: 'rpm', digits: 0 },
        { key: 'P', label: 'Electrical power', value: r.electricalPowerKW, unit: 'kW', digits: 2 },
        { key: 'L', label: 'Motor load', value: r.motorLoadPct, unit: '%', digits: 0 },
      ],
      note: 'Power rises with the cube of speed, so a small speed cut saves a lot.',
    };
  }
  if (MECH_PARTS.has(hit.partId)) {
    return {
      title: 'Bearings',
      readings: [
        { key: 'v', label: 'Vibration', value: r.vibrationMmS, unit: 'mm/s', digits: 1 },
        { key: 'F', label: 'Radial load', value: r.radialLoadN, unit: 'N', digits: 0 },
        { key: 'x', label: 'Q / Q_BEP', value: r.bepRatio, unit: '', digits: 2 },
      ],
      note: 'Vibration is lowest near the best efficiency point and climbs either side of it.',
    };
  }
  if (hit.partId === 'p100b') {
    return {
      title: 'P-100B',
      subtitle: onSpare(inp) ? 'running alone' : inp.pumpsRunning === 2 ? 'running in parallel' : 'standby',
      readings: [{ key: 'Q', label: 'Flow per pump', value: inp.pumpsRunning === 2 || onSpare(inp) ? r.flowPerPumpM3h : 0, unit: 'm³/h', digits: 1 }],
      note: 'Two pumps on one line do not double the flow; the system curve rises to meet them.',
    };
  }
  return {
    title: 'P-100 skid',
    readings: [
      { key: 'Q', label: 'Flow', value: r.flowM3h, unit: 'm³/h', digits: 1 },
      { key: 'H', label: 'Head', value: r.headM, unit: 'm', digits: 1 },
    ],
  };
}
