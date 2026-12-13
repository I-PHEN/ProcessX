import type { ProbeSample, StageProbeHit } from '@/lib/three/probe';
import { BTL_Y, levelToY, MESH_BOTTOM_Y } from './layout';
import type { FlashResult } from './schema';
import { bubblePressureBar } from './thermo';

const G = 9.81;
const INSTRUMENT_PARTS = new Set(['lt105', 'ti105', 'pi105', 'pt105']);

/** What a probe dropped on V-102 or its lines reads. */
export function sampleFlashProbe(hit: StageProbeHit, r: FlashResult): ProbeSample {
  const [, py] = hit.point;
  const P = r.actualPressureBar;
  const T = r.core.tempC;
  const surfaceY = levelToY(r.levelPct);
  const frothTopY = BTL_Y + r.frothTopM;

  if (hit.partId === 'shell' || hit.partId === 'vortex_breaker' || hit.partId === 'skirt') {
    if (hit.partId !== 'skirt' && py <= surfaceY) {
      const depth = Math.max(0, surfaceY - py);
      const pLocal = P + (r.rhoLKgM3 * G * depth) / 1e5;
      const pBubble = bubblePressureBar(r.core.x, T);
      return {
        title: 'V-102 liquid',
        subtitle: `${depth.toFixed(2)} m below the surface`,
        readings: [
          { key: 'P', label: 'Pressure (abs)', value: pLocal, unit: 'bar', digits: 3 },
          { key: 'Pb', label: 'Bubble pressure', value: pBubble, unit: 'bar', digits: 3 },
          { key: 'T', label: 'Temperature', value: T, unit: '°C', digits: 1 },
          { key: 'x', label: 'PO in liquid', value: r.core.x.po * 100, unit: 'mol %', digits: 2 },
        ],
        note: 'At the surface the liquid is exactly at its boiling point. Only the depth of liquid above keeps it from boiling lower down.',
      };
    }
    if (hit.partId !== 'skirt' && py <= frothTopY) {
      return {
        title: 'Froth layer',
        subtitle: `${(frothTopY - surfaceY).toFixed(2)} m of foam`,
        readings: [
          { key: 'h', label: 'Froth top above BTL', value: r.frothTopM, unit: 'm', digits: 2 },
          { key: 'e', label: 'Droplets lifted', value: r.entrainedKgH, unit: 'kg/h', digits: 1 },
        ],
        note: 'Foam is mostly vapour, so a DP level transmitter sees it as almost nothing while the gauge glass shows it all.',
      };
    }
    if (hit.partId === 'skirt') {
      return {
        title: 'Skirt',
        subtitle: 'height is NPSH for P-101',
        readings: [
          { key: 'NPSHa', label: 'NPSH available', value: r.npshaM, unit: 'm', digits: 2 },
          { key: 'NPSHr', label: 'NPSH required', value: r.npshrM, unit: 'm', digits: 2 },
          { key: 'm', label: 'Margin ratio', value: r.npshMarginRatio, unit: '×', digits: 2 },
        ],
        note: 'The liquid leaves at its boiling point, so height is the only thing feeding the pump.',
      };
    }
    return {
      title: py >= MESH_BOTTOM_Y ? 'Above the mesh pad' : 'V-102 vapour space',
      readings: [
        { key: 'P', label: 'Pressure (abs)', value: P, unit: 'bar', digits: 3 },
        { key: 'T', label: 'Temperature', value: T, unit: '°C', digits: 1 },
        { key: 'y', label: 'PO in vapour', value: r.core.y.po * 100, unit: 'mol %', digits: 1 },
        { key: 'v', label: 'Vapour velocity', value: r.vapourVelocityMs, unit: 'm/s', digits: 2 },
      ],
      note: `Droplets settle while the vapour moves slower than ${r.vMaxMs.toFixed(2)} m/s, the Souders–Brown limit here.`,
    };
  }
  if (hit.partId === 'inlet_device' || hit.partId === 'fv300') {
    return {
      title: hit.partId === 'fv300' ? 'FV-300 and S-3' : 'Vane inlet',
      readings: [
        { key: 'Tf', label: 'Feed temperature', value: r.inputs.feedTempC, unit: '°C', digits: 1 },
        { key: 'Pb', label: 'Feed bubble pressure', value: r.feedBubblePressureBar, unit: 'bar', digits: 3 },
        { key: 'rv2', label: 'Nozzle ρv²', value: r.inletMomentumPa, unit: 'Pa', digits: 0 },
        { key: 'lim', label: 'Limit', value: r.inletMomentumLimitPa, unit: 'Pa', digits: 0 },
      ],
      note: 'The feed starts boiling as soon as its pressure drops below its bubble pressure, just after FV-300.',
    };
  }
  if (hit.partId === 'mesh_pad') {
    return {
      title: 'Mesh pad',
      readings: [
        { key: 'load', label: 'Load (v / v_max)', value: r.loadFrac * 100, unit: '%', digits: 0 },
        { key: 'eta', label: 'Capture efficiency', value: r.demisterEfficiency * 100, unit: '%', digits: 1 },
        { key: 'dP', label: 'Pressure drop', value: r.meshDpMbar, unit: 'mbar', digits: 2 },
        { key: 'co', label: 'Liquid through', value: r.carryOverKgH, unit: 'kg/h', digits: 2 },
      ],
      note: 'A clean pad works best between about 30 % and 100 % load. Above that it floods; well below, fine mist slips through.',
    };
  }
  if (hit.partId === 'pv105' || hit.partId === 'e106' || hit.partId === 'psv105') {
    return {
      title: hit.partId === 'e106' ? 'Vacuum package' : hit.partId === 'psv105' ? 'PSV-105' : 'S-6 and PV-105',
      readings: [
        { key: 'V', label: 'Vapour', value: r.vapourKgH, unit: 'kg/h', digits: 0 },
        { key: 'y', label: 'PO in vapour', value: r.core.y.po * 100, unit: 'mol %', digits: 1 },
        { key: 'x', label: 'PV-105 opening', value: r.pv105OpeningPct, unit: '%', digits: 0 },
        { key: 'pg', label: 'PG lost overhead', value: r.pgLossKgH, unit: 'kg/h', digits: 2 },
      ],
      note: r.inputs.vacuumOn ? 'PV-105 throttles the vapour into a header held at 0.085 bar.' : 'With the vacuum pump stopped, PV-105 is open but nothing pulls on the header.',
    };
  }
  if (hit.partId === 'p101' || hit.partId === 'lv105') {
    return {
      title: hit.partId === 'p101' ? 'P-101 suction' : 'LV-105',
      readings: [
        { key: 'Q', label: 'Liquid to T-101', value: r.liquidM3h, unit: 'm³/h', digits: 1 },
        { key: 'NPSHa', label: 'NPSH available', value: r.npshaM, unit: 'm', digits: 2 },
        { key: 'NPSHr', label: 'NPSH required', value: r.npshrM, unit: 'm', digits: 2 },
        { key: 'x', label: 'LV-105 opening', value: r.lv105OpeningPct, unit: '%', digits: 0 },
      ],
      note: 'Saturated liquid: every metre of drum level is a metre of NPSH.',
    };
  }
  if (INSTRUMENT_PARTS.has(hit.partId)) {
    return {
      title: 'V-102 instruments',
      readings: [
        { key: 'P', label: 'PI-105', value: P, unit: 'bar a', digits: 3 },
        { key: 'T', label: 'TI-105', value: T, unit: '°C', digits: 1 },
        { key: 'L', label: 'LT-105', value: r.levelPct, unit: '%', digits: 0 },
        { key: 'dT', label: 'Flash cooling', value: r.flashCoolingC, unit: '°C', digits: 1 },
      ],
    };
  }
  return {
    title: 'V-102',
    readings: [
      { key: 'P', label: 'Pressure', value: P, unit: 'bar a', digits: 3 },
      { key: 'T', label: 'Temperature', value: T, unit: '°C', digits: 1 },
    ],
  };
}
