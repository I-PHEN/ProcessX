/** Quiz for D-101. `answers` proves each correct option against the solver (scripts/validate-decanter.ts). */
import type { LabGuideCatalog } from '@/lib/arena/labGuide';
import type { DecanterInput, DecanterResult } from '@/lib/decanter/schema';

type Tab = 'operate' | 'separation' | 'provenance';

export const DECANTER_QUIZ: LabGuideCatalog<DecanterInput, DecanterResult, Tab> & {
  answers: Record<string, (base: DecanterResult, now: DecanterResult) => boolean>;
} = {
  tag: 'D-101',
  chapters: [],
  scripts: [],
  quiz: [
    {
      id: 'half_the_drop',
      topic: 'Settling',
      question: 'Rough pumping upstream halves the size of the glycerol drops. How fast do they fall now?',
      setupLabel: 'Median drop cut from 180 to 90 µm',
      setupInput: { dropletMicron: 90 },
      options: [
        { id: 'a', label: 'Half as fast' },
        { id: 'b', label: 'A quarter as fast' },
        { id: 'c', label: 'The same: weight does not matter' },
      ],
      correctOptionId: 'b',
      explanation: 'Settling speed goes with the drop width squared. That is why a gentle pump upstream is worth more than a bigger vessel.',
      provenanceIds: ['stokes'],
      focusPartId: 'inlet_diverter',
    },
    {
      id: 'blocked_plates',
      topic: 'Plate pack',
      question: 'The plate pack is completely blocked, and the flow is unchanged. What happens to the biodiesel?',
      setupLabel: 'Plate pack 100 % blocked',
      setupInput: { plateFoulingPct: 100 },
      options: [
        { id: 'a', label: 'It stops flowing' },
        { id: 'b', label: 'Nothing: the plates only guide the flow' },
        { id: 'c', label: 'It goes off spec with fine glycerol drops' },
      ],
      correctOptionId: 'c',
      explanation: 'Without the plates a drop must fall about half a metre instead of 40 mm. The finest ones run out of time and go over the weir.',
      provenanceIds: ['plates'],
      focusPartId: 'plate_pack',
    },
    {
      id: 'cold_morning',
      topic: 'Temperature',
      question: 'The feed arrives at 25 °C instead of 55 °C. Why does the split get worse?',
      setupLabel: 'Feed at 25 °C',
      setupInput: { tempC: 25 },
      options: [
        { id: 'a', label: 'Cold biodiesel is thicker, so drops fall more slowly' },
        { id: 'b', label: 'Cold glycerol becomes lighter than biodiesel' },
        { id: 'c', label: 'The vessel holds less liquid' },
      ],
      correctOptionId: 'a',
      explanation: 'The density gap barely changes. The biodiesel is about twice as thick, so every drop takes about twice as long to land.',
      provenanceIds: ['properties', 'stokes'],
      focusPartId: 'ti101',
    },
    {
      id: 'valve_open',
      topic: 'Interface control',
      question: 'LV-101 sticks wide open. Which product is ruined first?',
      setupLabel: 'LV-101 stuck open',
      setupInput: { levelValve: 'stuck_open' },
      options: [
        { id: 'a', label: 'The biodiesel, with glycerol in it' },
        { id: 'b', label: 'The glycerol, with biodiesel in it' },
        { id: 'c', label: 'Neither: the weir protects both' },
      ],
      correctOptionId: 'b',
      explanation: 'The glycerol layer drains away, and the bottom outlet starts drinking biodiesel. The product over the weir still looks clean, which is why this fault can hide.',
      provenanceIds: ['interface_control'],
      focusPartId: 'lv101',
    },
  ],
  answers: {
    half_the_drop: (b, n) => Math.abs(n.medianSettleMmS / b.medianSettleMmS - 0.25) < 1e-9,
    blocked_plates: (b, n) =>
      n.regime === 'off_spec' && Math.abs(n.streams.light.volM3h / b.streams.light.volM3h - 1) < 0.05 && n.clearLightM > 0.45 && n.clearLightM < 0.65,
    cold_morning: (b, n) => {
      const gap = (r: DecanterResult) => r.props.rhoHeavyKgM3 - r.props.rhoLightKgM3;
      const thicker = n.props.muLightPaS / b.props.muLightPaS;
      return n.glycerolInBiodieselPct > b.glycerolInBiodieselPct && Math.abs(gap(n) / gap(b) - 1) < 0.03 && thicker > 1.7 && thicker < 2.3;
    },
    valve_open: (_, n) => n.biodieselInGlycerolPct > 50 && n.glycerolInBiodieselPct < 0.3,
  },
};
