import componentsJson from '@/data/decanter/components.json';
import provenanceJson from '@/data/decanter/provenance.json';
import type { Decanter3dState } from '@/lib/three/types';
import { D101 } from './solver';
import type { DecanterComponentRecord, DecanterProvenanceCatalog, DecanterResult } from './schema';

export const DECANTER_PROVENANCE = provenanceJson as DecanterProvenanceCatalog;
const COMPONENTS = componentsJson.components as unknown as Array<Omit<DecanterComponentRecord, 'liveValues'>>;

export function resultToDecanter3dState(r: DecanterResult): Decanter3dState {
  return {
    interfaceM: r.interfaceM,
    bandTopM: r.bandTopM,
    bandBottomM: r.bandBottomM,
    lightFeedM3h: r.lightFeedM3h,
    medianSettleMmS: r.medianSettleMmS,
    missedShare: r.heavyFeedM3h > 0 ? r.streams.light.glycerolKgH / r.streams.feed.glycerolKgH : 0,
    glycerolInBiodieselPct: r.glycerolInBiodieselPct,
    biodieselInGlycerolPct: r.biodieselInGlycerolPct,
    valveOpeningPct: r.valveOpeningPct,
    plateFoulingPct: r.inputs.plateFoulingPct,
    tempC: r.inputs.tempC,
  };
}

/** Live values for one part, already labelled and rounded for display. */
function liveValues(id: string, r: DecanterResult): Record<string, string> {
  const light = { 'Glycerol in biodiesel': `${r.glycerolInBiodieselPct.toFixed(2)} %`, 'Biodiesel out': `${r.streams.light.volM3h.toFixed(2)} m³/h` };
  const heavy = { 'Biodiesel in glycerol': `${r.biodieselInGlycerolPct.toFixed(2)} %`, 'Glycerol out': `${r.streams.heavy.volM3h.toFixed(2)} m³/h` };
  const band = { Interface: `${r.interfacePct.toFixed(0)} %`, 'Emulsion band': `${(r.bandM * 100).toFixed(1)} cm` };
  switch (id) {
    case 'plate_pack':
      return { 'Smallest drop caught': `${r.cutMicron.toFixed(0)} µm`, 'Channels blocked': `${r.inputs.plateFoulingPct.toFixed(0)} %`, ...light };
    case 'inlet_diverter':
      return { Feed: `${r.inputs.feedFlowM3h.toFixed(1)} m³/h`, 'Median drop': `${r.inputs.dropletMicron.toFixed(0)} µm`, 'Falls at': `${r.medianSettleMmS.toFixed(2)} mm/s` };
    case 'emulsion_band':
      return { ...band, Soap: `${r.inputs.soapPpm.toFixed(0)} ppm`, 'Room to the weir': `${(r.clearLightM * 100).toFixed(0)} cm` };
    case 'lt101':
      return { ...band, 'Weir reached in': `${r.minutesToWeir.toFixed(0)} min if LV-101 shuts` };
    case 'lv101':
    case 'glycerol_outlet':
      return { 'LV-101 opening': `${r.valveOpeningPct.toFixed(0)} %`, ...heavy };
    case 'weir':
    case 'biodiesel_outlet':
      return light;
    case 'ti101':
      return { Temperature: `${r.inputs.tempC.toFixed(0)} °C`, 'Biodiesel viscosity': `${(r.props.muLightPaS * 1000).toFixed(2)} mPa·s` };
    case 'vent':
      return { Temperature: `${r.inputs.tempC.toFixed(0)} °C`, 'Gas space above': `${((D101.idM - D101.weirM) * 100).toFixed(0)} cm` };
    default:
      return { 'Time to settle': `${r.residenceLightMin.toFixed(0)} min`, ...band, ...light };
  }
}

export function getDecanterComponentRecord(id: string | null, r: DecanterResult): DecanterComponentRecord | null {
  const found = COMPONENTS.find((c) => c.id === id);
  return found ? { ...found, liveValues: liveValues(found.id, r) } : null;
}

export function decanterCalloutTelemetry(id: string, r: DecanterResult): string {
  return Object.entries(liveValues(id, r)).slice(0, 3).map(([k, v]) => `${k} ${v}`).join(' · ');
}
