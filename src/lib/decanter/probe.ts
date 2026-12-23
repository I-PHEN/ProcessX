import type { ProbeReading, ProbeSample, StageProbeHit } from '@/lib/three/probe';
import type { DecanterResult } from './schema';
import { D101 } from './solver';

const reading = (key: string, label: string, value: number, unit: string, digits: number): ProbeReading => ({ key, label, value, unit, digits });

/** What a probe dropped on D-101 reads: the vessel by height, everything else by part. */
export function sampleDecanterProbe(hit: StageProbeHit, r: DecanterResult): ProbeSample {
  const temp = reading('T', 'Temperature', r.inputs.tempC, '°C', 0);
  const inside = ['shell', 'plate_pack', 'emulsion_band', 'inlet_diverter', 'weir'].includes(hit.partId);
  if (inside) {
    const h = hit.point[1] - D101.bottomY;
    if (h > D101.weirM) {
      return { title: 'Nitrogen blanket', readings: [temp], note: 'Inert gas keeps air away from the methanol vapour above the liquid.' };
    }
    if (h > r.bandTopM) {
      return {
        title: 'Biodiesel layer',
        subtitle: `${(D101.weirM - h).toFixed(2)} m below the surface`,
        readings: [
          reading('rho', 'Density', r.props.rhoLightKgM3, 'kg/m³', 0),
          reading('mu', 'Viscosity', r.props.muLightPaS * 1000, 'mPa·s', 2),
          reading('tau', 'Time to settle', r.residenceLightMin, 'min', 0),
          temp,
        ],
        note: `Glycerol drops wider than ${r.cutMicron.toFixed(0)} µm land in time. Finer ones ride over the weir.`,
      };
    }
    if (h >= r.bandBottomM) {
      return {
        title: 'Emulsion band',
        subtitle: `${(r.bandM * 100).toFixed(0)} cm thick`,
        readings: [
          reading('band', 'Thickness', r.bandM * 100, 'cm', 1),
          reading('gap', 'Room left to the weir', r.clearLightM * 100, 'cm', 0),
          reading('soap', 'Soap', r.inputs.soapPpm, 'ppm', 0),
        ],
        note: 'Drops that have landed but not merged yet. Soap coats them and keeps them apart.',
      };
    }
    return {
      title: 'Glycerol layer',
      subtitle: `${(r.interfaceM - h).toFixed(2)} m below the interface`,
      readings: [
        reading('rho', 'Density', r.props.rhoHeavyKgM3, 'kg/m³', 0),
        reading('mu', 'Viscosity', r.props.muHeavyPaS * 1000, 'mPa·s', 2),
        reading('tau', 'Time to settle', r.residenceHeavyMin, 'min', 0),
        temp,
      ],
      note: 'The heavier liquid. It leaves at the bottom through LV-101.',
    };
  }
  if (hit.partId === 'biodiesel_outlet') {
    return {
      title: 'Biodiesel leaving',
      readings: [
        reading('Q', 'Flow', r.streams.light.volM3h, 'm³/h', 2),
        reading('g', 'Glycerol in it', r.glycerolInBiodieselPct, '%', 2),
      ],
      note: 'Glycerol left in here reaches the wash step, where it makes more emulsion.',
    };
  }
  if (hit.partId === 'glycerol_outlet' || hit.partId === 'lv101') {
    return {
      title: 'Glycerol leaving',
      readings: [
        reading('Q', 'Flow', r.streams.heavy.volM3h, 'm³/h', 2),
        reading('o', 'Biodiesel in it', r.biodieselInGlycerolPct, '%', 2),
        reading('lv', 'LV-101 opening', r.valveOpeningPct, '%', 0),
      ],
      note: 'The valve lets out just enough glycerol to hold the interface still.',
    };
  }
  return {
    title: hit.partId === 'lt101' ? 'Interface gauge' : 'D-101',
    readings: [reading('L', 'Interface', r.interfacePct, '%', 0), temp],
    note: hit.partId === 'lt101' ? 'It reads where the two liquids meet. It does not see how thick the emulsion is.' : undefined,
  };
}
