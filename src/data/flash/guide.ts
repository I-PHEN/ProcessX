/**
 * V-102 guided labs, their narrated tours and the quiz.
 *
 * Every number a narration speaks is read from the solved drum at that step. The quiz answers are
 * checked against the solver by `bun scripts/validate-guides.ts`.
 */

import type { DirectorScript } from '@/lib/arena/directorTypes';
import type { LabGuideCatalog } from '@/lib/arena/labGuide';
import { BASELINE_FLASH_INPUT, type FlashInput, type FlashResult } from '@/lib/flash/schema';
import type { FlashWorkbenchTab } from '@/components/flash/FlashWorkbench';

type Script = DirectorScript<FlashInput, FlashResult>;

const B = BASELINE_FLASH_INPUT;
const f1 = (v: number) => v.toFixed(1);
const f0 = (v: number) => v.toFixed(0);

/** Settings the guide and quiz use more than once. */
export const FLASH_GUIDE_SETUPS = {
  deeperVacuum: { drumPressureBar: 0.1 },
  weakVacuum: { drumPressureBar: 0.3 },
  vacuumLost: { vacuumOn: false },
  hotterFeed: { feedTempC: 70 },
  pushed: { feedFlowKgH: 22_000, drumPressureBar: 0.1 },
  noMesh: { demister: 'none' as const },
  noVane: { inletDevice: 'none' as const },
  foaming: { foamingPct: 70 },
  lowLevel: { levelSetPct: 15 },
} satisfies Record<string, Partial<FlashInput>>;

const S = FLASH_GUIDE_SETUPS;

const scripts: Script[] = [
  {
    id: 'ch1_anatomy',
    chapterIndex: 0,
    title: 'Inside V-102',
    source: 'guide',
    beats: [
      {
        id: 'beat_01_drum',
        title: 'A drum under vacuum',
        targetPartId: 'shell',
        cameraPreset: 'overview',
        viewMode: 'overview',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: false, explode: 0 },
        workbenchTab: 'operate',
        inputPatch: { ...B },
        buildNarration: ({ result }) =>
          `V-102 takes the hot reactor product and drops it to ${result.actualPressureBar.toFixed(2)} bar absolute. Part of the feed boils off at once: ${f1(result.vapourMolPct)} percent of it leaves overhead as vapour, carrying ${f0(result.poRecoveryPct)} percent of the unreacted propylene oxide.`,
      },
      {
        id: 'beat_02_vane',
        title: 'The vane inlet',
        targetPartId: 'inlet_device',
        cameraPreset: 'inlet',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: false, explode: 0 },
        workbenchTab: 'operate',
        buildNarration: ({ result }) =>
          `The feed enters through a vane device that breaks the jet and spreads it gently. The nozzle's momentum is ${f0(result.inletMomentumPa)} pascals, inside the ${f0(result.inletMomentumLimitPa)} the vanes can take without shattering the liquid into mist.`,
      },
      {
        id: 'beat_03_mesh',
        title: 'The mesh pad',
        targetPartId: 'mesh_pad',
        cameraPreset: 'mesh',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: false, explode: 0 },
        workbenchTab: 'separation',
        buildNarration: ({ result }) =>
          `Vapour rises at ${result.vapourVelocityMs.toFixed(2)} metres per second. Big drops fall back by gravity; the knitted mesh pad under the outlet catches the fine ones, ${(result.demisterEfficiency * 100).toFixed(1)} percent of what reaches it.`,
      },
      {
        id: 'beat_04_liquid',
        title: 'Liquid, level and P-101',
        targetPartId: 'lt105',
        cameraPreset: 'liquid',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: false, explode: 0 },
        workbenchTab: 'operate',
        buildNarration: ({ result }) =>
          `The liquid collects below, held at ${f0(result.levelPct)} percent by LT-105 and LV-105. A vortex breaker over the outlet stops P-101 drawing vapour as it pumps the liquid on to T-101.`,
      },
    ],
  },
  {
    id: 'ch2_flash',
    chapterIndex: 1,
    title: 'Why lower pressure flashes PO',
    source: 'guide',
    beats: [
      {
        id: 'beat_01_baseline',
        title: 'Flash at 0.15 bar',
        targetPartId: 'pi105',
        cameraPreset: 'overview',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'load',
        overlays: { flowPath: false, explode: 0 },
        workbenchTab: 'flash',
        inputPatch: { ...B },
        buildNarration: ({ result }) =>
          `The feed arrives at ${f0(result.inputs.feedTempC)} degrees, above its bubble point at this pressure. It flashes until it cools to ${f1(result.core.tempC)} degrees: the heat to boil the vapour comes out of the liquid itself, ${f1(result.flashCoolingC)} degrees of it.`,
      },
      {
        id: 'beat_02_deeper',
        title: 'Deeper vacuum',
        targetPartId: 'pv105',
        cameraPreset: 'vacuum',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'load',
        overlays: { flowPath: false, explode: 0 },
        workbenchTab: 'flash',
        inputPatch: { ...B, ...S.deeperVacuum },
        buildNarration: ({ result }) =>
          `Pull the drum down to 0.10 bar and more boils: ${f1(result.vapourMolPct)} percent vapour, ${f0(result.poRecoveryPct)} percent of the PO recovered, at ${f1(result.core.tempC)} degrees. The price is methanol going overhead too, ${f0(result.meohToVapourPct)} percent of it.`,
      },
      {
        id: 'beat_03_lost',
        title: 'Vacuum lost',
        targetPartId: 'e106',
        cameraPreset: 'vacuum',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'load',
        overlays: { flowPath: false, explode: 0 },
        workbenchTab: 'flash',
        inputPatch: { ...B, ...S.vacuumLost },
        buildNarration: ({ result }) =>
          `Trip the vacuum package and the drum climbs to ${result.actualPressureBar.toFixed(2)} bar. Nothing flashes any more: all ${f0(result.poToColumnKgH)} kilograms an hour of PO slip down to the column.`,
      },
    ],
  },
  {
    id: 'ch3_separation',
    chapterIndex: 2,
    title: 'Gravity, Souders–Brown and the mesh',
    source: 'guide',
    beats: [
      {
        id: 'beat_01_load',
        title: 'How hard the vapour pushes',
        targetPartId: 'mesh_pad',
        cameraPreset: 'mesh',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'load',
        overlays: { flowPath: false, explode: 0 },
        workbenchTab: 'separation',
        inputPatch: { ...B },
        buildNarration: ({ result }) =>
          `Drops settle only if the vapour rises slower than the Souders–Brown limit, ${f1(result.vMaxMs)} metres per second here. At ${result.vapourVelocityMs.toFixed(2)} the drum is at ${f0(result.loadFrac * 100)} percent of it: the green tint is the load.`,
      },
      {
        id: 'beat_02_pushed',
        title: 'More feed, deeper vacuum',
        targetPartId: 'inlet_device',
        cameraPreset: 'inlet',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'load',
        overlays: { flowPath: false, explode: 0 },
        workbenchTab: 'separation',
        inputPatch: { ...B, ...S.pushed },
        buildNarration: ({ result }) =>
          `Push 22 tonnes an hour in at 0.10 bar and the vapour speeds up to ${f1(result.vapourVelocityMs)} metres per second, ${f0(result.loadFrac * 100)} percent load. The nozzle momentum, ${f0(result.inletMomentumPa)} pascals, is now well over the vane's limit, and ${f0(result.entrainedKgH)} kilograms an hour of drops are lifted.`,
      },
      {
        id: 'beat_03_no_mesh',
        title: 'Take the pad out',
        targetPartId: 'mesh_pad',
        cameraPreset: 'mesh',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'load',
        overlays: { flowPath: false, explode: 0 },
        workbenchTab: 'separation',
        inputPatch: { ...B, ...S.noMesh },
        buildNarration: ({ result }) =>
          `Without the mesh pad the same drum lets ${result.carryOverKgH.toFixed(2)} kilograms an hour of liquid out with the vapour, and its own allowable velocity falls to ${f1(result.vMaxMs)} metres per second. The pad is what lets a small drum run this hard.`,
      },
    ],
  },
  {
    id: 'ch4_liquid',
    chapterIndex: 3,
    title: 'Level, surge time and P-101',
    source: 'guide',
    beats: [
      {
        id: 'beat_01_holdup',
        title: 'Hold-up at 50 %',
        targetPartId: 'lt105',
        cameraPreset: 'liquid',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: false, explode: 0 },
        workbenchTab: 'operate',
        inputPatch: { ...B },
        buildNarration: ({ result }) =>
          `At half level the drum holds ${f1(result.residenceMin)} minutes of liquid: time for the operators to react if P-101 or the column trips. P-101 has ${result.npshaM.toFixed(2)} metres of NPSH available against ${result.npshrM.toFixed(2)} required.`,
      },
      {
        id: 'beat_02_low',
        title: 'Level run down',
        targetPartId: 'p101',
        cameraPreset: 'liquid',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: false, explode: 0 },
        workbenchTab: 'operate',
        inputPatch: { ...B, ...S.lowLevel },
        buildNarration: ({ result }) =>
          `Drop the level to 15 percent and only ${f1(result.residenceMin)} minutes are left. The liquid is at its boiling point, so the only NPSH P-101 gets is the height of liquid above it: down to ${result.npshaM.toFixed(2)} metres, close to the ${result.npshrM.toFixed(2)} it needs.`,
      },
      {
        id: 'beat_03_foam',
        title: 'Foam',
        targetPartId: 'shell',
        cameraPreset: 'overview',
        viewMode: 'callout',
        shellMode: 'cutaway',
        colorMode: 'realistic',
        overlays: { flowPath: false, explode: 0 },
        workbenchTab: 'separation',
        inputPatch: { ...B, ...S.foaming },
        buildNarration: ({ result }) =>
          `A foaming feed builds a ${f1(result.foamHeightM)} metre froth on the liquid. It fools the level gauge, cuts the vapour space and throws ${f0(result.entrainedKgH)} kilograms an hour of liquid up towards the pad.`,
      },
    ],
  },
];

export const FLASH_GUIDE: LabGuideCatalog<FlashInput, FlashResult, FlashWorkbenchTab> = {
  tag: 'V-102',
  scripts,
  chapters: [
    {
      id: 'ch1_anatomy',
      number: 1,
      title: 'Inside V-102',
      tagline: 'Vane inlet, vapour space, mesh pad, level bridle and the vacuum package.',
      durationHint: '~50 sec · 4 steps',
      narrative:
        'Follow the feed from the inlet nozzle: the vapour up through the mesh pad to the vacuum package, the liquid down past the vortex breaker to P-101.',
      targetPartId: 'shell',
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      flowPath: false,
      explode: 0,
      workbenchTab: 'operate',
      suggestedInput: {},
      keyTakeaways: [
        'A flash drum separates by one sudden pressure drop, not by trays.',
        'The vane inlet stops the feed jet from shattering into mist.',
        'The mesh pad catches the fine drops gravity cannot.',
      ],
      provenanceIds: ['adiabatic_flash', 'inlet_momentum', 'mesh_pad'],
    },
    {
      id: 'ch2_flash',
      number: 2,
      title: 'Why lower pressure flashes PO',
      tagline: 'Bubble point, the adiabatic flash and Rachford–Rice.',
      durationHint: '~40 sec · 3 steps',
      narrative:
        'The feed is above its bubble point at drum pressure, so part of it must boil. The heat comes from the liquid, which cools until the vapour and liquid are in equilibrium.',
      targetPartId: 'pi105',
      cameraPreset: 'overview',
      shellMode: 'cutaway',
      colorMode: 'load',
      flowPath: false,
      explode: 0,
      workbenchTab: 'flash',
      suggestedInput: {},
      keyTakeaways: [
        'Lower pressure means more vapour and more PO recovered, but more methanol overhead too.',
        'The flash is adiabatic: the boiling cools the liquid.',
        'Σ zᵢ(Kᵢ − 1)/(1 + β(Kᵢ − 1)) = 0 gives the vapour fraction β (Rachford–Rice).',
      ],
      provenanceIds: ['rachford_rice', 'modified_raoult', 'adiabatic_flash'],
    },
    {
      id: 'ch3_separation',
      number: 3,
      title: 'Gravity, Souders–Brown and the mesh',
      tagline: 'How fast the vapour may rise before it carries liquid out.',
      durationHint: '~45 sec · 3 steps',
      narrative:
        'Drops fall if the vapour rises slower than v_max = K √((ρ_L − ρ_V)/ρ_V). Push the drum and the load climbs; take the pad out and fine drops leave with the vapour.',
      targetPartId: 'mesh_pad',
      cameraPreset: 'mesh',
      shellMode: 'cutaway',
      colorMode: 'load',
      flowPath: false,
      explode: 0,
      workbenchTab: 'separation',
      suggestedInput: {},
      keyTakeaways: [
        'Vapour load = actual velocity / Souders–Brown velocity.',
        'Deeper vacuum makes the vapour lighter and faster for the same mass.',
        'Inlet momentum ρv² above the device limit turns the feed jet into mist.',
      ],
      provenanceIds: ['souders_brown', 'mesh_pad', 'inlet_momentum'],
    },
    {
      id: 'ch4_liquid',
      number: 4,
      title: 'Level, surge time and P-101',
      tagline: 'Why a flash drum needs liquid hold-up, and why its pump is hard to feed.',
      durationHint: '~40 sec · 3 steps',
      narrative:
        'The liquid leaves at its boiling point, so P-101’s only NPSH is the static height of liquid above it. Level is both surge time and suction head.',
      targetPartId: 'lt105',
      cameraPreset: 'liquid',
      shellMode: 'cutaway',
      colorMode: 'realistic',
      flowPath: false,
      explode: 0,
      workbenchTab: 'operate',
      suggestedInput: {},
      keyTakeaways: [
        'Residence time = liquid hold-up / liquid flow.',
        'Saturated liquid: NPSHa ≈ static head minus suction losses.',
        'Foam cuts the vapour space and fools the level reading.',
      ],
      provenanceIds: ['liquid_holdup', 'npsh_saturated', 'foaming'],
    },
  ],
  quiz: [
    {
      id: 'flash_q1_pressure',
      topic: 'Flash pressure',
      question: 'PIC-105 is raised from 0.15 to 0.30 bar abs. What happens to the PO?',
      setupLabel: 'Drum at 0.30 bar abs',
      setupInput: S.weakVacuum,
      options: [
        { id: 'a', label: 'More PO flashes, because the vacuum pump works less' },
        { id: 'b', label: 'Flashing almost stops and nearly all the PO slips down to T-101' },
        { id: 'c', label: 'No change: only the temperature decides the flash' },
        { id: 'd', label: 'The drum floods with vapour' },
      ],
      correctOptionId: 'b',
      explanation:
        'At 0.30 bar the 52 °C feed is barely above its bubble point. Only about 0.1 % of it boils and PO recovery falls from 27 % to under 1 %, so the PO goes to the column instead.',
      provenanceIds: ['adiabatic_flash'],
      focusPartId: 'pi105',
    },
    {
      id: 'flash_q2_cooling',
      topic: 'Adiabatic flash',
      question: 'The feed enters at 52 °C, yet the drum runs at about 38 °C. Where did the heat go?',
      setupLabel: 'Design point',
      setupInput: {},
      options: [
        { id: 'a', label: 'E-106 cools the drum' },
        { id: 'b', label: 'Heat leaks out through the uninsulated shell' },
        { id: 'c', label: 'It boiled the vapour: the latent heat came from the liquid’s own sensible heat' },
        { id: 'd', label: 'The vacuum pump removes heat' },
      ],
      correctOptionId: 'c',
      explanation:
        'No heat is added or removed: the flash is adiabatic. Boiling 3 % of the feed needs latent heat, and the only place it can come from is the feed itself, which cools by about 14 °C.',
      provenanceIds: ['adiabatic_flash'],
      focusPartId: 'ti105',
    },
    {
      id: 'flash_q3_mesh',
      topic: 'Mist elimination',
      question: 'The mesh pad is removed. What changes most?',
      setupLabel: 'No mesh pad',
      setupInput: S.noMesh,
      options: [
        { id: 'a', label: 'Fine liquid drops leave with the vapour, and the drum’s allowable vapour velocity falls' },
        { id: 'b', label: 'Less vapour flashes' },
        { id: 'c', label: 'The drum pressure rises' },
        { id: 'd', label: 'Nothing: gravity alone stops every drop' },
      ],
      correctOptionId: 'a',
      explanation:
        'Gravity settles only the large drops. Without the pad the fine ones go overhead (carry-over goes from nil to about 0.3 kg/h) and the design K value drops, so the same vapour is now a bigger share of what the drum can take.',
      provenanceIds: ['mesh_pad', 'souders_brown'],
      focusPartId: 'mesh_pad',
    },
    {
      id: 'flash_q4_vane',
      topic: 'Inlet device',
      question: 'Why does removing the vane inlet device raise entrainment so much?',
      setupLabel: 'No vane inlet',
      setupInput: S.noVane,
      options: [
        { id: 'a', label: 'The vanes heat the feed' },
        { id: 'b', label: 'A bare nozzle tolerates far less momentum (ρv²), so the jet shatters into fine drops' },
        { id: 'c', label: 'The vanes are a second demister' },
        { id: 'd', label: 'More feed flows without the device' },
      ],
      correctOptionId: 'b',
      explanation:
        'The same 2900 Pa jet is fine for a vane device (limit 6000 Pa) but well over the 1400 Pa a bare nozzle can take. It splashes and atomises, and entrained liquid rises from about 0.3 to about 9 kg/h.',
      provenanceIds: ['inlet_momentum'],
      focusPartId: 'inlet_device',
    },
    {
      id: 'flash_q5_low_level',
      topic: 'Liquid section',
      question: 'LIC-105 is set to 15 %. Which two things get worse?',
      setupLabel: 'Level set at 15 %',
      setupInput: S.lowLevel,
      options: [
        { id: 'a', label: 'PO recovery and vapour load' },
        { id: 'b', label: 'Drum pressure and temperature' },
        { id: 'c', label: 'Mesh pad efficiency and inlet momentum' },
        { id: 'd', label: 'Surge time and P-101’s NPSH margin' },
      ],
      correctOptionId: 'd',
      explanation:
        'Less liquid means less hold-up (about 2.8 min instead of 5.5) and less static head over P-101. The liquid is saturated, so that head is all its NPSH: about 1.5 m against 1.24 m required.',
      provenanceIds: ['liquid_holdup', 'npsh_saturated'],
      focusPartId: 'p101',
    },
    {
      id: 'flash_q6_hot_feed',
      topic: 'Feed temperature',
      question: 'E-100 sends the feed at 70 °C instead of 52 °C. What is the catch?',
      setupLabel: 'Feed at 70 °C',
      setupInput: S.hotterFeed,
      options: [
        { id: 'a', label: 'None: PO recovery rises and nothing else changes' },
        { id: 'b', label: 'The drum floods with liquid' },
        { id: 'c', label: 'More PO is recovered, but the inlet momentum passes the vane’s limit and more methanol goes overhead' },
        { id: 'd', label: 'Less flashes, because the drum gets hotter' },
      ],
      correctOptionId: 'c',
      explanation:
        'Hotter feed flashes more: PO recovery goes from 27 % to about 46 %. But twice the vapour means a faster two-phase jet (about 6300 Pa, over the 6000 Pa limit) and about 18 % of the methanol overhead.',
      provenanceIds: ['adiabatic_flash', 'inlet_momentum'],
      focusPartId: 'inlet_device',
    },
  ],
};
