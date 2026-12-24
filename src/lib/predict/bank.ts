/**
 * The Daily Predict bank: 24 questions over the real plant and pump solvers, six per topic, four
 * variants each. Only types and constants are imported here (no solver code), so Home can list
 * today's questions without loading a solver.
 */
import { BASELINE_V102_INPUT, type PlantInput } from '@/lib/plant/schema';
import type { PumpInput } from '@/lib/pump/schema';
import type { PredictTemplate } from './types';

const pct = (v: number) => `${Math.round(Math.abs(v - 1) * 100)} %`;
/** "doubles", "drops to half", "rises by 20 %", "falls by 10 %". */
const scale = (v: number) => (v === 2 ? 'doubles' : v === 0.5 ? 'drops to half' : v > 1 ? `rises by ${pct(v)}` : `falls by ${pct(v)}`);
/** "rises by 4 °C", "falls by 15 points". */
const shift = (v: number, unit: string) => `${v > 0 ? 'rises' : 'falls'} by ${Math.abs(v)} ${unit}`;
const n = (x: number, d: number) => x.toFixed(d);

const e100 = (i: PlantInput, patch: Partial<PlantInput['e100']>): PlantInput => ({ ...i, e100: { ...i.e100, ...patch } });
const r100 = (i: PlantInput, patch: Partial<PlantInput['r100']>): PlantInput => ({ ...i, r100: { ...i.r100, ...patch } });
const t101 = (i: PlantInput, patch: Partial<PlantInput['t101']>): PlantInput => ({ ...i, t101: { ...i.t101, ...patch } });
const v102 = (i: PlantInput, patch: Partial<NonNullable<PlantInput['v102']>>): PlantInput => ({
  ...i,
  v102: { ...(i.v102 ?? BASELINE_V102_INPUT), ...patch },
});
const pump = (i: PumpInput, patch: Partial<PumpInput>): PumpInput => ({ ...i, ...patch });

const HT = { topic: 'heat-transfer', model: 'plant', unitHref: '/plant' } as const;
const RX = { topic: 'reactors', model: 'plant', unitHref: '/plant' } as const;
const SEP = { topic: 'separations', model: 'plant', unitHref: '/plant' } as const;
const FL = { topic: 'fluid-flow', model: 'pump', unitHref: '/lab/pump' } as const;

export const PREDICT_BANK: readonly PredictTemplate[] = [
  // ── Heat transfer ────────────────────────────────────────────────────────────────────────
  {
    ...HT,
    id: 'hx_cw_flow', // S-3 52.0 °C → 57.9 / 54.3 / 49.2 / 47.6
    values: [0.5, 0.75, 1.5, 2],
    change: (v) => `The cooling water flow to the cooler ${scale(v)}.`,
    question: 'Where does the product leaving the cooler go?',
    measureLabel: 'Product out of the cooler', unit: '°C', decimals: 1,
    range: [40, 65], bands: { green: 1, yellow: 2.5 },
    equation: { text: 'Q = U · A · ΔTlm', highlight: 'ΔTlm' },
    apply: (i, v) => e100(i, { mColdKgS: i.e100.mColdKgS * v }),
    measure: (r) => r.e100.tHotOutC,
    why: (b, a) =>
      a > b
        ? `Less water warms up more as it passes, so the gap to the product (ΔTlm) shrinks and less heat leaves: ${n(b, 1)} → ${n(a, 1)} °C.`
        : `More water stays colder, which widens ΔTlm, so more heat leaves the product: ${n(b, 1)} → ${n(a, 1)} °C. Each extra kilogram of water helps a little less.`,
  },
  {
    ...HT,
    id: 'hx_cw_temp', // 52.0 → 50.2 / 51.1 / 53.4 / 54.8
    values: [-6, -3, 4, 8],
    change: (v) => `The cooling water reaching the cooler ${shift(v, '°C')}.`,
    question: 'Where does the product leaving the cooler go?',
    measureLabel: 'Product out of the cooler', unit: '°C', decimals: 1,
    range: [45, 60], bands: { green: 0.4, yellow: 1 },
    equation: { text: 'Q = U · A · ΔTlm', highlight: 'ΔTlm' },
    apply: (i, v) => e100(i, { tColdInC: i.e100.tColdInC + v }),
    measure: (r) => r.e100.tHotOutC,
    why: (b, a) =>
      `The temperature gap between product and water (ΔTlm) drives the heat. ${a > b ? 'Warmer water narrows it' : 'Colder water widens it'}, so the product leaves at ${n(a, 1)} °C instead of ${n(b, 1)} °C. The product moves by less than the water did.`,
  },
  {
    ...HT,
    id: 'hx_fouling', // duty 263 kW → 279 / 248 / 223 / 203
    values: [0, 2, 4, 6],
    change: (v) => (v === 0 ? 'The cooler is cleaned: the fouling layer is gone.' : `The fouling layer inside the cooler grows to ${v}× today's.`),
    question: 'What happens to the heat the cooler removes?',
    measureLabel: 'Heat removed by the cooler', unit: 'kW', decimals: 0,
    range: [150, 300], bands: { green: 6, yellow: 15 },
    equation: { text: '1/U = 1/hᵢ + R_f + 1/hₒ', highlight: 'R_f' },
    apply: (i, v) => e100(i, { foulingFactor: i.e100.foulingFactor * v }),
    measure: (r) => r.e100.dutyKW,
    why: (b, a, v) =>
      v === 0
        ? `Cleaning removes the fouling resistance R_f that sat in series with both films, so U rises and the duty goes from ${n(b, 0)} to ${n(a, 0)} kW. A thin layer of scale costs real heat.`
        : `Fouling adds a resistance R_f in series with both films, so U falls and the duty goes from ${n(b, 0)} to ${n(a, 0)} kW. A thin layer of scale costs real heat.`,
  },
  {
    ...HT,
    id: 'hx_plugged', // 52.0 → 52.9 / 54.0 / 55.1 / 56.6
    values: [10, 20, 30, 40],
    change: (v) => `${v} % of the cooler's tubes are plugged.`,
    question: 'Where does the product leaving the cooler go?',
    measureLabel: 'Product out of the cooler', unit: '°C', decimals: 1,
    range: [48, 60], bands: { green: 0.4, yellow: 1 },
    equation: { text: 'Q = U · A · ΔTlm', highlight: 'A' },
    apply: (i, v) => e100(i, { pluggedTubePct: v }),
    measure: (r) => r.e100.tHotOutC,
    why: (b, a) =>
      `Plugged tubes take away area A, so less heat crosses and the product leaves warmer: ${n(b, 1)} → ${n(a, 1)} °C. The open tubes carry more water each, which wins a little of it back.`,
  },
  {
    ...HT,
    id: 'r_jacket_flow', // R-100 74.6 → 83.4 / 78.4 / 71.4 / 68.4
    values: [0.5, 0.75, 1.25, 1.5],
    change: (v) => `The coolant flow through the reactor's jacket ${scale(v)}.`,
    question: 'Where does the reactor temperature go?',
    measureLabel: 'Reactor temperature', unit: '°C', decimals: 1,
    range: [60, 90], bands: { green: 1, yellow: 2.5 },
    equation: { text: 'Q_removed = U · A · (T − T_c)', highlight: '(T − T_c)' },
    apply: (i, v) => r100(i, { coolantFlowKgS: i.r100.coolantFlowKgS * v }),
    measure: (r) => r.r100.tempC,
    why: (b, a) =>
      a > b
        ? `Less coolant warms up more in the jacket, so it removes less heat; a hotter reaction makes more heat, and the reactor settles higher: ${n(b, 1)} → ${n(a, 1)} °C.`
        : `More coolant stays colder and removes more heat, so the reactor cools. A cooler reaction runs slower and makes less heat, which carries it further down until heat made and heat removed balance again: ${n(b, 1)} → ${n(a, 1)} °C.`,
  },
  {
    ...HT,
    id: 'r_jacket_temp', // 74.6 → 71.3 / 73.0 / 76.0 / 77.4
    values: [-6, -3, 3, 6],
    change: (v) => `The coolant entering the reactor's jacket ${shift(v, '°C')}.`,
    question: 'Where does the reactor temperature go?',
    measureLabel: 'Reactor temperature', unit: '°C', decimals: 1,
    range: [65, 85], bands: { green: 0.6, yellow: 1.5 },
    equation: { text: 'Q_removed = U · A · (T − T_c)', highlight: 'T_c' },
    apply: (i, v) => r100(i, { coolantInletTempC: i.r100.coolantInletTempC + v }),
    measure: (r) => r.r100.tempC,
    why: (b, a) =>
      `The jacket removes heat in proportion to T − T_c. ${a > b ? 'Warmer coolant' : 'Colder coolant'} moves the balance point, and the reactor settles at ${n(a, 1)} °C instead of ${n(b, 1)} °C, by about half the coolant's change.`,
  },
  // ── Reactors ─────────────────────────────────────────────────────────────────────────────
  {
    ...RX,
    id: 'r_feed_flow_conv', // conversion 87.6 % → 83.6 / 86.4 / 88.7 / 89.4
    values: [0.75, 0.9, 1.15, 1.3],
    change: (v) => `The feed flow into the reactor ${scale(v)}.`,
    question: 'What happens to the conversion in the reactor?',
    measureLabel: 'Reactor conversion', unit: '%', decimals: 1,
    range: [75, 95], bands: { green: 0.5, yellow: 1.5 },
    equation: { text: 'X = Da / (1 + Da),  Da = k · τ,  τ = V / Q', highlight: 'τ = V / Q' },
    apply: (i, v) => r100(i, { feedFlowM3s: i.r100.feedFlowM3s * v }),
    measure: (r) => r.r100.conversion * 100,
    why: (b, a) =>
      a < b
        ? `Less feed means a longer residence time τ = V/Q, but it also brings less reacting heat, so the reactor runs cooler and k drops. Here the cooling wins: ${n(b, 1)} → ${n(a, 1)} %.`
        : `More feed shortens τ = V/Q, but it carries more reacting heat, so the reactor runs hotter and k rises faster than τ falls: ${n(b, 1)} → ${n(a, 1)} %.`,
  },
  {
    ...RX,
    id: 'r_feed_conc_T', // 74.6 → 21.4 / 22.0 / 84.0 / 91.8 (extinction below)
    values: [0.8, 0.9, 1.1, 1.2],
    change: (v) => `The propylene oxide in the feed ${scale(v)}.`,
    question: 'Where does the reactor temperature go?',
    measureLabel: 'Reactor temperature', unit: '°C', decimals: 1,
    range: [0, 100], bands: { green: 3, yellow: 8 },
    equation: { text: 'Q_gen = (−ΔH) · r · V', highlight: 'r' },
    apply: (i, v) => r100(i, { feedConcMolM3: i.r100.feedConcMolM3 * v }),
    measure: (r) => r.r100.tempC,
    why: (b, a) =>
      a < b - 20
        ? `A weaker feed releases too little heat to keep the reaction going, so the reactor drops off its hot steady state and goes out: ${n(b, 1)} → ${n(a, 1)} °C. Exothermic reactors can have two steady states.`
        : `A richer feed releases more heat per litre, and a hotter reaction runs faster still: ${n(b, 1)} → ${n(a, 1)} °C.`,
  },
  {
    ...RX,
    id: 'r_feed_temp_conv', // 87.6 % → 2.5 / 4.1 / 91.5 / 93.8 (extinction below)
    values: [-10, -5, 5, 10],
    change: (v) => `The feed entering the reactor ${shift(v, '°C')}.`,
    question: 'What happens to the conversion in the reactor?',
    measureLabel: 'Reactor conversion', unit: '%', decimals: 1,
    range: [0, 100], bands: { green: 1.5, yellow: 5 },
    equation: { text: 'k = A · e^(−Ea/RT)', highlight: 'e^(−Ea/RT)' },
    apply: (i, v) => r100(i, { feedTempC: i.r100.feedTempC + v }),
    measure: (r) => r.r100.conversion * 100,
    why: (b, a) =>
      a < b - 20
        ? `A colder feed pulls the reactor below the point where the reaction can sustain itself, so it goes out and conversion collapses: ${n(b, 1)} → ${n(a, 1)} %.`
        : `A warmer feed lifts the reactor temperature, and k grows exponentially with temperature: ${n(b, 1)} → ${n(a, 1)} %.`,
  },
  {
    ...RX,
    id: 'r_rpm_T', // 74.6 → 78.2 / 76.1 / 73.5 / 72.8
    values: [0.5, 0.75, 1.25, 1.5],
    change: (v) => `The reactor's agitator speed ${scale(v)}.`,
    question: 'Where does the reactor temperature go?',
    measureLabel: 'Reactor temperature', unit: '°C', decimals: 1,
    range: [68, 82], bands: { green: 0.4, yellow: 1 },
    equation: { text: 'hᵢ ∝ N^(2/3)', highlight: 'N^(2/3)' },
    apply: (i, v) => r100(i, { agitatorRpm: i.r100.agitatorRpm * v }),
    measure: (r) => r.r100.tempC,
    why: (b, a) =>
      `Stirring sets the inside film coefficient, which grows with speed to the two-thirds power. ${a < b ? 'Faster stirring moves more heat into the jacket' : 'Slower stirring moves less heat into the jacket'}: ${n(b, 1)} → ${n(a, 1)} °C.`,
  },
  {
    ...RX,
    id: 'r_fouling_T', // 74.6 → 76.8 / 80.3 / 83.1 / 85.4
    values: [2, 4, 6, 8],
    change: (v) => `Scale on the reactor's jacket wall grows to ${v}× today's.`,
    question: 'Where does the reactor temperature go?',
    measureLabel: 'Reactor temperature', unit: '°C', decimals: 1,
    range: [72, 90], bands: { green: 0.8, yellow: 2 },
    equation: { text: '1/U = 1/hᵢ + R_f + 1/h_j', highlight: 'R_f' },
    apply: (i, v) => r100(i, { jacketFouling: i.r100.jacketFouling * v }),
    measure: (r) => r.r100.tempC,
    why: (b, a) =>
      `Scale adds resistance R_f between the reaction and the coolant, so less heat leaves and the reactor runs hotter: ${n(b, 1)} → ${n(a, 1)} °C. This is how a reactor drifts toward its limit over months.`,
  },
  {
    ...RX,
    id: 'r_feed_flow_T', // 74.6 → 66.6 / 71.8 / 77.9 / 80.6
    values: [0.75, 0.9, 1.15, 1.3],
    change: (v) => `The feed flow into the reactor ${scale(v)}.`,
    question: 'Where does the reactor temperature go?',
    measureLabel: 'Reactor temperature', unit: '°C', decimals: 1,
    range: [60, 88], bands: { green: 1, yellow: 2.5 },
    equation: { text: 'Q_gen = (−ΔH) · F_A0 · X', highlight: 'F_A0' },
    apply: (i, v) => r100(i, { feedFlowM3s: i.r100.feedFlowM3s * v }),
    measure: (r) => r.r100.tempC,
    why: (b, a) =>
      `The heat released is set by how much reactant arrives, F_A0. ${a > b ? 'More feed releases more heat than the jacket can take at the old temperature' : 'Less feed releases less heat'}, so the reactor settles at ${n(a, 1)} °C instead of ${n(b, 1)} °C.`,
  },
  // ── Separations ──────────────────────────────────────────────────────────────────────────
  {
    ...SEP,
    id: 'v_pressure_vap', // vapour 3.25 mol % → 4.43 / 2.29 / 1.47 / 0.10
    values: [0.75, 1.25, 1.5, 2],
    change: (v) => `The pressure in the flash drum ${scale(v)}.`,
    question: 'How much of the feed flashes to vapour?',
    measureLabel: 'Flash drum vapour', unit: 'mol %', decimals: 2,
    range: [0, 8], bands: { green: 0.3, yellow: 0.8 },
    equation: { text: 'K = P^sat / P', highlight: '/ P' },
    apply: (i, v) => v102(i, { drumPressureBar: (i.v102 ?? BASELINE_V102_INPUT).drumPressureBar * v }),
    measure: (r) => r.v102?.vapourMolPct ?? 0,
    why: (b, a) =>
      `Each component's K is its vapour pressure over the drum pressure. ${a > b ? 'Lower pressure raises every K, so more liquid flashes' : 'Higher pressure lowers every K, so less liquid flashes'}: ${n(b, 2)} → ${n(a, 2)} mol %.`,
  },
  {
    ...SEP,
    id: 't_boilup_flood', // flood 70.6 % → 63.2 / 66.6 / 75.7 / 80.9
    values: [0.8, 0.9, 1.1, 1.2],
    change: (v) => `The reboiler boil-up in the column ${scale(v)}.`,
    question: 'How close does the column get to flooding?',
    measureLabel: 'Column flooding', unit: '%', decimals: 1,
    range: [55, 90], bands: { green: 1.2, yellow: 3 },
    equation: { text: '% flood = u_vapour / u_flood', highlight: 'u_vapour' },
    apply: (i, v) => t101(i, { boilupKmolH: i.t101.boilupKmolH * v }),
    measure: (r) => r.t101.maxFloodFrac * 100,
    why: (b, a) =>
      `Boil-up sets how fast vapour rises through the trays. ${a > b ? 'More vapour pushes the column closer to the flood point' : 'Less vapour moves it away from flooding'}: ${n(b, 1)} → ${n(a, 1)} %.`,
  },
  {
    ...SEP,
    id: 't_ptop_flood', // 70.6 → 69.1 / 67.7 / 66.5 / 65.4
    values: [1.1, 1.2, 1.3, 1.4],
    change: (v) => `The column's top pressure ${scale(v)}.`,
    question: 'How close does the column get to flooding?',
    measureLabel: 'Column flooding', unit: '%', decimals: 1,
    range: [55, 80], bands: { green: 0.5, yellow: 1.5 },
    equation: { text: '% flood = u_vapour / u_flood,  u_vapour = ṁ_V / (ρ_V · A)', highlight: 'ρ_V' },
    apply: (i, v) => t101(i, { topPressureBar: i.t101.topPressureBar * v }),
    measure: (r) => r.t101.maxFloodFrac * 100,
    why: (b, a) =>
      `Higher pressure makes the vapour denser, so the same mass moves slower through the trays and the column runs further from flooding: ${n(b, 1)} → ${n(a, 1)} %. A denser vapour also lowers u_flood, which is why the gain is modest. Vacuum columns flood sooner for the same reason.`,
  },
  {
    ...SEP,
    id: 't_dfrac_xd', // xD 91.3 % → 99.9 / 99.0 / 84.6 / 79.5
    values: [0.85, 0.92, 1.08, 1.15],
    change: (v) => `The share of the column's feed taken off the top ${scale(v)} (relative).`,
    question: 'What happens to the purity of the top product?',
    measureLabel: 'Column top purity', unit: '%', decimals: 1,
    range: [75, 100], bands: { green: 1, yellow: 3 },
    equation: { text: 'F · z_F = D · x_D + B · x_B', highlight: 'D · x_D' },
    apply: (i, v) => t101(i, { distillateFrac: i.t101.distillateFrac * v }),
    measure: (r) => r.t101.xD * 100,
    why: (b, a) =>
      a < b
        ? `There is only so much light component in the feed. Take more off the top and heavier material has to fill the difference, so purity falls: ${n(b, 1)} → ${n(a, 1)} %.`
        : `Take less off the top and only the lightest material makes it up, so purity rises: ${n(b, 1)} → ${n(a, 1)} %. The price is light component lost to the bottom.`,
  },
  {
    ...SEP,
    id: 't_dia_flood', // 70.6 → 85.3 / 77.4 / 64.5 / 59.6
    values: [0.9, 0.95, 1.05, 1.1],
    change: (v) => `The column is rebuilt with a diameter ${v > 1 ? `${pct(v)} larger` : `${pct(v)} smaller`}.`,
    question: 'How close does the column get to flooding?',
    measureLabel: 'Column flooding', unit: '%', decimals: 1,
    range: [55, 90], bands: { green: 1.2, yellow: 3 },
    equation: { text: 'u_vapour = ṁ_V / (ρ_V · A),  A = π D² / 4', highlight: 'A = π D² / 4' },
    apply: (i, v) => t101(i, { columnDiameterM: i.t101.columnDiameterM * v }),
    measure: (r) => r.t101.maxFloodFrac * 100,
    why: (b, a) =>
      `Area goes with the diameter squared, so a small change in diameter moves the vapour speed a lot: ${n(b, 1)} → ${n(a, 1)} %. That is why flooding decides a column's diameter.`,
  },
  {
    ...SEP,
    id: 't_feedflow_flood', // 70.6 → 68.5 / 69.4 / 74.0 / 76.8
    values: [0.8, 0.9, 1.15, 1.25],
    change: (v) => `The feed into the reactor, at the start of the plant, ${scale(v)}.`,
    question: 'How close does the column, at the end of the plant, get to flooding?',
    measureLabel: 'Column flooding', unit: '%', decimals: 1,
    range: [60, 85], bands: { green: 0.5, yellow: 1.5 },
    equation: { text: '% flood = u_vapour / u_flood', highlight: 'u_flood' },
    apply: (i, v) => r100(i, { feedFlowM3s: i.r100.feedFlowM3s * v }),
    measure: (r) => r.t101.maxFloodFrac * 100,
    why: (b, a) =>
      a > b
        ? `Boil-up is held, so the same moles of vapour rise, but more feed liquid pours down the lower trays. A heavier liquid load lowers the speed at which trays flood (u_flood). Those trays also strip out less of the light component, so their vapour is cooler and denser, which lowers u_flood further. The column runs closer to flooding: ${n(b, 1)} → ${n(a, 1)} %.`
        : `Boil-up is held, so the same moles of vapour rise, but less feed liquid pours down the lower trays. A lighter liquid load raises the speed at which trays flood (u_flood). Those trays also strip out more of the light component, so their vapour is hotter and less dense, which raises u_flood further. The column moves away from flooding: ${n(b, 1)} → ${n(a, 1)} %.`,
  },
  // ── Fluid flow ───────────────────────────────────────────────────────────────────────────
  {
    ...FL,
    id: 'p_valve_flow', // 14.6 m³/h → 4.6 / 8.8 / 20.9 / 25.5
    values: [-30, -15, 15, 30],
    change: (v) => `The opening of the pump's discharge valve ${shift(v, 'points')}.`,
    question: 'Where does the flow go?',
    measureLabel: 'Pump flow', unit: 'm³/h', decimals: 1,
    range: [0, 30], bands: { green: 1, yellow: 2.5 },
    equation: { text: 'H_system = H_static + K · Q²', highlight: 'K' },
    apply: (i, v) => pump(i, { valveOpeningPct: i.valveOpeningPct + v }),
    measure: (r) => r.flowM3h,
    why: (b, a) =>
      `The valve sets K, the steepness of the system curve. The pump runs where its curve crosses the system's, so ${a > b ? 'opening it lets the flow rise' : 'closing it pushes the flow down'}: ${n(b, 1)} → ${n(a, 1)} m³/h.`,
  },
  {
    ...FL,
    id: 'p_speed_head', // 53.3 m → 35.1 / 43.7 / 63.9 / 75.6
    values: [0.8, 0.9, 1.1, 1.2],
    change: (v) => `The pump's speed ${scale(v)}.`,
    question: 'What happens to the head the pump delivers?',
    measureLabel: 'Pump head', unit: 'm', decimals: 1,
    range: [25, 85], bands: { green: 2, yellow: 5 },
    equation: { text: 'H₂ / H₁ = (N₂ / N₁)²', highlight: '(N₂ / N₁)²' },
    apply: (i, v) => pump(i, { speedRpm: i.speedRpm * v }),
    measure: (r) => r.headM,
    why: (b, a) =>
      `By the affinity laws head goes roughly with speed squared, so a ${a > b ? 'faster' : 'slower'} pump changes head much more than speed: ${n(b, 1)} → ${n(a, 1)} m.`,
  },
  {
    ...FL,
    id: 'p_speed_flow', // 14.6 → 9.6 / 12.2 / 16.8 / 19.0
    values: [0.8, 0.9, 1.1, 1.2],
    change: (v) => `The pump's speed ${scale(v)}.`,
    question: 'Where does the flow go?',
    measureLabel: 'Pump flow', unit: 'm³/h', decimals: 1,
    range: [5, 25], bands: { green: 0.8, yellow: 2 },
    equation: { text: 'Q₂ / Q₁ = N₂ / N₁ (pump alone)', highlight: 'N₂ / N₁' },
    apply: (i, v) => pump(i, { speedRpm: i.speedRpm * v }),
    measure: (r) => r.flowM3h,
    why: (b, a) =>
      `On its own a pump's flow follows its speed, but here it must also lift liquid against a fixed static head, so the flow moves by more than the speed did: ${n(b, 1)} → ${n(a, 1)} m³/h.`,
  },
  {
    ...FL,
    id: 'p_impeller_flow', // 14.6 → 11.0 / 12.2 / 13.4 / 15.7
    values: [0.85, 0.9, 0.95, 1.05],
    change: (v) => (v > 1 ? `The pump's impeller is swapped for one ${pct(v)} larger in diameter.` : `The pump's impeller is trimmed to a diameter ${pct(v)} smaller.`),
    question: 'Where does the flow go?',
    measureLabel: 'Pump flow', unit: 'm³/h', decimals: 1,
    range: [5, 20], bands: { green: 0.5, yellow: 1.2 },
    equation: { text: 'H ∝ D²,  Q ∝ D', highlight: 'H ∝ D²' },
    apply: (i, v) => pump(i, { impellerDiaMm: i.impellerDiaMm * v }),
    measure: (r) => r.flowM3h,
    why: (b, a) =>
      `A ${a > b ? 'larger' : 'smaller'} impeller ${a > b ? 'raises' : 'lowers'} the head with the diameter squared, which shifts where the pump meets the system curve: ${n(b, 1)} → ${n(a, 1)} m³/h.`,
  },
  {
    ...FL,
    id: 'p_lift_flow', // 14.6 → 15.7 / 15.2 / 13.8 / 12.9
    values: [-6, -3, 4, 8],
    change: (v) => `The height the pump must lift the liquid ${shift(v, 'm')}.`,
    question: 'Where does the flow go?',
    measureLabel: 'Pump flow', unit: 'm³/h', decimals: 1,
    range: [10, 18], bands: { green: 0.25, yellow: 0.6 },
    equation: { text: 'H_system = H_static + K · Q²', highlight: 'H_static' },
    apply: (i, v) => pump(i, { staticLiftM: i.staticLiftM + v }),
    measure: (r) => r.flowM3h,
    why: (b, a) =>
      `Static lift moves the whole system curve ${a < b ? 'up' : 'down'}, so it meets the pump curve at a ${a < b ? 'lower' : 'higher'} flow: ${n(b, 1)} → ${n(a, 1)} m³/h.`,
  },
  {
    ...FL,
    id: 'p_temp_npsh', // margin 10.8 m → 9.9 / 9.1 / 8.0 / 6.4
    values: [30, 40, 50, 60],
    change: (v) => `The liquid in the pump ${shift(v, '°C')}.`,
    question: 'How much margin is left against cavitation?',
    measureLabel: 'NPSH margin', unit: 'm', decimals: 1,
    range: [0, 14], bands: { green: 0.4, yellow: 1 },
    equation: { text: 'NPSHa = (P_s − P_v) / ρg + z − h_f,  margin = NPSHa − NPSHr', highlight: 'P_v' },
    apply: (i, v) => pump(i, { liquidTempC: i.liquidTempC + v }),
    measure: (r) => r.npshMarginM,
    why: (b, a) =>
      `A hotter liquid has a higher vapour pressure P_v, which eats into the suction head, and the loss grows faster the hotter it gets: ${n(b, 1)} → ${n(a, 1)} m.`,
  },
];
