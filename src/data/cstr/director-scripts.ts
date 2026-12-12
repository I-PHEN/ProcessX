import type { DirectorBeat, DirectorScript } from '@/lib/arena/directorTypes';
import type { CstrGibbsDemoBeatAction } from '@/lib/cstr/gibbs';
import {
  BASELINE_CSTR_INPUT,
  type CstrInput,
  type CstrResult,
} from '@/lib/cstr/schema';

export type CstrDirectorBeat = DirectorBeat<CstrInput, CstrResult>;
export type CstrDirectorScript = DirectorScript<CstrInput, CstrResult>;

export const CSTR_DIRECTOR_SCRIPTS: CstrDirectorScript[] = [
  {
    id: 'ch1_anatomy',
    chapterIndex: 0,
    title: 'ASME VIII Jacketed Reactor Anatomy',
    source: 'guide',
    beats: [
      {
        id: 'beat_01_stepped_cutaway',
        title: 'Stepped Double-Wall Shell & Spiral Jacket',
        audioKey: 'ch1_anatomy/beat_01_stepped_cutaway',
        targetPartId: 'cooling_jacket',
        cameraPreset: 'overview',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: false, heatPath: false, explode: 0 },
        workbenchTab: 'operate',
        inputPatch: { ...BASELINE_CSTR_INPUT },
        buildNarration: ({ result }) =>
          `R-100 pairs an 8-millimeter 316L stainless inner vessel with an outer SA-516-70 cooling jacket across 9.20 square meters, holding ${result.tempC.toFixed(1)} degrees Celsius at ${(result.conversion * 100).toFixed(1)} percent conversion.`,
      },
      {
        id: 'beat_02_skids_platform',
        title: 'Stage 1: Operator Mezzanine & Process Skids',
        audioKey: 'ch1_anatomy/beat_02_skids_platform',
        targetPartId: 'platform',
        cameraPreset: 'overview',
        viewMode: 'overview',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: false, heatPath: false, explode: 0.35 },
        workbenchTab: 'operate',
        buildNarration: () =>
          'Stage one slides the operator grating mezzanine, feed control skid FV-100, jacket coolant skid TV-100, and bottom transfer pump P-103 clear while unbolting the 24 main flange studs.',
      },
      {
        id: 'beat_03_head_jacket',
        title: 'Stage 2: Top Head Lift & Spiral Jacket Drop',
        audioKey: 'ch1_anatomy/beat_03_head_jacket',
        targetPartId: 'spiral_baffle',
        cameraPreset: 'jacket',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: false, heatPath: false, explode: 0.7 },
        workbenchTab: 'operate',
        buildNarration: ({ result }) =>
          `Stage two lifts the top ellipsoidal head and lowers the outer jacket barrel to expose all 6.2 turns of spiral baffle SB-100, guiding coolant at ${result.heatTransfer.jacketVelocityMs.toFixed(2)} meters per second.`,
      },
      {
        id: 'beat_04_internals_fan',
        title: 'Stage 3: Dual Impellers & Baffle Extraction',
        audioKey: 'ch1_anatomy/beat_04_internals_fan',
        targetPartId: 'impellers',
        cameraPreset: 'internals',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: false, heatPath: false, explode: 1.0 },
        workbenchTab: 'operate',
        buildNarration: ({ result }) =>
          `Stage three elevates the TEFC motor, helical bevel gearbox, Plan 53A mechanical seal, and dual Rushton plus 45-degree PBT turbines spinning at ${result.actualRpm.toFixed(0)} RPM while fanning out the four wall baffles.`,
      },
    ],
  },
  {
    id: 'ch2_van_heerden',
    chapterIndex: 1,
    title: 'Van Heerden Multiplicity & Ignition',
    source: 'guide',
    beats: [
      {
        id: 'beat_01_ignited',
        title: 'Upper Ignited Production Branch',
        audioKey: 'ch2_van_heerden/beat_01_ignited',
        targetPartId: 'feed_diptube',
        cameraPreset: 'internals',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'conversion',
        overlays: { flowPath: true, heatPath: false, explode: 0 },
        workbenchTab: 'van_heerden',
        inputPatch: { ...BASELINE_CSTR_INPUT, branchPreference: 'ignited' },
        buildNarration: ({ result }) =>
          `On the ignited branch at ${result.tempC.toFixed(1)} degrees Celsius, exothermic generation of ${result.qGenKW.toFixed(0)} kilowatts balances heat removal cleanly at ${(result.conversion * 100).toFixed(1)} percent PO conversion.`,
      },
      {
        id: 'beat_02_extinguished',
        title: 'Cold Extinguished Branch & Washout',
        audioKey: 'ch2_van_heerden/beat_02_extinguished',
        targetPartId: 'vessel_shell',
        cameraPreset: 'overview',
        viewMode: 'overview',
        shellMode: 'cutaway',
        colorMode: 'conversion',
        overlays: { flowPath: true, heatPath: false, explode: 0 },
        workbenchTab: 'van_heerden',
        inputPatch: {
          ...BASELINE_CSTR_INPUT,
          branchPreference: 'extinguished',
          coolantFlowKgS: 10.5,
          feedTempC: 14.0,
        },
        buildNarration: ({ result }) =>
          `Below the ~50 degree saddle threshold, identical equipment settles on the extinguished branch at just ${result.tempC.toFixed(1)} degrees Celsius with ${(result.conversion * 100).toFixed(1)} percent conversion — almost pure unreacted washout.`,
      },
      {
        id: 'beat_03_reignite',
        title: 'Re-Igniting Into the Spec Window',
        audioKey: 'ch2_van_heerden/beat_03_reignite',
        targetPartId: 'vessel_shell',
        cameraPreset: 'overview',
        viewMode: 'overview',
        shellMode: 'cutaway',
        colorMode: 'temperature',
        overlays: { flowPath: true, heatPath: false, explode: 0 },
        workbenchTab: 'van_heerden',
        inputPatch: { ...BASELINE_CSTR_INPUT },
        buildNarration: ({ result }) =>
          `Restoring ignition lifts R-100 back onto the upper stable branch at ${result.tempC.toFixed(1)} degrees Celsius inside the 55 to 82 degree production spec window.`,
      },
    ],
  },
  {
    id: 'ch3_mixing_vortex',
    chapterIndex: 2,
    title: 'Dual-Impeller Mixing & Baffle Vortex',
    source: 'guide',
    beats: [
      {
        id: 'beat_01_baffled',
        title: 'Baffled Dual-Impeller Recirculation',
        audioKey: 'ch3_mixing_vortex/beat_01_baffled',
        targetPartId: 'impellers',
        cameraPreset: 'internals',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: true, heatPath: false, explode: 0 },
        workbenchTab: 'van_heerden',
        inputPatch: { ...BASELINE_CSTR_INPUT, agitatorRpm: 140, bafflesInstalled: true },
        buildNarration: ({ result }) =>
          `With four wall baffles BF-100 installed at ${result.actualRpm.toFixed(0)} RPM, the upper PBT feeds the lower Rushton radial jet for a ${result.mixing.blendTime95Sec.toFixed(1)}-second blend time and ${result.heatTransfer.hiWm2K.toFixed(0)} watts per square meter Kelvin wall film.`,
      },
      {
        id: 'beat_02_unbaffled',
        title: 'Unbaffled Rankine Vortex & Swirl Collapse',
        audioKey: 'ch3_mixing_vortex/beat_02_unbaffled',
        targetPartId: 'wall_baffles',
        cameraPreset: 'internals',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: true, heatPath: false, explode: 0 },
        workbenchTab: 'van_heerden',
        inputPatch: { ...BASELINE_CSTR_INPUT, agitatorRpm: 205, bafflesInstalled: false },
        buildNarration: ({ result }) =>
          `Removing wall baffles drops power number 56 percent into solid-body swirl, plunging a ${(result.mixing.vortexDepthM * 100).toFixed(0)}-centimeter Rankine vortex funnel while stretching blend time to ${result.mixing.blendTime95Sec.toFixed(1)} seconds.`,
      },
      {
        id: 'beat_03_trip',
        title: 'Agitator Trip & Unmixed Hotspot',
        audioKey: 'ch3_mixing_vortex/beat_03_trip',
        targetPartId: 'agitator_drive',
        cameraPreset: 'internals',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'temperature',
        overlays: { flowPath: true, heatPath: false, explode: 0 },
        workbenchTab: 'van_heerden',
        inputPatch: { ...BASELINE_CSTR_INPUT, agitatorRpm: 0, bafflesInstalled: true },
        buildNarration: ({ result }) =>
          `Tripping motor M-100 to zero RPM drops wall convection to ${result.heatTransfer.hiWm2K.toFixed(0)} watts per square meter Kelvin and shrinks active mixing to ${(result.mixing.effectiveMixFrac * 100).toFixed(0)} percent, sparking thermal runaway to ${result.tempC.toFixed(1)} degrees.`,
      },
    ],
  },
  {
    id: 'ch4_jacket_fouling',
    chapterIndex: 3,
    title: 'Spiral-Jacket Heat Transfer & Fouling',
    source: 'guide',
    beats: [
      {
        id: 'beat_01_clean_jacket',
        title: 'Clean Spiral-Baffle Helical Flow',
        audioKey: 'ch4_jacket_fouling/beat_01_clean_jacket',
        targetPartId: 'spiral_baffle',
        cameraPreset: 'jacket',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: true, heatPath: true, explode: 0 },
        workbenchTab: 'van_heerden',
        inputPatch: { ...BASELINE_CSTR_INPUT, jacketFouling: 0.0001 },
        buildNarration: ({ result }) =>
          `Clean spiral jacket cooling removes ${result.qJacketKW.toFixed(0)} kilowatts at overall U of ${result.heatTransfer.uOverallWm2K.toFixed(0)} watts per square meter Kelvin, warming coolant from ${result.inputs.coolantInletTempC.toFixed(0)} to ${result.jacketOutletTempC.toFixed(1)} degrees.`,
      },
      {
        id: 'beat_02_heavy_scale',
        title: 'Mineral Fouling Scale Bottleneck',
        audioKey: 'ch4_jacket_fouling/beat_02_heavy_scale',
        targetPartId: 'spiral_baffle',
        cameraPreset: 'jacket',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'fouling',
        overlays: { flowPath: true, heatPath: true, explode: 0 },
        workbenchTab: 'van_heerden',
        inputPatch: { ...BASELINE_CSTR_INPUT, jacketFouling: 0.00175, coolantFlowKgS: 10.0 },
        buildNarration: ({ result }) =>
          `At heavy fouling R_f, carbonate crust contributes ${result.heatTransfer.resistances.foulingPct.toFixed(0)} percent of total resistance, cutting U to ${result.heatTransfer.uOverallWm2K.toFixed(0)} and overheating R-100 to ${result.tempC.toFixed(1)} degrees even at 10 kilograms per second coolant.`,
      },
      {
        id: 'beat_03_cleaned',
        title: 'Descaled Jacket Recovery',
        audioKey: 'ch4_jacket_fouling/beat_03_cleaned',
        targetPartId: 'cooling_jacket',
        cameraPreset: 'jacket',
        viewMode: 'overview',
        shellMode: 'cutaway',
        colorMode: 'temperature',
        overlays: { flowPath: true, heatPath: true, explode: 0 },
        workbenchTab: 'van_heerden',
        inputPatch: { ...BASELINE_CSTR_INPUT },
        buildNarration: ({ result }) =>
          `Chemical descaling restores ${result.heatTransfer.foulingCleanlinessPct.toFixed(0)} percent cleanliness and brings reactor temperature safely back to ${result.tempC.toFixed(1)} degrees Celsius.`,
      },
    ],
  },
  {
    id: 'ch5_runaway_psv',
    chapterIndex: 4,
    title: 'Thermal Runaway, Boiling & PSV-100',
    source: 'guide',
    beats: [
      {
        id: 'beat_01_cut_coolant',
        title: 'Coolant Starvation on TV-100',
        audioKey: 'ch5_runaway_psv/beat_01_cut_coolant',
        targetPartId: 'coolant_valve',
        cameraPreset: 'jacket',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'temperature',
        overlays: { flowPath: false, heatPath: true, explode: 0 },
        workbenchTab: 'van_heerden',
        inputPatch: {
          ...BASELINE_CSTR_INPUT,
          feedConcMolM3: 4600,
          feedTempC: 28.0,
          coolantFlowKgS: 0.25,
        },
        buildNarration: ({ result }) =>
          `Choking TV-100 down to 0.25 kilograms per second under high-load enriched feed starves jacket heat removal, sending bulk reactor temperature past ${result.safety.bubblePointC.toFixed(0)} degrees into violent nucleate boiling.`,
      },
      {
        id: 'beat_02_psv_vent',
        title: 'PSV-100 Emergency Vapor Relief',
        audioKey: 'ch5_runaway_psv/beat_02_psv_vent',
        targetPartId: 'psv_relief',
        cameraPreset: 'safety',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'temperature',
        overlays: { flowPath: false, heatPath: false, explode: 0 },
        workbenchTab: 'van_heerden',
        inputPatch: {
          ...BASELINE_CSTR_INPUT,
          feedConcMolM3: 4600,
          feedTempC: 28.0,
          coolantFlowKgS: 0.25,
        },
        buildNarration: ({ result }) =>
          `Vessel pressure reaches ${result.safety.vesselPressureBar.toFixed(2)} bar above the 3.6 bar setpoint, lifting spring valve PSV-100 ${(result.safety.psvLiftFrac * 100).toFixed(0)} percent to vent ${result.safety.qEvapKW.toFixed(0)} kilowatts of evaporative vapor relief.`,
      },
      {
        id: 'beat_03_quench',
        title: 'Emergency Coolant Recovery',
        audioKey: 'ch5_runaway_psv/beat_03_quench',
        targetPartId: 'pressure_gauge',
        cameraPreset: 'overview',
        viewMode: 'overview',
        shellMode: 'cutaway',
        colorMode: 'temperature',
        overlays: { flowPath: true, heatPath: true, explode: 0 },
        workbenchTab: 'operate',
        inputPatch: { ...BASELINE_CSTR_INPUT },
        buildNarration: ({ result }) =>
          `Opening TV-100 full restores cooling balance, collapsing vessel pressure back to the ${result.safety.vesselPressureBar.toFixed(2)} bar nitrogen pad and reseating PSV-100.`,
      },
    ],
  },
  {
    id: 'ch6_pid_control',
    chapterIndex: 5,
    title: 'Closed-Loop TIC-100 PID Control',
    source: 'guide',
    beats: [
      {
        id: 'beat_01_well_tuned',
        title: 'Well-Damped PI Tracking at 75 °C',
        audioKey: 'ch6_pid_control/beat_01_well_tuned',
        targetPartId: 'thermowell',
        cameraPreset: 'safety',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'temperature',
        overlays: { flowPath: false, heatPath: false, explode: 0 },
        workbenchTab: 'trends',
        inputPatch: {
          ...BASELINE_CSTR_INPUT,
          controlMode: 'auto_pid',
          tempSetpointC: 75.0,
          pidKc: 0.22,
          pidTauISec: 70.0,
        },
        buildNarration: ({ result }) =>
          `With moderate gain Kc 0.22 and 70-second integral time, TT-100 holds R-100 right on ${result.tempC.toFixed(1)} degrees Celsius with TV-100 modulating smoothly at ${result.tv100OpeningPct.toFixed(0)} percent open.`,
      },
      {
        id: 'beat_02_hunting',
        title: 'Gain-Induced PID Valve Hunting',
        audioKey: 'ch6_pid_control/beat_02_hunting',
        targetPartId: 'coolant_valve',
        cameraPreset: 'jacket',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'temperature',
        overlays: { flowPath: false, heatPath: false, explode: 0 },
        workbenchTab: 'trends',
        inputPatch: {
          ...BASELINE_CSTR_INPUT,
          controlMode: 'auto_pid',
          tempSetpointC: 75.0,
          pidKc: 1.65,
          pidTauISec: 10.0,
        },
        buildNarration: () =>
          'Cranking Kc to 1.65 and dropping integral time to 10 seconds outruns the 8-second thermowell and 55-second jacket holdup lags, driving sustained valve hunting visible in the 20-minute Trends preview.',
      },
      {
        id: 'beat_03_detuned',
        title: 'Detuned Stability & Spec Compliance',
        audioKey: 'ch6_pid_control/beat_03_detuned',
        targetPartId: 'coolant_valve',
        cameraPreset: 'overview',
        viewMode: 'overview',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: false, heatPath: false, explode: 0 },
        workbenchTab: 'trends',
        inputPatch: {
          ...BASELINE_CSTR_INPUT,
          controlMode: 'auto_pid',
          tempSetpointC: 75.0,
          pidKc: 0.22,
          pidTauISec: 70.0,
        },
        buildNarration: ({ result }) =>
          `Returning to conservative PI settings restores smooth damping and ${(result.conversion * 100).toFixed(1)} percent conversion without actuator wear.`,
      },
    ],
  },
];

export function getCstrDirectorScriptForChapter(
  chapterId: string,
): CstrDirectorScript | null {
  return CSTR_DIRECTOR_SCRIPTS.find((s) => s.id === chapterId) ?? null;
}

export function buildCstrLiveDemoScript(
  title: string,
  beats: CstrGibbsDemoBeatAction[],
  startingInput: CstrInput,
): CstrDirectorScript {
  let accInput = { ...startingInput };
  return {
    id: `live_${Date.now()}`,
    title,
    source: 'live_demo',
    beats: beats.map((b, idx) => {
      if (b.inputPatch) {
        accInput = { ...accInput, ...b.inputPatch };
      }
      const beatInputSnapshot = { ...accInput };
      return {
        id: `live_beat_${idx + 1}`,
        title: b.title,
        targetPartId: b.targetPartId,
        cameraPreset: b.cameraPreset,
        viewMode: b.viewMode,
        shellMode: b.shellMode,
        colorMode: b.colorMode,
        overlays: {
          ...(b.flowPath !== undefined ? { flowPath: b.flowPath } : {}),
          ...(b.heatPath !== undefined ? { heatPath: b.heatPath } : {}),
          ...(b.explode !== undefined ? { explode: b.explode } : {}),
        },
        workbenchTab: b.workbenchTab,
        inputPatch: b.inputPatch ? beatInputSnapshot : undefined,
        fallbackDurationSec: Math.max(4.5, Math.min(12, b.narration.split(/\s+/).length * 0.42)),
        buildNarration: () => b.narration,
      };
    }),
  };
}
