/** Every part of the generator, in one place. */
import { definePartCatalog } from '@/lib/machine/partCatalog';
import { APART, AXIS_Y, BEARINGS_X, COOLER, EXCITER, FAN_X, LEAN_GAUGE, SWITCH, THERMOMETER } from './layout';
import { BASELINE_GENERATOR_INPUT, type GeneratorResult } from './schema';
import { solveGenerator } from './solver';

type R = GeneratorResult;
const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
const designSupport = solveGenerator(BASELINE_GENERATOR_INPUT).supportMVAr;
export const supportPct = (r: R) => (100 * r.supportMVAr) / designSupport;
export const READ = {
  power: (r: R) => `${r.powerMW.toFixed(1)} MW`,
  shaft: (r: R) => `${r.inputs.shaftMW.toFixed(0)} MW`,
  grip: (r: R) => `${r.gripMW.toFixed(0)} MW`,
  lean: (r: R) => (r.trip === 'slip' ? 'let go' : `${r.leanDeg.toFixed(0)} degrees`),
  current: (r: R) => `${(r.currentKA * 1000).toFixed(0)} amps`,
  rush: (r: R) => `${n0(r.slipKA * 1000)} amps`,
  coil: (r: R) => `${r.coilC.toFixed(0)} °C`,
  magnetC: (r: R) => `${r.magnetC.toFixed(0)} °C`,
  field: (r: R) => `${r.inputs.fieldPct.toFixed(0)} %`,
  support: (r: R) => (r.supportMVAr < 0 ? 'asking for help' : `${supportPct(r).toFixed(0)} %`),
  water: (r: R) => `${r.inputs.coolingPct.toFixed(0)} %`,
  waterC: (r: R) => `${r.inputs.coolantC.toFixed(0)} °C`,
  dust: (r: R) => `${r.inputs.dustPct.toFixed(0)} %`,
  kept: (r: R) => `${r.efficiencyPct.toFixed(1)} %`,
  rpm: (r: R) => `${n0(r.rpm)} turns a minute`,
  loss: (r: R) => `${n0(r.lossKW)} kW`,
  switch: (r: R) => (r.inputs.breaker === 'closed' && !r.trip ? 'closed' : 'open'),
  volts: (r: R) => `${n0(r.terminalKV * 1000)} volts`,
} as const;

export const GENERATOR_PARTS = definePartCatalog<R>([
  {
    id: 'casing', tag: 'G-101', title: 'Generator Casing', tier: 'hydraulic', name: 'casing', line: 'It holds everything still, and keeps the cooling air going round inside.',
    reads: 'Electricity made', live: [['Power', READ.power], ['Push turned into power', READ.kept], ['Lost as heat', READ.loss]],
    summary: 'The shell round the iron and copper, opened at the front.', detail: 'It is bolted down hard: the pull that turns the magnet also tries to turn the whole machine over.', equation: '\\eta = P_{out}/P_{shaft}',
    view: 'overview', sources: ['losses'], at: [-0.5, AXIS_Y + 0.95, 0.45], size: [3.6, 2.5, 2.4], pad: 1.6, aliases: ['casing', 'generator', 'shell', 'frame', 'g-101'], apart: [1, [...APART.frame]], primary: true,
  },
  {
    id: 'magnet', tag: 'Rotor', title: 'Magnet', tier: 'core', name: 'magnet', line: 'It is one long piece of steel that spins, with a north pole on one side and a south pole on the other.',
    reads: 'The most it can hold on to', live: [['Its grip', READ.grip], ['Leaning ahead by', READ.lean], ['Speed', READ.rpm]],
    summary: 'A steel cylinder made into a magnet by the coil let into it.', detail: 'Red marks the north pole and blue the south. The grid holds on to it like a rubber band: it cannot run ahead, it can only lean.', equation: 'P = \\frac{E V}{X_d} \\sin\\delta',
    view: 'magnet', sources: ['round_rotor'], at: [-0.25, AXIS_Y + 0.18, 0.46], size: [2.4, 1.0, 1.0], pad: 1.5, aliases: ['magnet', 'rotor', 'spinning magnet', 'field'], apart: [3, [...APART.magnet]], primary: true,
  },
  {
    id: 'magnet_coil', tag: 'Field winding', title: 'Magnet Coil', tier: 'core', name: 'magnet coil', line: 'It is the copper laid into the magnet, and the current in it makes the magnetism.',
    reads: 'Running at', live: [['Temperature', READ.magnetC], ['Current in it', READ.field]],
    summary: 'Copper bars in slots along the magnet.', detail: 'If turns touch each other, part of the coil does nothing. The rest has to work harder and one side of the shaft gets hot.', equation: 'Q \\propto I_f^2',
    view: 'magnet', sources: ['heating', 'round_rotor'], at: [0.45, AXIS_Y + 0.05, 0.52], size: [2.2, 1.0, 0.8], pad: 1.6, aliases: ['magnet coil', 'field winding', 'rotor winding', 'field coil'], apart: [3, [...APART.magnet]],
  },
  {
    id: 'coils', tag: 'Stator winding', title: 'Copper Coils', tier: 'core', name: 'copper coils', line: 'They stand still while the magnet sweeps past, and every sweep pushes electricity along them.',
    reads: 'Running at', live: [['Temperature', READ.coil], ['Current', READ.current], ['Rush while slipping', READ.rush]],
    summary: 'Bars of copper lying in the iron all round the magnet, joined at both ends.', detail: 'They get hot with the square of the current. The insulation round them is the part that wears out.', equation: 'T - T_{air} \\propto I^2',
    view: 'coils', sources: ['heating'], at: [1.3, AXIS_Y + 0.68, 0.3], size: [2.8, 1.8, 1.4], pad: 1.6, aliases: ['copper coils', 'coils', 'stator winding', 'windings', 'copper'], apart: [2, [...APART.iron]], primary: true,
  },
  {
    id: 'iron', tag: 'Stator core', title: 'Iron Core', tier: 'core', name: 'iron core', line: 'It leads the magnetism round and through the copper, and it is built from thousands of thin sheets.',
    reads: 'Air passages blocked', live: [['Blocked by dust', READ.dust], ['Lost as heat', READ.loss]],
    summary: 'A ring of thin iron sheets with slots for the copper.', detail: 'Solid iron would heat itself up. Thin sheets, each with a coat of varnish, stop most of that. The gaps between packets let air through.', equation: 'n/a',
    view: 'coils', sources: ['heating'], at: [0.35, AXIS_Y + 0.82, 0.25], size: [2.3, 2.0, 1.4], pad: 1.6, aliases: ['iron core', 'iron', 'stator', 'core', 'laminations'], apart: [2, [...APART.iron]],
  },
  {
    id: 'fan', tag: 'Fan', title: 'Shaft Fan', tier: 'hydraulic', name: 'fan', line: 'It sits on the shaft and blows air through the machine for as long as it turns.',
    reads: 'Heat to carry away', live: [['Heat', READ.loss], ['Speed', READ.rpm]],
    summary: 'Blades on the shaft at the end of the magnet.', detail: 'The same air goes round and round: past the copper, down through the coolers, and back.', equation: 'n/a',
    view: 'cooling', sources: ['heating'], at: [FAN_X, AXIS_Y - 0.3, 0.42], size: [0.3, 1.1, 1.1], pad: 2, aliases: ['fan', 'blower'], apart: [3, [...APART.magnet]],
  },
  {
    id: 'air_coolers', tag: 'E-101', title: 'Air Coolers', tier: 'hydraulic', name: 'air coolers', line: 'They take the heat out of the air with cold water, before it goes round again.',
    reads: 'Water getting through', live: [['Water', READ.water], ['Water arrives at', READ.waterC], ['Heat to carry away', READ.loss]],
    summary: 'Finned tubes under the machine, with water inside.', detail: 'Less water or warmer water, and everything inside runs warmer by the same amount.', equation: 'T_{air} = T_w + \\Delta T / q^{0.8}',
    view: 'cooling', sources: ['heating'], at: [COOLER[0], COOLER[1], COOLER[2] + 0.12], size: [2.6, 0.6, 0.5], pad: 1.7, aliases: ['air coolers', 'cooler', 'coolers', 'cooling water', 'e-101'], primary: true,
  },
  {
    id: 'field_supply', tag: 'EX-101', title: 'Field Supply', tier: 'instrumentation', name: 'field supply', line: 'It feeds the magnet its current, and so decides how strong the magnet is.',
    reads: 'Current to the magnet', live: [['Field', READ.field], ['The most the magnet can hold', READ.grip], ['Help for the grid', READ.support]],
    summary: 'A small generator on the same shaft that magnetises the big one.', detail: 'More field gives a tighter grip and holds up the voltage of the whole neighbourhood. It also heats the magnet’s coil.', equation: 'E \\propto I_f',
    view: 'field', sources: ['round_rotor'], at: [EXCITER[0], EXCITER[1] + 0.12, 0.42], size: [0.9, 1.0, 1.0], pad: 2, aliases: ['field supply', 'exciter', 'excitation', 'ex-101'], primary: true,
  },
  {
    id: 'grid_switch', tag: 'CB-101', title: 'Grid Switch', tier: 'instrumentation', name: 'grid switch', line: 'It joins the coils to everybody else’s, or cuts them off.',
    reads: 'It is', live: [['Switch', READ.switch], ['Voltage', READ.volts], ['Current', READ.current]],
    summary: 'Three contacts in a cabinet, one for each wire.', detail: 'It may only close when both sides beat in step. Close it at the wrong moment and the magnet is wrenched into line.', equation: 'n/a',
    view: 'switch', sources: ['slip'], at: [SWITCH[0], SWITCH[1] + 0.45, SWITCH[2] + 0.36], size: [1.0, 2.0, 0.7], pad: 1.8, aliases: ['grid switch', 'switch', 'breaker', 'circuit breaker', 'cb-101'], primary: true,
  },
  {
    id: 'bearings', tag: 'Bearings', title: 'Bearings', tier: 'core', name: 'bearings', line: 'They carry the magnet at both ends, on a film of oil.',
    reads: 'Turning at', live: [['Speed', READ.rpm], ['Pushed by the turbine with', READ.shaft]],
    summary: 'One at each end.', detail: 'A magnet with a hot side bends a little, and the bearings are the first to feel it.', equation: 'n/a',
    view: 'overview', sources: ['losses'], at: [BEARINGS_X[1], AXIS_Y + 0.05, 0.42], size: [0.5, 1.4, 0.8], pad: 2, aliases: ['bearing', 'bearings'],
  },
  {
    id: 'lean_gauge', tag: 'ZI-101', title: 'Lean Gauge', tier: 'instrumentation', name: 'lean gauge', line: 'It shows how far the magnet leans ahead of the grid, which is how close it is to letting go.',
    reads: 'Leaning by', live: [['Lean', READ.lean], ['Its grip', READ.grip]],
    summary: 'The angle between the magnet and the pull of the grid.', detail: 'Engineers call it the load angle. More power or a weaker magnet both make it grow.', equation: '\\sin\\delta = P X_d / E V',
    view: 'lean', sources: ['round_rotor'], at: [LEAN_GAUGE[0], LEAN_GAUGE[1], LEAN_GAUGE[2]], size: [0.35, 0.35, 0.2], pad: 3, aliases: ['lean gauge', 'load angle', 'angle', 'zi-101', 'lean'], apart: [1, [...APART.frame]], primary: true,
  },
  {
    id: 'coil_thermometer', tag: 'TI-101', title: 'Coil Thermometer', tier: 'instrumentation', name: 'coil thermometer', line: 'It is buried in the hottest slot and tells you how the insulation feels.',
    reads: 'Hottest copper', live: [['Coils', READ.coil], ['Magnet coil', READ.magnetC]],
    summary: 'Reads the hottest spot between two bars.', detail: 'Alarm at 115 °C and trip at 130 °C.', equation: 'n/a',
    view: 'overview', sources: ['heating'], at: [THERMOMETER[0], THERMOMETER[1], THERMOMETER[2]], size: [0.3, 0.3, 0.2], pad: 3.4, aliases: ['coil thermometer', 'thermometer', 'temperature gauge', 'ti-101'], apart: [1, [...APART.frame]], primary: true,
  },
]);
