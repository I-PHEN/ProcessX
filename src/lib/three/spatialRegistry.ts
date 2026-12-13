import { trayElevation } from '@/lib/distillation/presets';
import type { ShellMode } from '@/lib/three/types';

export type SpatialCategory = 'vessel' | 'valve_instrument' | 'internal';

export type DistillationSubsystem =
  | 'column'
  | 'feed_skid'
  | 'feed_line'
  | 'condenser'
  | 'reflux_drum'
  | 'reboiler'
  | 'takeoff'
  | 'trays';

export type HeatExchangerSubsystem =
  | 'shell'
  | 'bundle'
  | 'head'
  | 'nozzles'
  | 'instrumentation'
  | 'supports';

export type CstrSubsystem =
  | 'vessel'
  | 'jacket'
  | 'agitator'
  | 'top_head'
  | 'feed_skid'
  | 'coolant_skid'
  | 'discharge'
  | 'safety'
  | 'platform';

export type PumpSubsystem =
  | 'casing'
  | 'rotor'
  | 'drive'
  | 'suction'
  | 'discharge'
  | 'instrumentation'
  | 'supports';

export type FlashSubsystem =
  | 'vessel'
  | 'internals'
  | 'feed'
  | 'vapour'
  | 'liquid'
  | 'instrumentation'
  | 'supports';

export type EquipmentSubsystem =
  | DistillationSubsystem
  | HeatExchangerSubsystem
  | CstrSubsystem
  | PumpSubsystem
  | FlashSubsystem;

export interface SpatialTarget {
  id: string;
  tag: string;
  title: string;
  category: SpatialCategory;
  subsystem: EquipmentSubsystem;
  anchor: [number, number, number];
  boundsSize: [number, number, number];
  viewNormal: [number, number, number];
  focusPadding: number;
  fov?: number;
  calloutOffset: [number, number, number];
  aliases: string[];
  isPrimaryTag?: boolean;
}

export interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
}

export interface DistillationSpatialOptions {
  stages?: number;
  feedStage?: number;
  explode?: number;
  selectedPartId?: string | null;
  trayExtractEnabled?: boolean;
  shellMode?: ShellMode;
}

const SHELL_R = 0.48;
const RACK_X = 1.78;
const COND_Y = 4.46;
const DRUM_Y = 3.24;
const REB_Y = 0.66;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function computeTeardownFactors(explode = 0): { u1: number; u2: number; u3: number } {
  const e = clamp01(explode);
  return {
    u1: clamp01(e / 0.35),
    u2: clamp01((e - 0.3) / 0.4),
    u3: clamp01((e - 0.65) / 0.35),
  };
}

export function buildDistillationSpatialTargets(
  opts: DistillationSpatialOptions = {},
): SpatialTarget[] {
  const totalStages = Math.max(6, Math.min(20, Math.round(opts.stages ?? 14)));
  const trayCount = totalStages - 1;
  const nf = Math.max(2, Math.min(trayCount, Math.round(opts.feedStage ?? 7)));
  const feedY = trayElevation(nf - 1, trayCount);
  const { u2, u3 } = computeTeardownFactors(opts.explode ?? 0);
  const shellMode = opts.shellMode ?? 'cutaway';
  const trayExtractEnabled = opts.trayExtractEnabled ?? true;

  const feedShiftX = -0.68 * u2;
  const condShiftX = 0.72 * u2;
  const condShiftY = 0.34 * u2;
  const drumShiftX = 0.92 * u2;
  const drumShiftY = 0.05 * u2;
  const rebShiftX = 0.78 * u2;
  const rebShiftY = -0.06 * u2;

  const staticTargets: SpatialTarget[] = [
    {
      id: 'tower_shell',
      tag: 'T-101',
      title: 'Distillation Column Vessel & Skirt',
      category: 'vessel',
      subsystem: 'column',
      anchor: [0, 2.98, 0],
      boundsSize: [1.12, 5.1, 1.12],
      viewNormal: [0.16, 0.04, 0.99],
      focusPadding: 1.32,
      fov: 35,
      calloutOffset: [0.58, 0.42, 0.24],
      aliases: ['t-101', 't101', 'tower', 'column', 'column shell', 'vessel', 'skirt', 'shell'],
      isPrimaryTag: true,
    },
    {
      id: 'feed_pump',
      tag: 'P-101',
      title: 'Centrifugal Feed Pump & Motor',
      category: 'valve_instrument',
      subsystem: 'feed_skid',
      anchor: [-1.82 + feedShiftX, 0.22, 0.06],
      boundsSize: [0.32, 0.28, 0.44],
      viewNormal: [-0.25, 0.34, 0.91],
      focusPadding: 2.2,
      fov: 34,
      calloutOffset: [0.18, 0.16, 0.14],
      aliases: ['p-101', 'p101', 'feed pump', 'centrifugal feed pump', 'suction pump', 'pump'],
    },
    {
      id: 'pi_102',
      tag: 'PI-102',
      title: 'Pump Discharge Pressure Gauge',
      category: 'valve_instrument',
      subsystem: 'feed_skid',
      anchor: [-1.82 + feedShiftX, 0.54, 0.06],
      boundsSize: [0.16, 0.18, 0.12],
      viewNormal: [-0.12, 0.18, 0.98],
      focusPadding: 2.5,
      fov: 34,
      calloutOffset: [0.14, 0.12, 0.12],
      aliases: ['pi-102', 'pi102', 'pump pressure gauge', 'pump discharge gauge', 'discharge pressure gauge', 'discharge gauge'],
    },
    {
      id: 'feed_preheater',
      tag: 'E-101',
      title: 'Inline Feed Preheater',
      category: 'vessel',
      subsystem: 'feed_skid',
      anchor: [-1.28 + feedShiftX, 0.34, 0.06],
      boundsSize: [0.62, 0.38, 0.34],
      viewNormal: [-0.18, 0.28, 0.94],
      focusPadding: 2.05,
      fov: 34,
      calloutOffset: [0.22, 0.2, 0.14],
      aliases: ['e-101', 'e101', 'preheater', 'feed preheater', 'inline preheater', 'feed heater', 'feed skid'],
      isPrimaryTag: true,
    },
    {
      id: 'ti_101',
      tag: 'TI-101',
      title: 'Feed Preheat Temp Indicator',
      category: 'valve_instrument',
      subsystem: 'feed_skid',
      anchor: [-1.16 + feedShiftX, 0.59, 0.1],
      boundsSize: [0.16, 0.18, 0.12],
      viewNormal: [-0.1, 0.18, 0.98],
      focusPadding: 2.5,
      fov: 34,
      calloutOffset: [0.14, 0.12, 0.12],
      aliases: ['ti-101', 'ti101', 'feed temperature gauge', 'temp indicator', 'temperature indicator', 'thermometer', 'temperature gauge'],
    },
    {
      id: 'feed_valve',
      tag: 'FV-101',
      title: 'Feed Inlet Handwheel Valve',
      category: 'valve_instrument',
      subsystem: 'feed_line',
      anchor: [-0.82 + feedShiftX, feedY - 0.32, 0.1],
      boundsSize: [0.22, 0.24, 0.24],
      viewNormal: [-0.3, 0.16, 0.94],
      focusPadding: 2.5,
      fov: 34,
      calloutOffset: [0.15, 0.11, 0.14],
      aliases: ['fv-101', 'fv101', 'inlet valve', 'feed inlet valve', 'feed valve', 'feed handwheel', 'feed control valve'],
    },
    {
      id: 'feed_nozzle',
      tag: 'F-101',
      title: 'Feed Nozzle & Internal Sparger',
      category: 'vessel',
      subsystem: 'feed_line',
      anchor: [-SHELL_R + feedShiftX, feedY, 0],
      boundsSize: [0.64, 0.34, 0.32],
      viewNormal: [-0.32, 0.14, 0.94],
      focusPadding: 2.15,
      fov: 34,
      calloutOffset: [0.2, 0.16, 0.14],
      aliases: ['f-101', 'f101', 'feed nozzle', 'feed sparger', 'sparger', 'inlet nozzle'],
      isPrimaryTag: true,
    },
    {
      id: 'pi_101',
      tag: 'PI-101',
      title: 'Overhead Vapor Pressure Gauge',
      category: 'valve_instrument',
      subsystem: 'condenser',
      anchor: [0.92 + condShiftX, 5.9 + condShiftY, 0.03],
      boundsSize: [0.16, 0.2, 0.12],
      viewNormal: [0.08, 0.06, 0.99],
      focusPadding: 2.5,
      fov: 34,
      calloutOffset: [0.13, 0.12, 0.12],
      aliases: ['pi-101', 'pi101', 'overhead pressure gauge', 'top pressure gauge', 'vapor pressure gauge', 'pressure gauge'],
    },
    {
      id: 'condenser',
      tag: 'E-102',
      title: 'Total Overhead Condenser',
      category: 'vessel',
      subsystem: 'condenser',
      anchor: [RACK_X + condShiftX, COND_Y + condShiftY, 0],
      boundsSize: [0.55, 0.56, 1.48],
      viewNormal: [0.46, 0.14, 0.88],
      focusPadding: 1.75,
      fov: 34,
      calloutOffset: [0.2, 0.22, 0.16],
      aliases: ['e-102', 'e102', 'condenser', 'overhead condenser', 'total condenser'],
      isPrimaryTag: true,
    },
    {
      id: 'cw_valve_in',
      tag: 'CWV-101',
      title: 'Cooling Water Supply Valve',
      category: 'valve_instrument',
      subsystem: 'condenser',
      anchor: [RACK_X + condShiftX, 4.125 + condShiftY, 0.72],
      boundsSize: [0.2, 0.22, 0.22],
      viewNormal: [0.24, -0.04, 0.97],
      focusPadding: 2.5,
      fov: 34,
      calloutOffset: [0.13, -0.1, 0.14],
      aliases: ['cwv-101', 'cwv101', 'cooling water supply valve', 'cooling water inlet valve', 'cw inlet valve', 'cw supply valve'],
    },
    {
      id: 'cw_valve_out',
      tag: 'CWV-102',
      title: 'Cooling Water Return Valve',
      category: 'valve_instrument',
      subsystem: 'condenser',
      anchor: [RACK_X + condShiftX, 4.825 + condShiftY, 0.72],
      boundsSize: [0.2, 0.22, 0.22],
      viewNormal: [0.24, 0.12, 0.96],
      focusPadding: 2.5,
      fov: 34,
      calloutOffset: [0.13, 0.12, 0.14],
      aliases: ['cwv-102', 'cwv102', 'cooling water return valve', 'cooling water outlet valve', 'cw return valve', 'cw outlet valve'],
    },
    {
      id: 'reflux_drum',
      tag: 'V-101',
      title: 'Reflux Accumulator Drum',
      category: 'vessel',
      subsystem: 'reflux_drum',
      anchor: [RACK_X + drumShiftX, DRUM_Y + drumShiftY, 0],
      boundsSize: [0.58, 0.56, 1.24],
      viewNormal: [0.45, 0.12, 0.88],
      focusPadding: 1.85,
      fov: 34,
      calloutOffset: [0.2, 0.2, 0.16],
      aliases: ['v-101', 'v101', 'reflux drum', 'accumulator', 'reflux accumulator', 'drum'],
      isPrimaryTag: true,
    },
    {
      id: 'lg_101',
      tag: 'LG-101',
      title: 'Reflux Drum Level Sight Glass',
      category: 'valve_instrument',
      subsystem: 'reflux_drum',
      anchor: [2.05 + drumShiftX, DRUM_Y + drumShiftY, 0.15],
      boundsSize: [0.16, 0.38, 0.16],
      viewNormal: [0.42, 0.1, 0.9],
      focusPadding: 2.4,
      fov: 34,
      calloutOffset: [0.13, 0.13, 0.14],
      aliases: ['lg-101', 'lg101', 'reflux sight glass', 'drum level glass', 'level sight glass', 'sight glass'],
    },
    {
      id: 'reflux_pump',
      tag: 'P-102',
      title: 'Centrifugal Reflux Pump',
      category: 'valve_instrument',
      subsystem: 'reflux_drum',
      anchor: [1.18 + drumShiftX, 3.04 + drumShiftY, 0],
      boundsSize: [0.38, 0.28, 0.26],
      viewNormal: [0.1, 0.15, 0.98],
      focusPadding: 2.3,
      fov: 34,
      calloutOffset: [0.14, -0.14, 0.14],
      aliases: ['p-102', 'p102', 'reflux pump', 'overhead pump'],
    },
    {
      id: 'reflux_valve',
      tag: 'LV-101',
      title: 'Reflux Return Handwheel Valve',
      category: 'valve_instrument',
      subsystem: 'reflux_drum',
      anchor: [1.1 + drumShiftX, 3.88 + drumShiftY, 0.04],
      boundsSize: [0.22, 0.24, 0.24],
      viewNormal: [0.14, 0.1, 0.98],
      focusPadding: 2.5,
      fov: 34,
      calloutOffset: [0.14, 0.12, 0.14],
      aliases: ['lv-101', 'lv101', 'reflux valve', 'reflux return valve', 'reflux handwheel'],
    },
    {
      id: 'distillate_valve',
      tag: 'DV-101',
      title: 'Distillate Product Valve',
      category: 'valve_instrument',
      subsystem: 'reflux_drum',
      anchor: [2.48 + drumShiftX, 2.86 + drumShiftY, 0.22],
      boundsSize: [0.2, 0.22, 0.22],
      viewNormal: [0.26, 0.1, 0.96],
      focusPadding: 2.5,
      fov: 34,
      calloutOffset: [0.06, 0.16, 0.14],
      aliases: ['dv-101', 'dv101', 'distillate valve', 'product valve', 'overhead valve', 'distillate product valve'],
    },
    {
      id: 'fi_101',
      tag: 'FI-101',
      title: 'Distillate Product Rotameter',
      category: 'valve_instrument',
      subsystem: 'takeoff',
      anchor: [2.48, 0.78, 0.24],
      boundsSize: [0.16, 0.38, 0.16],
      viewNormal: [0.28, 0.16, 0.95],
      focusPadding: 2.4,
      fov: 34,
      calloutOffset: [0.06, 0.17, 0.14],
      aliases: ['fi-101', 'fi101', 'distillate rotameter', 'distillate flow meter', 'rotameter', 'top rotameter'],
    },
    {
      id: 'reboiler',
      tag: 'E-103',
      title: 'TEMA-K Partial Kettle Reboiler',
      category: 'vessel',
      subsystem: 'reboiler',
      anchor: [1.74 + rebShiftX, 0.68 + rebShiftY, 0],
      boundsSize: [1.48, 0.92, 0.76],
      viewNormal: [0.2, 0.26, 0.94],
      focusPadding: 1.75,
      fov: 34,
      calloutOffset: [0.2, 0.26, 0.18],
      aliases: ['e-103', 'e103', 'reboiler', 'kettle reboiler', 'partial reboiler', 'kettle'],
      isPrimaryTag: true,
    },
    {
      id: 'steam_valve',
      tag: 'SV-101',
      title: 'Reboiler Heating Steam Valve',
      category: 'valve_instrument',
      subsystem: 'reboiler',
      anchor: [2.46 + rebShiftX, 1.04 + rebShiftY, 0.04],
      boundsSize: [0.22, 0.24, 0.22],
      viewNormal: [0.28, 0.18, 0.94],
      focusPadding: 2.5,
      fov: 34,
      calloutOffset: [0.06, 0.17, 0.14],
      aliases: ['sv-101', 'sv101', 'steam valve', 'heating steam valve', 'reboiler steam valve', 'steam handwheel'],
    },
    {
      id: 'lg_102',
      tag: 'LG-102',
      title: 'Reboiler Kettle Level Sight Glass',
      category: 'valve_instrument',
      subsystem: 'reboiler',
      anchor: [1.18 + rebShiftX, 0.76 + rebShiftY, 0.415],
      boundsSize: [0.16, 0.38, 0.16],
      viewNormal: [0.12, 0.18, 0.98],
      focusPadding: 2.4,
      fov: 34,
      calloutOffset: [0.13, 0.14, 0.14],
      aliases: ['lg-102', 'lg102', 'reboiler sight glass', 'kettle sight glass', 'kettle level glass'],
    },
    {
      id: 'bottoms_valve',
      tag: 'BV-101',
      title: 'Bottoms Product Control Valve',
      category: 'valve_instrument',
      subsystem: 'reboiler',
      anchor: [1.76 + rebShiftX, 0.26 + rebShiftY, 0.52],
      boundsSize: [0.22, 0.24, 0.22],
      viewNormal: [0.2, 0.38, 0.9],
      focusPadding: 2.5,
      fov: 34,
      calloutOffset: [0.13, 0.15, 0.14],
      aliases: ['bv-101', 'bv101', 'bottoms valve', 'bottoms product valve', 'bottom valve', 'toluene valve'],
    },
    {
      id: 'fi_102',
      tag: 'FI-102',
      title: 'Bottoms Product Rotameter',
      category: 'valve_instrument',
      subsystem: 'takeoff',
      anchor: [2.56, 0.42, 0.52],
      boundsSize: [0.16, 0.36, 0.16],
      viewNormal: [0.26, 0.3, 0.92],
      focusPadding: 2.4,
      fov: 34,
      calloutOffset: [0.06, 0.17, 0.14],
      aliases: ['fi-102', 'fi102', 'bottoms rotameter', 'bottoms flow meter', 'bottom rotameter'],
    },
  ];

  const midIdx = (trayCount - 1) / 2;
  const trayTargets: SpatialTarget[] = Array.from({ length: trayCount }, (_, i) => {
    const stageNum = i + 1;
    const id = `tray_${String(stageNum).padStart(2, '0')}`;
    const baseY = trayElevation(i, trayCount);
    const fanY = baseY + (midIdx - i) * 0.13 * u3;
    const extracted = trayExtractEnabled && shellMode !== 'assembled' && opts.selectedPartId === id;
    const zPos = 0.22 * u3 + (extracted ? 0.62 : 0);
    const isFeed = stageNum === nf;
    return {
      id,
      tag: isFeed ? `TRAY ${stageNum} (FEED)` : `TRAY ${stageNum}`,
      title: isFeed ? `Feed Sieve Tray ${stageNum}` : `Perforated Sieve Tray ${stageNum}`,
      category: 'internal',
      subsystem: 'trays',
      anchor: [0, fanY, zPos],
      boundsSize: [0.96, 0.28, 0.96],
      viewNormal: [0.22, 0.14, 0.96],
      focusPadding: 1.85,
      fov: 32,
      calloutOffset: [0.24, 0.12, 0.16],
      aliases: [
        `tray ${stageNum}`,
        `tray_${stageNum}`,
        `tray ${String(stageNum).padStart(2, '0')}`,
        `stage ${stageNum}`,
        `sieve tray ${stageNum}`,
        ...(isFeed ? ['feed tray', 'feed stage'] : []),
      ],
    };
  });

  return [...staticTargets, ...trayTargets];
}

export function computeCameraPoseFromTarget(
  target: SpatialTarget,
  fovDeg?: number,
): CameraPose {
  const fov = fovDeg ?? target.fov ?? 34;
  const fovRad = (fov * Math.PI) / 180;
  const maxDim = Math.max(target.boundsSize[0], target.boundsSize[1], target.boundsSize[2]);
  const rawDist = (maxDim / 2 / Math.tan(fovRad / 2)) * target.focusPadding;
  const distance = Math.max(1.05, Math.min(11.2, rawDist));

  const [nx, ny, nz] = target.viewNormal;
  const len = Math.hypot(nx, ny, nz) || 1;
  const dx = nx / len;
  const dy = ny / len;
  const dz = nz / len;

  const [ax, ay, az] = target.anchor;
  let py = Math.max(0.28, ay + dy * distance);
  if (ay < 0.8) {
    py = Math.max(py, ay + 0.06);
  }

  return {
    position: [ax + dx * distance, py, az + dz * distance],
    target: [ax, ay, az],
    fov,
  };
}

function canonicalTagKey(s: string): string {
  return s.toLowerCase().replace(/[\s_-]+/g, '');
}

export function resolveSpatialAlias(
  queryOrId: string,
  targets: ReadonlyArray<SpatialTarget>,
): SpatialTarget | null {
  const raw = queryOrId.trim().toLowerCase();
  if (!raw) return null;

  // 1. Exact ID
  const byId = targets.find((t) => t.id.toLowerCase() === raw);
  if (byId) return byId;

  // 2. Exact P&ID tag (with or without hyphen/space)
  const rawTagKey = canonicalTagKey(raw);
  const byTag = targets.find((t) => canonicalTagKey(t.tag) === rawTagKey);
  if (byTag) return byTag;

  // 3. Natural tray/stage expression (e.g. "sieve tray 7", "tray 07", "stage 3")
  const trayMatch = /^(?:sieve\s+)?(?:tray|stage)[\s_-]*0?(\d{1,2})$/i.exec(raw);
  if (trayMatch) {
    const id = `tray_${String(Number.parseInt(trayMatch[1], 10)).padStart(2, '0')}`;
    const trayHit = targets.find((t) => t.id === id);
    if (trayHit) return trayHit;
  }

  // 4. Exact alias
  const byAlias = targets.find((t) =>
    t.aliases.some((a) => a.toLowerCase() === raw || canonicalTagKey(a) === rawTagKey),
  );
  if (byAlias) return byAlias;

  // 5. Token/substring scoring across aliases, tag, title, id
  const tokens = raw.split(/[\s,./_-]+/).filter(Boolean);
  let best: SpatialTarget | null = null;
  let bestScore = 0;

  for (const t of targets) {
    const haystack = [t.id, t.tag, t.title, ...t.aliases].map((s) => s.toLowerCase());
    let score = 0;

    for (const h of haystack) {
      if (h === raw) score += 100;
      else if (h.includes(raw)) score += 35;
      else if (raw.includes(h) && h.length >= 4) score += 28;
    }

    if (tokens.length > 0) {
      let matchedTokens = 0;
      for (const tok of tokens) {
        if (haystack.some((h) => h.includes(tok))) {
          matchedTokens += 1;
        }
      }
      if (matchedTokens === tokens.length) {
        score += 24 + matchedTokens * 4;
      } else if (matchedTokens > 0) {
        score += matchedTokens * 5;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }

  return bestScore >= 18 ? best : null;
}

export function getDistillationPrimaryTags(
  targets: ReadonlyArray<SpatialTarget>,
): SpatialTarget[] {
  return targets.filter((t) => t.isPrimaryTag);
}

const SUBSYSTEM_BY_ID: Record<string, DistillationSubsystem> = {
  tower_shell: 'column',
  feed_pump: 'feed_skid',
  pi_102: 'feed_skid',
  feed_preheater: 'feed_skid',
  ti_101: 'feed_skid',
  feed_valve: 'feed_line',
  feed_nozzle: 'feed_line',
  pi_101: 'condenser',
  condenser: 'condenser',
  cw_valve_in: 'condenser',
  cw_valve_out: 'condenser',
  reflux_drum: 'reflux_drum',
  lg_101: 'reflux_drum',
  reflux_pump: 'reflux_drum',
  reflux_valve: 'reflux_drum',
  distillate_valve: 'reflux_drum',
  fi_101: 'takeoff',
  reboiler: 'reboiler',
  steam_valve: 'reboiler',
  lg_102: 'reboiler',
  bottoms_valve: 'reboiler',
  fi_102: 'takeoff',
};

export function getDistillationSubsystem(partId: string | null): DistillationSubsystem | null {
  if (!partId) return null;
  if (/^tray_\d{2}$/.test(partId)) return 'trays';
  return SUBSYSTEM_BY_ID[partId] ?? null;
}

export interface LiveAnchorPose {
  anchor: [number, number, number];
  ringRadius: number;
  ringRotation: [number, number, number];
}

export function computeDistillationLiveAnchor(
  partId: string | null,
  params: {
    stages: number;
    feedStage: number;
    u2: number;
    u3: number;
    extractZ?: number;
  },
): LiveAnchorPose | null {
  if (!partId) return null;

  const totalStages = Math.max(6, Math.min(20, Math.round(params.stages)));
  const trayCount = totalStages - 1;
  const nf = Math.max(2, Math.min(trayCount, Math.round(params.feedStage)));
  const feedY = trayElevation(nf - 1, trayCount);
  const { u2, u3 } = params;

  const trayMatch = /^tray_(\d{2})$/.exec(partId);
  if (trayMatch) {
    const idxZero = Math.max(0, Math.min(trayCount - 1, Number.parseInt(trayMatch[1], 10) - 1));
    const midIdx = (trayCount - 1) / 2;
    const baseY = trayElevation(idxZero, trayCount);
    const fanY = baseY + (midIdx - idxZero) * 0.13 * u3;
    const zPos = 0.22 * u3 + (params.extractZ ?? 0);
    return {
      anchor: [0, fanY + 0.015, zPos],
      ringRadius: SHELL_R + 0.08,
      ringRotation: [Math.PI / 2, 0, 0],
    };
  }

  switch (partId) {
    case 'tower_shell':
      return {
        anchor: [0, 1.12, 0],
        ringRadius: SHELL_R + 0.22,
        ringRotation: [Math.PI / 2, 0, 0],
      };
    case 'feed_pump':
      return {
        anchor: [-1.82 - 0.68 * u2, 0.22, 0.06],
        ringRadius: 0.2,
        ringRotation: [0, 0, 0],
      };
    case 'pi_102':
      return {
        anchor: [-1.82 - 0.68 * u2, 0.54, 0.08],
        ringRadius: 0.11,
        ringRotation: [0, 0, 0],
      };
    case 'feed_preheater':
      return {
        anchor: [-1.38 - 0.68 * u2, 0.36, 0.06],
        ringRadius: 0.34,
        ringRotation: [0, Math.PI / 2, 0],
      };
    case 'ti_101':
      return {
        anchor: [-1.16 - 0.68 * u2, 0.59, 0.12],
        ringRadius: 0.11,
        ringRotation: [0, 0, 0],
      };
    case 'feed_valve':
      return {
        anchor: [-0.82 - 0.68 * u2, feedY - 0.32, 0.1],
        ringRadius: 0.14,
        ringRotation: [0, 0, 0],
      };
    case 'feed_nozzle':
      return {
        anchor: [-SHELL_R - 0.14 - 0.68 * u2, feedY, 0],
        ringRadius: 0.22,
        ringRotation: [0, Math.PI / 2, 0],
      };
    case 'pi_101':
      return {
        anchor: [0.92 + 0.72 * u2, 5.9 + 0.34 * u2, 0.05],
        ringRadius: 0.12,
        ringRotation: [0, 0, 0],
      };
    case 'condenser':
      return {
        anchor: [RACK_X + 0.72 * u2, COND_Y + 0.34 * u2, 0],
        ringRadius: 0.34,
        ringRotation: [0, 0, 0],
      };
    case 'cw_valve_in':
      return {
        anchor: [RACK_X + 0.72 * u2, 4.125 + 0.34 * u2, 0.72],
        ringRadius: 0.13,
        ringRotation: [0, 0, 0],
      };
    case 'cw_valve_out':
      return {
        anchor: [RACK_X + 0.72 * u2, 4.825 + 0.34 * u2, 0.72],
        ringRadius: 0.13,
        ringRotation: [0, 0, 0],
      };
    case 'reflux_drum':
      return {
        anchor: [RACK_X + 0.92 * u2, DRUM_Y + 0.05 * u2, 0],
        ringRadius: 0.34,
        ringRotation: [0, 0, 0],
      };
    case 'lg_101':
      return {
        anchor: [2.05 + 0.92 * u2, DRUM_Y + 0.05 * u2, 0.15],
        ringRadius: 0.16,
        ringRotation: [0, 0, 0],
      };
    case 'reflux_pump':
      return {
        anchor: [1.18 + 0.92 * u2, 3.04 + 0.05 * u2, 0],
        ringRadius: 0.2,
        ringRotation: [0, Math.PI / 2, 0],
      };
    case 'reflux_valve':
      return {
        anchor: [1.1 + 0.92 * u2, 3.88 + 0.05 * u2, 0.04],
        ringRadius: 0.14,
        ringRotation: [0, 0, 0],
      };
    case 'distillate_valve':
      return {
        anchor: [2.48 + 0.92 * u2, 2.86 + 0.05 * u2, 0.22],
        ringRadius: 0.13,
        ringRotation: [0, 0, 0],
      };
    case 'fi_101':
      return {
        anchor: [2.48, 0.78, 0.24],
        ringRadius: 0.16,
        ringRotation: [0, 0, 0],
      };
    case 'reboiler':
      return {
        anchor: [1.72 + 0.78 * u2, REB_Y + 0.08 - 0.06 * u2, 0],
        ringRadius: 0.45,
        ringRotation: [0, Math.PI / 2, 0],
      };
    case 'steam_valve':
      return {
        anchor: [2.46 + 0.78 * u2, 1.04 - 0.06 * u2, 0.04],
        ringRadius: 0.14,
        ringRotation: [0, 0, 0],
      };
    case 'lg_102':
      return {
        anchor: [1.18 + 0.78 * u2, 0.76 - 0.06 * u2, 0.415],
        ringRadius: 0.16,
        ringRotation: [0, 0, 0],
      };
    case 'bottoms_valve':
      return {
        anchor: [1.76 + 0.78 * u2, 0.26 - 0.06 * u2, 0.52],
        ringRadius: 0.14,
        ringRotation: [Math.PI / 2, 0, 0],
      };
    case 'fi_102':
      return {
        anchor: [2.56, 0.42, 0.52],
        ringRadius: 0.16,
        ringRotation: [0, 0, 0],
      };
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// E-100 Shell & Tube Heat Exchanger Spatial Registry
// ---------------------------------------------------------------------------

const HX_SHELL_R = 0.305;
const HX_SHELL_HALF = 1.200;
const HX_AXIS_Y = 0.64;
const HX_SHEET_Z = 1.230;
const HX_FRONT_NOZZLE_Z = 1.431;
const HX_REAR_NOZZLE_Z = -1.388;

export interface HeatExchangerSpatialOptions {
  baffleCount?: number;
  tubePasses?: 1 | 2;
  explode?: number;
}

export function buildHeatExchangerSpatialTargets(
  opts: HeatExchangerSpatialOptions = {},
): SpatialTarget[] {
  const passes = opts.tubePasses ?? 2;
  const explode = opts.explode ?? 0;
  const { u1, u2, u3 } = computeTeardownFactors(explode);

  const headShiftZ = 0.38 * u1;
  const boltShiftZ = 0.56 * u1;
  const shellLiftY = 0.62 * u2;
  const bundlePullZ = 0.78 * u3;

  const outletZ = passes === 2 ? HX_FRONT_NOZZLE_Z + headShiftZ : HX_REAR_NOZZLE_Z;
  const outletY = HX_AXIS_Y + 0.38;

  return [
    {
      id: 'shell',
      tag: 'E-100 Shell',
      title: 'TEMA-E Carbon Steel Shell Barrel',
      category: 'vessel',
      subsystem: 'shell',
      anchor: [0, HX_AXIS_Y + shellLiftY, 0],
      boundsSize: [0.7, 0.7, 2.45],
      viewNormal: [0.76, 0.38, 0.65],
      focusPadding: 1.55,
      fov: 35,
      calloutOffset: [-0.28, 0.44, 0.18],
      aliases: ['shell', 'e-100', 'e100', 'barrel', 'casing'],
      isPrimaryTag: true,
    },
    {
      id: 'bundle',
      tag: 'Tube Bundle',
      title: 'Circular C12200 Copper Tube Bundle',
      category: 'internal',
      subsystem: 'bundle',
      anchor: [0, HX_AXIS_Y, bundlePullZ],
      boundsSize: [0.54, 0.54, 2.42],
      viewNormal: [0.82, 0.32, 0.52],
      focusPadding: 1.45,
      fov: 34,
      calloutOffset: [0.22, 0.36, 0.12],
      aliases: ['bundle', 'tube bundle', 'tubes', 'copper tubes', 'fouling', 'plugged tubes'],
      isPrimaryTag: true,
    },
    {
      id: 'baffles',
      tag: 'Segmental Baffles',
      title: 'Segmental Cross-Flow Baffles',
      category: 'internal',
      subsystem: 'bundle',
      anchor: [0, HX_AXIS_Y, bundlePullZ],
      boundsSize: [0.58, 0.58, 2.0],
      viewNormal: [0.86, 0.28, 0.34],
      focusPadding: 1.35,
      fov: 32,
      calloutOffset: [-0.26, 0.34, -0.1],
      aliases: ['baffle', 'baffles', 'segmental baffles', 'bell delaware', 'bypass'],
      isPrimaryTag: true,
    },
    {
      id: 'bonnet',
      tag: 'Channel Head',
      title: 'Front Bolted Channel Bonnet & Pass Partition',
      category: 'vessel',
      subsystem: 'head',
      anchor: [0, HX_AXIS_Y, HX_FRONT_NOZZLE_Z + headShiftZ],
      boundsSize: [0.8, 0.8, 0.44],
      viewNormal: [0.68, 0.34, 0.72],
      focusPadding: 1.5,
      fov: 32,
      calloutOffset: [0.24, 0.38, 0.14],
      aliases: ['bonnet', 'channel', 'front head', 'head', 'pass partition'],
      isPrimaryTag: true,
    },
    {
      id: 'rear_head',
      tag: 'Rear Head',
      title: 'Floating / Return Rear Bonnet',
      category: 'vessel',
      subsystem: 'head',
      anchor: [0, HX_AXIS_Y, HX_REAR_NOZZLE_Z],
      boundsSize: [0.8, 0.8, 0.4],
      viewNormal: [-0.65, 0.34, -0.7],
      focusPadding: 1.55,
      fov: 32,
      calloutOffset: [-0.22, 0.34, -0.14],
      aliases: ['rear head', 'rear bonnet', 'return head', 'floating head'],
    },
    {
      id: 'tubesheet_front',
      tag: 'Front Tubesheet',
      title: 'Front Forged Steel Tubesheet',
      category: 'internal',
      subsystem: 'bundle',
      anchor: [0, HX_AXIS_Y, HX_SHEET_Z + bundlePullZ],
      boundsSize: [0.8, 0.8, 0.14],
      viewNormal: [0.66, 0.28, 0.72],
      focusPadding: 1.45,
      fov: 32,
      calloutOffset: [0.24, 0.3, 0.08],
      aliases: ['tubesheet', 'front tubesheet', 'tube sheet', 'tube plate'],
    },
    {
      id: 'tubesheet_rear',
      tag: 'Rear Tubesheet',
      title: 'Rear Floating Tubesheet',
      category: 'internal',
      subsystem: 'bundle',
      anchor: [0, HX_AXIS_Y, -HX_SHEET_Z + bundlePullZ],
      boundsSize: [0.8, 0.8, 0.14],
      viewNormal: [0.66, 0.28, -0.72],
      focusPadding: 1.45,
      fov: 32,
      calloutOffset: [-0.24, 0.3, -0.08],
      aliases: ['rear tubesheet', 'floating tubesheet'],
    },
    {
      id: 'bolts',
      tag: 'Flange Studs',
      title: '18× M24 Alloy Steel Flange Studs',
      category: 'valve_instrument',
      subsystem: 'head',
      anchor: [0, HX_AXIS_Y + 0.352, HX_SHEET_Z + boltShiftZ],
      boundsSize: [0.82, 0.82, 0.22],
      viewNormal: [0.68, 0.38, 0.7],
      focusPadding: 1.55,
      fov: 32,
      calloutOffset: [0.22, 0.24, 0.14],
      aliases: ['bolts', 'studs', 'flange bolts', 'fasteners'],
    },
    {
      id: 'saddles',
      tag: 'Support Saddles',
      title: 'Welded Carbon-Steel Cradle Saddles',
      category: 'vessel',
      subsystem: 'supports',
      anchor: [0, 0.26, 0.58],
      boundsSize: [0.72, 0.45, 0.4],
      viewNormal: [0.72, 0.28, 0.65],
      focusPadding: 1.65,
      fov: 34,
      calloutOffset: [-0.26, 0.24, 0.12],
      aliases: ['saddle', 'saddles', 'supports', 'base', 'skid'],
    },
    {
      id: 'shell_inlet',
      tag: 'N-1 Shell In',
      title: 'Hot Toluene Shell Inlet Nozzle',
      category: 'valve_instrument',
      subsystem: 'nozzles',
      anchor: [0, HX_AXIS_Y + HX_SHELL_R + 0.14 + shellLiftY, 0.92],
      boundsSize: [0.28, 0.36, 0.28],
      viewNormal: [0.72, 0.42, 0.55],
      focusPadding: 1.65,
      fov: 32,
      calloutOffset: [0.2, 0.24, 0.08],
      aliases: ['shell inlet', 'hot inlet', 'toluene inlet', 'n-1', 'n1'],
      isPrimaryTag: true,
    },
    {
      id: 'shell_outlet',
      tag: 'N-2 Shell Out',
      title: 'Cooled Toluene Shell Outlet Nozzle',
      category: 'valve_instrument',
      subsystem: 'nozzles',
      anchor: [0, HX_AXIS_Y - HX_SHELL_R - 0.11 + shellLiftY, -0.92],
      boundsSize: [0.28, 0.34, 0.28],
      viewNormal: [0.74, -0.1, -0.62],
      focusPadding: 1.65,
      fov: 32,
      calloutOffset: [-0.2, -0.18, -0.08],
      aliases: ['shell outlet', 'hot outlet', 'toluene outlet', 'n-2', 'n2'],
      isPrimaryTag: true,
    },
    {
      id: 'tube_inlet',
      tag: 'N-3 CW In',
      title: 'Cooling Water Tube Inlet Nozzle',
      category: 'valve_instrument',
      subsystem: 'nozzles',
      anchor: [0, HX_AXIS_Y - 0.38, HX_FRONT_NOZZLE_Z + headShiftZ],
      boundsSize: [0.28, 0.34, 0.28],
      viewNormal: [0.68, 0.2, 0.72],
      focusPadding: 1.65,
      fov: 32,
      calloutOffset: [0.22, -0.18, 0.1],
      aliases: ['tube inlet', 'cw inlet', 'cooling water inlet', 'cold inlet', 'n-3', 'n3'],
      isPrimaryTag: true,
    },
    {
      id: 'tube_outlet',
      tag: 'N-4 CW Out',
      title: 'Cooling Water Tube Outlet Nozzle',
      category: 'valve_instrument',
      subsystem: 'nozzles',
      anchor: [0, outletY, outletZ],
      boundsSize: [0.28, 0.34, 0.28],
      viewNormal: [0.68, 0.4, passes === 2 ? 0.65 : -0.65],
      focusPadding: 1.65,
      fov: 32,
      calloutOffset: [0.22, 0.22, 0.08],
      aliases: ['tube outlet', 'cw outlet', 'cooling water outlet', 'cold outlet', 'n-4', 'n4'],
      isPrimaryTag: true,
    },
    {
      id: 'ti_201',
      tag: 'TI-201',
      title: 'Shell Outlet Temperature Indicator',
      category: 'valve_instrument',
      subsystem: 'instrumentation',
      anchor: [0.075, HX_AXIS_Y + 0.39 + shellLiftY, -0.62],
      boundsSize: [0.2, 0.24, 0.2],
      viewNormal: [0.76, 0.4, -0.5],
      focusPadding: 1.75,
      fov: 30,
      calloutOffset: [0.18, 0.2, -0.06],
      aliases: ['ti-201', 'ti201', 'thermometer', 'temperature gauge', 'outlet temp'],
    },
    {
      id: 'pi_201',
      tag: 'PI-201',
      title: 'Shell Differential Pressure Indicator',
      category: 'valve_instrument',
      subsystem: 'instrumentation',
      anchor: [0.075, HX_AXIS_Y + 0.39 + shellLiftY, 0.62],
      boundsSize: [0.2, 0.24, 0.2],
      viewNormal: [0.76, 0.4, 0.5],
      focusPadding: 1.75,
      fov: 30,
      calloutOffset: [0.18, 0.2, 0.06],
      aliases: ['pi-201', 'pi201', 'pressure gauge', 'dp gauge', 'shell dp'],
    },
  ];
}

export function getHeatExchangerSubsystem(partId: string | null): HeatExchangerSubsystem | null {
  if (!partId) return null;
  const targets = buildHeatExchangerSpatialTargets();
  return (targets.find((t) => t.id === partId)?.subsystem as HeatExchangerSubsystem) ?? null;
}

export function computeHeatExchangerLiveAnchor(
  partId: string | null,
  params: { u1: number; u2: number; u3: number; tubePasses?: 1 | 2 },
): LiveAnchorPose | null {
  if (!partId) return null;
  const { u1, u2, u3, tubePasses = 2 } = params;
  const headShiftZ = 0.38 * u1;
  const boltShiftZ = 0.56 * u1;
  const shellLiftY = 0.62 * u2;
  const bundlePullZ = 0.78 * u3;

  switch (partId) {
    case 'shell':
      return {
        anchor: [0, HX_AXIS_Y + shellLiftY, 0],
        ringRadius: 0.42,
        ringRotation: [0, 0, 0],
      };
    case 'bundle':
      return {
        anchor: [0, HX_AXIS_Y, bundlePullZ],
        ringRadius: 0.34,
        ringRotation: [0, 0, 0],
      };
    case 'baffles':
      return {
        anchor: [0, HX_AXIS_Y, bundlePullZ],
        ringRadius: 0.36,
        ringRotation: [0, 0, 0],
      };
    case 'bonnet':
      return {
        anchor: [0, HX_AXIS_Y, HX_FRONT_NOZZLE_Z + headShiftZ],
        ringRadius: 0.38,
        ringRotation: [0, 0, 0],
      };
    case 'rear_head':
      return {
        anchor: [0, HX_AXIS_Y, HX_REAR_NOZZLE_Z],
        ringRadius: 0.38,
        ringRotation: [0, 0, 0],
      };
    case 'tubesheet_front':
      return {
        anchor: [0, HX_AXIS_Y, HX_SHEET_Z + bundlePullZ],
        ringRadius: 0.41,
        ringRotation: [0, 0, 0],
      };
    case 'tubesheet_rear':
      return {
        anchor: [0, HX_AXIS_Y, -HX_SHEET_Z + bundlePullZ],
        ringRadius: 0.41,
        ringRotation: [0, 0, 0],
      };
    case 'bolts':
      return {
        anchor: [0, HX_AXIS_Y, HX_SHEET_Z + boltShiftZ],
        ringRadius: 0.42,
        ringRotation: [0, 0, 0],
      };
    case 'saddles':
      return {
        anchor: [0, 0.26, 0.58],
        ringRadius: 0.36,
        ringRotation: [Math.PI / 2, 0, 0],
      };
    case 'shell_inlet':
      return {
        anchor: [0, HX_AXIS_Y + HX_SHELL_R + 0.14 + shellLiftY, 0.92],
        ringRadius: 0.16,
        ringRotation: [Math.PI / 2, 0, 0],
      };
    case 'shell_outlet':
      return {
        anchor: [0, HX_AXIS_Y - HX_SHELL_R - 0.11 + shellLiftY, -0.92],
        ringRadius: 0.16,
        ringRotation: [Math.PI / 2, 0, 0],
      };
    case 'tube_inlet':
      return {
        anchor: [0, HX_AXIS_Y - 0.38, HX_FRONT_NOZZLE_Z + headShiftZ],
        ringRadius: 0.15,
        ringRotation: [Math.PI / 2, 0, 0],
      };
    case 'tube_outlet':
      return {
        anchor: [
          0,
          HX_AXIS_Y + 0.38,
          tubePasses === 2 ? HX_FRONT_NOZZLE_Z + headShiftZ : HX_REAR_NOZZLE_Z,
        ],
        ringRadius: 0.15,
        ringRotation: [Math.PI / 2, 0, 0],
      };
    case 'ti_201':
      return {
        anchor: [0.075, HX_AXIS_Y + 0.39 + shellLiftY, -0.62],
        ringRadius: 0.11,
        ringRotation: [0, 0, 0],
      };
    case 'pi_201':
      return {
        anchor: [0.075, HX_AXIS_Y + 0.39 + shellLiftY, 0.62],
        ringRadius: 0.11,
        ringRotation: [0, 0, 0],
      };
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// R-100 Jacketed Exothermic CSTR Spatial Registry (21 P&ID Hardware Anchors)
// ---------------------------------------------------------------------------

export interface CstrSpatialOptions {
  explode?: number;
  bafflesInstalled?: boolean;
  shellMode?: ShellMode;
}

export function buildCstrSpatialTargets(
  opts: CstrSpatialOptions = {},
): SpatialTarget[] {
  const { u1, u2, u3 } = computeTeardownFactors(opts.explode ?? 0);
  const platformShiftX = -0.95 * u1;
  const feedShiftX = -0.68 * u1;
  const coolantShiftX = 0.72 * u1;
  const pumpShiftX = 0.55 * u1;
  const pumpShiftZ = 0.35 * u1;
  const topHeadLiftY = 0.82 * u2;
  const jacketDropY = -0.58 * u2;
  const driveLiftY = topHeadLiftY + 0.58 * u3;
  const sealLiftY = topHeadLiftY + 0.25 * u3;
  const baffleOut = 0.24 * u3;
  const internOut = 0.26 * u3;
  const spiralShiftX = 0.22 * u3;

  return [
    {
      id: 'vessel_shell',
      tag: 'R-100',
      title: '316L ASME VIII Reactor Vessel & Legs',
      category: 'vessel',
      subsystem: 'vessel',
      anchor: [0, 1.96, 0],
      boundsSize: [1.65, 2.55, 1.65],
      viewNormal: [0.58, 0.3, 0.76],
      focusPadding: 1.48,
      fov: 36,
      calloutOffset: [-0.36, 0.42, 0.26],
      aliases: ['r-100', 'r100', 'reactor', 'vessel', 'shell', 'cstr', 'tank', '316l'],
      isPrimaryTag: true,
    },
    {
      id: 'cooling_jacket',
      tag: 'J-100',
      title: 'SA-516-70 Annular Cooling Jacket',
      category: 'vessel',
      subsystem: 'jacket',
      anchor: [0.58, 1.72 + jacketDropY, 0.42],
      boundsSize: [1.68, 2.05, 1.68],
      viewNormal: [0.76, 0.22, 0.61],
      focusPadding: 1.42,
      fov: 35,
      calloutOffset: [0.34, 0.24, 0.16],
      aliases: ['j-100', 'j100', 'jacket', 'cooling jacket', 'annular jacket', 'outer jacket'],
      isPrimaryTag: true,
    },
    {
      id: 'spiral_baffle',
      tag: 'SB-100',
      title: '6.2-Turn Helical Spiral Jacket Baffle',
      category: 'internal',
      subsystem: 'jacket',
      anchor: [0.54 + spiralShiftX, 1.84, 0.48],
      boundsSize: [1.55, 1.65, 1.55],
      viewNormal: [0.74, 0.18, 0.65],
      focusPadding: 1.38,
      fov: 33,
      calloutOffset: [0.28, 0.28, 0.14],
      aliases: ['sb-100', 'sb100', 'spiral baffle', 'helical baffle', 'fouling', 'jacket channel'],
    },
    {
      id: 'agitator_drive',
      tag: 'M-100',
      title: 'TEFC Finned Agitator Drive Motor',
      category: 'vessel',
      subsystem: 'agitator',
      anchor: [-0.38, 3.8 + driveLiftY, -0.02],
      boundsSize: [0.68, 0.56, 0.56],
      viewNormal: [-0.35, 0.34, 0.87],
      focusPadding: 1.85,
      fov: 33,
      calloutOffset: [-0.26, 0.24, 0.14],
      aliases: ['m-100', 'm100', 'motor', 'drive', 'agitator motor', 'tefc motor'],
      isPrimaryTag: true,
    },
    {
      id: 'gearbox',
      tag: 'GB-100',
      title: 'Helical Bevel Gearbox & Lantern Coupling',
      category: 'vessel',
      subsystem: 'agitator',
      anchor: [0, 3.6 + driveLiftY, 0],
      boundsSize: [0.52, 0.55, 0.52],
      viewNormal: [0.62, 0.28, 0.73],
      focusPadding: 1.85,
      fov: 32,
      calloutOffset: [0.24, 0.24, 0.12],
      aliases: ['gb-100', 'gb100', 'gearbox', 'reducer', 'lantern pedestal', 'coupling'],
    },
    {
      id: 'mechanical_seal',
      tag: 'MS-100',
      title: 'Double Mechanical Cartridge Seal',
      category: 'valve_instrument',
      subsystem: 'agitator',
      anchor: [0, 3.3 + sealLiftY, 0],
      boundsSize: [0.34, 0.26, 0.34],
      viewNormal: [0.55, 0.26, 0.79],
      focusPadding: 2.0,
      fov: 31,
      calloutOffset: [0.22, 0.14, 0.12],
      aliases: ['ms-100', 'ms100', 'mechanical seal', 'shaft seal', 'cartridge seal'],
    },
    {
      id: 'seal_pot',
      tag: 'SP-100',
      title: 'API Plan 53A Pressurized Seal Pot',
      category: 'valve_instrument',
      subsystem: 'agitator',
      anchor: [-0.56, 3.4 + sealLiftY, 0.3],
      boundsSize: [0.26, 0.42, 0.26],
      viewNormal: [-0.35, 0.24, 0.9],
      focusPadding: 2.05,
      fov: 31,
      calloutOffset: [-0.22, 0.18, 0.12],
      aliases: ['sp-100', 'sp100', 'seal pot', 'plan 53a', 'barrier pot'],
    },
    {
      id: 'impellers',
      tag: 'AG-100',
      title: 'Dual Impellers (Rushton + 45° PBT)',
      category: 'internal',
      subsystem: 'agitator',
      anchor: [0, 1.58 + driveLiftY, 0],
      boundsSize: [0.64, 1.05, 0.64],
      viewNormal: [0.64, 0.2, 0.74],
      focusPadding: 1.48,
      fov: 32,
      calloutOffset: [0.28, 0.24, 0.18],
      aliases: ['ag-100', 'ag100', 'impeller', 'impellers', 'rushton', 'pbt', 'turbine', 'blade', 'agitator'],
    },
    {
      id: 'wall_baffles',
      tag: 'BF-100',
      title: '4× Removable Offset Wall Baffles',
      category: 'internal',
      subsystem: 'vessel',
      anchor: [-0.44 - baffleOut, 1.85, 0.44 + baffleOut],
      boundsSize: [0.98, 1.52, 0.98],
      viewNormal: [0.68, 0.22, 0.7],
      focusPadding: 1.45,
      fov: 33,
      calloutOffset: [-0.22, 0.3, 0.14],
      aliases: ['bf-100', 'bf100', 'baffle', 'baffles', 'wall baffles', 'vortex'],
    },
    {
      id: 'manway',
      tag: 'MW-100',
      title: '18" Bolted Hinged Davit Manway',
      category: 'vessel',
      subsystem: 'top_head',
      anchor: [0.38, 3.16 + topHeadLiftY, 0.28],
      boundsSize: [0.46, 0.3, 0.46],
      viewNormal: [0.66, 0.42, 0.62],
      focusPadding: 1.9,
      fov: 32,
      calloutOffset: [0.22, 0.22, 0.14],
      aliases: ['mw-100', 'mw100', 'manway', 'hatch', 'davit', 'inspection port'],
    },
    {
      id: 'feed_diptube',
      tag: 'N-1',
      title: 'Submerged PO/H₂O Feed Dip-Tube',
      category: 'internal',
      subsystem: 'feed_skid',
      anchor: [-0.46 - internOut, 2.25 + topHeadLiftY, 0.02],
      boundsSize: [0.32, 1.85, 0.32],
      viewNormal: [0.64, 0.18, 0.74],
      focusPadding: 1.45,
      fov: 33,
      calloutOffset: [-0.24, 0.22, 0.14],
      aliases: ['n-1', 'n1', 'dip tube', 'diptube', 'feed tube', 'feed nozzle', 'sparger'],
    },
    {
      id: 'feed_valve',
      tag: 'FV-100',
      title: 'Pneumatic Feed Control Valve',
      category: 'valve_instrument',
      subsystem: 'feed_skid',
      anchor: [-1.22 + feedShiftX, 1.56, 0.02],
      boundsSize: [0.34, 0.42, 0.3],
      viewNormal: [-0.28, 0.24, 0.93],
      focusPadding: 2.1,
      fov: 33,
      calloutOffset: [-0.2, 0.22, 0.12],
      aliases: ['fv-100', 'fv100', 'feed valve', 'inlet valve', 'feed control'],
    },
    {
      id: 'psv_relief',
      tag: 'PSV-100',
      title: 'Spring Safety Relief Valve & Rupture Disc',
      category: 'valve_instrument',
      subsystem: 'safety',
      anchor: [-0.14, 3.68 + topHeadLiftY, -0.42],
      boundsSize: [0.38, 0.96, 0.38],
      viewNormal: [0.58, 0.36, 0.73],
      focusPadding: 1.75,
      fov: 33,
      calloutOffset: [-0.22, 0.28, 0.12],
      aliases: ['psv-100', 'psv100', 'pse-100', 'psv', 'relief valve', 'safety valve', 'rupture disc', 'vent stack'],
      isPrimaryTag: true,
    },
    {
      id: 'n2_blanket',
      tag: 'PCV-100',
      title: 'Nitrogen Pad Blanket Regulator',
      category: 'valve_instrument',
      subsystem: 'top_head',
      anchor: [0.18, 3.28 + topHeadLiftY, -0.46],
      boundsSize: [0.24, 0.28, 0.24],
      viewNormal: [0.56, 0.34, 0.75],
      focusPadding: 2.15,
      fov: 32,
      calloutOffset: [0.2, 0.2, 0.08],
      aliases: ['pcv-100', 'pcv100', 'nitrogen', 'n2 blanket', 'blanket regulator', 'pad pressure'],
    },
    {
      id: 'thermowell',
      tag: 'TT-100',
      title: 'RTD Transmitter & Submerged Thermowell',
      category: 'valve_instrument',
      subsystem: 'top_head',
      anchor: [0.02, 2.92 + topHeadLiftY, -0.48 - internOut],
      boundsSize: [0.22, 1.55, 0.22],
      viewNormal: [0.58, 0.24, 0.78],
      focusPadding: 1.65,
      fov: 33,
      calloutOffset: [0.22, 0.24, 0.08],
      aliases: ['tt-100', 'tt100', 'thermowell', 'temperature transmitter', 'rtd', 'temperature sensor'],
    },
    {
      id: 'pressure_gauge',
      tag: 'PI-100',
      title: 'Headspace Bourdon Pressure Gauge',
      category: 'valve_instrument',
      subsystem: 'safety',
      anchor: [-0.22, 3.46 + topHeadLiftY, -0.26],
      boundsSize: [0.18, 0.24, 0.18],
      viewNormal: [0.42, 0.26, 0.87],
      focusPadding: 2.3,
      fov: 32,
      calloutOffset: [-0.18, 0.18, 0.12],
      aliases: ['pi-100', 'pi100', 'pressure gauge', 'bourdon gauge', 'manometer'],
    },
    {
      id: 'level_glass',
      tag: 'LG-100',
      title: 'Armored Sight Level Gauge',
      category: 'valve_instrument',
      subsystem: 'vessel',
      anchor: [-0.78, 1.92, 0.36],
      boundsSize: [0.22, 1.18, 0.22],
      viewNormal: [-0.52, 0.16, 0.84],
      focusPadding: 1.75,
      fov: 33,
      calloutOffset: [-0.24, 0.22, 0.16],
      aliases: ['lg-100', 'lg100', 'level gauge', 'sight glass', 'level indicator'],
    },
    {
      id: 'coolant_valve',
      tag: 'TV-100',
      title: 'Pneumatic Jacket Coolant Valve',
      category: 'valve_instrument',
      subsystem: 'coolant_skid',
      anchor: [1.36 + coolantShiftX, 1.14, -0.38],
      boundsSize: [0.36, 0.48, 0.32],
      viewNormal: [0.58, 0.26, 0.77],
      focusPadding: 2.05,
      fov: 33,
      calloutOffset: [0.22, 0.24, 0.12],
      aliases: ['tv-100', 'tv100', 'coolant valve', 'jacket valve', 'tic-100', 'control valve', 'pid valve'],
      isPrimaryTag: true,
    },
    {
      id: 'bottom_valve',
      tag: 'XV-100',
      title: 'Flush-Bottom Y-Body Tank Outlet Valve',
      category: 'valve_instrument',
      subsystem: 'discharge',
      anchor: [0.1, 0.46, 0.12],
      boundsSize: [0.34, 0.36, 0.34],
      viewNormal: [0.58, 0.22, 0.78],
      focusPadding: 2.05,
      fov: 32,
      calloutOffset: [-0.22, 0.2, 0.18],
      aliases: ['xv-100', 'xv100', 'bottom valve', 'drain valve', 'flush valve', 'outlet valve'],
    },
    {
      id: 'product_pump',
      tag: 'P-103',
      title: 'Centrifugal PG Product Transfer Pump',
      category: 'valve_instrument',
      subsystem: 'discharge',
      anchor: [0.36 + pumpShiftX, 0.24, 1.08 + pumpShiftZ],
      boundsSize: [0.46, 0.34, 0.46],
      viewNormal: [0.54, 0.32, 0.78],
      focusPadding: 1.95,
      fov: 33,
      calloutOffset: [0.24, 0.22, 0.16],
      aliases: ['p-103', 'p103', 'product pump', 'transfer pump', 'discharge pump', 'pump'],
      isPrimaryTag: true,
    },
    {
      id: 'platform',
      tag: 'PLAT-100',
      title: 'Operator Grating Mezzanine & Ladder',
      category: 'vessel',
      subsystem: 'platform',
      anchor: [-1.48 + platformShiftX, 2.55, -0.58],
      boundsSize: [1.6, 2.8, 1.2],
      viewNormal: [-0.48, 0.34, 0.81],
      focusPadding: 1.45,
      fov: 36,
      calloutOffset: [-0.28, 0.36, 0.18],
      aliases: ['plat-100', 'platform', 'mezzanine', 'catwalk', 'ladder', 'grating', 'handrail'],
    },
  ];
}

export function getCstrSubsystem(partId: string | null): CstrSubsystem | null {
  if (!partId) return null;
  const targets = buildCstrSpatialTargets();
  return (targets.find((t) => t.id === partId)?.subsystem as CstrSubsystem) ?? null;
}

export function computeCstrLiveAnchor(
  partId: string | null,
  params: { u1: number; u2: number; u3: number },
): LiveAnchorPose | null {
  if (!partId) return null;
  const targets = buildCstrSpatialTargets({
    explode:
      params.u3 > 0
        ? 0.65 + params.u3 * 0.35
        : params.u2 > 0
          ? 0.3 + params.u2 * 0.4
          : params.u1 * 0.35,
  });
  const found = targets.find((t) => t.id === partId);
  if (!found) return null;

  const isVesselRing =
    partId === 'vessel_shell' ||
    partId === 'cooling_jacket' ||
    partId === 'spiral_baffle' ||
    partId === 'wall_baffles';
  const ringRadius = isVesselRing
    ? 0.84
    : partId === 'impellers' || partId === 'platform'
      ? 0.34
      : partId === 'agitator_drive' || partId === 'gearbox' || partId === 'manway'
        ? 0.24
        : 0.15;

  return {
    anchor: found.anchor,
    ringRadius,
    ringRotation:
      partId === 'cooling_jacket' ||
      partId === 'vessel_shell' ||
      partId === 'impellers' ||
      partId === 'manway' ||
      partId === 'mechanical_seal'
        ? [Math.PI / 2, 0, 0]
        : [0, 0, 0],
  };
}

