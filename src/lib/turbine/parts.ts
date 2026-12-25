/** Every part of the steam turbine, in one place. */
import { definePartCatalog } from '@/lib/machine/partCatalog';
import { APART, AXIS_Y, CHEST, COUPLING_X, INLET_GAUGE, OIL_PUMP, SPEED_GAUGE, STOP_VALVE, VACUUM_GAUGE } from './layout';
import type { TurbineResult } from './schema';

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
export const READ = {
  power: (r: TurbineResult) => `${(r.powerKW / 1000).toFixed(1)} MW`,
  steam: (r: TurbineResult) => `${r.steamKgS.toFixed(1)} kilos a second`,
  arrives: (r: TurbineResult) => `${Math.round(r.inputs.steamBar)} bar`,
  hot: (r: TurbineResult) => `${Math.round(r.inputs.steamC)} °C`,
  first: (r: TurbineResult) => `${r.inletBar.toFixed(0)} bar`,
  out: (r: TurbineResult) => `${r.inputs.exhaustBar.toFixed(2)} bar`,
  outC: (r: TurbineResult) => `${Math.round(r.exhaustC)} °C`,
  wet: (r: TurbineResult) => `${r.exhaustWetPct.toFixed(1)} %`,
  swell: (r: TurbineResult) => `${n0(r.swell)} times`,
  rpm: (r: TurbineResult) => `${n0(r.rpm)} turns a minute`,
  peak: (r: TurbineResult) => `${n0(r.peakRpm)} turns a minute`,
  pull: (r: TurbineResult) => `${r.bladePullT.toFixed(0)} tonnes`,
  tip: (r: TurbineResult) => `${Math.round(r.tipMs)} metres a second`,
  bearing: (r: TurbineResult) => `${Math.round(r.bearingC)} °C`,
  oil: (r: TurbineResult) => `${Math.round(r.inputs.oilPct)} %`,
  valve: (r: TurbineResult) => `${Math.round(r.inputs.valvePct)} %`,
  salt: (r: TurbineResult) => `${Math.round(r.inputs.saltPct)} %`,
  kept: (r: TurbineResult) => `${r.efficiencyPct.toFixed(0)} %`,
  leaving: (r: TurbineResult) => `${(r.leavingKW / 1000).toFixed(1)} MW`,
  governor: (r: TurbineResult) => (r.inputs.governor === 'working' ? 'yes' : 'stuck'),
  grid: (r: TurbineResult) => (r.inputs.load === 'grid' ? 'holding on' : 'gone'),
} as const;

export const TURBINE_PARTS = definePartCatalog<TurbineResult>([
  {
    id: 'casing', tag: 'ST-101', title: 'Turbine Casing', tier: 'hydraulic', name: 'casing', line: 'It is the thick steel shell that keeps the steam on its way through the blades.',
    reads: 'Pressure at the first row', live: [['First row', READ.first], ['Steam arrives at', READ.arrives], ['Work kept', READ.kept]],
    summary: 'The shell round the blades, opened at the front so you can see in.', detail: 'It is narrow where steam is dense and wide where it is thin. The cut edge is painted red.', equation: 'W = \\dot m (h_1 - h_2)',
    view: 'overview', sources: ['if97', 'stodola'], at: [-0.35, AXIS_Y + 0.62, 0.42], size: [2.8, 2.4, 2.4], pad: 1.6, aliases: ['casing', 'turbine', 'shell', 'cylinder', 'st-101'], apart: [1, [...APART.casing]], primary: true,
  },
  {
    id: 'moving_blades', tag: 'Blades', title: 'Moving Blades', tier: 'core', name: 'moving blades', line: 'They are pushed round by the steam, row after row, and turn the shaft.',
    reads: 'Power made', live: [['Power', READ.power], ['Work kept', READ.kept], ['Salt on them', READ.salt]],
    summary: 'Nine rows of blades on one shaft. Each row takes a share of the push out of the steam.', detail: 'The steam thins out as it gives up its pressure, so each row is longer than the one before.', equation: '\\Delta h_{row} = \\eta \\, (h - h_s)',
    view: 'blades', sources: ['baumann', 'if97'], at: [0.05, AXIS_Y + 0.42, 0.5], size: [1.9, 1.5, 1.5], pad: 1.5, aliases: ['blades', 'moving blades', 'rotor blades', 'buckets', 'rows'], apart: [3, [...APART.rotor]], primary: true,
  },
  {
    id: 'still_blades', tag: 'Nozzles', title: 'Still Blades', tier: 'core', name: 'still blades', line: 'They never move, and they turn the steam round so that it hits the next row head on.',
    reads: 'Steam going through', live: [['Steam', READ.steam], ['Salt on them', READ.salt]],
    summary: 'Rings of fixed blades between the moving rows. They aim the steam.', detail: 'After each push the steam swirls the wrong way. These straighten it and speed it up again. Only the back half is shown.', equation: 'c = \\sqrt{2 \\, \\Delta h}',
    view: 'blades', sources: ['stodola'], at: [0.4, AXIS_Y - 0.62, 0.42], size: [1.9, 1.6, 1.2], pad: 1.6, aliases: ['still blades', 'stator', 'nozzles', 'guide vanes', 'diaphragm', 'fixed blades'], apart: [2, [...APART.still]],
  },
  {
    id: 'last_blades', tag: 'Row 9', title: 'Last Blades', tier: 'core', name: 'last blades', line: 'They are the longest and hardest pulled, and they meet the wettest steam.',
    reads: 'Pull on each one', live: [['Pull on one blade', READ.pull], ['Tips move at', READ.tip], ['Water in the steam', READ.wet]],
    summary: 'The last row: over a metre from the shaft to the tip.', detail: 'The pull on them grows with the square of speed. Water droplets hit their backs and wear them away.', equation: 'F = m \\, r \\, \\omega^2',
    view: 'last', sources: ['blade_pull', 'baumann'], at: [1.16, AXIS_Y + 0.35, 0.92], size: [0.4, 2.1, 1.2], pad: 1.4, aliases: ['last blades', 'last row', 'long blades', 'last stage'], apart: [3, [...APART.rotor]], primary: true,
  },
  {
    id: 'shaft', tag: 'Shaft', title: 'Shaft', tier: 'core', name: 'shaft', line: 'It carries every row of blades and takes their push out to the generator.',
    reads: 'Turning at', live: [['Speed', READ.rpm], ['Fastest it went', READ.peak]],
    summary: 'One solid forging that carries all nine rows.', detail: 'Drawn turning slowly so that you can follow it. The real speed is on the gauge.', equation: 'E = \\tfrac12 J \\omega^2',
    view: 'overview', sources: ['swing'], at: [1.95, AXIS_Y, 0.14], size: [3.6, 0.4, 0.4], pad: 1.2, aliases: ['shaft', 'rotor', 'spindle'], apart: [3, [...APART.rotor]],
  },
  {
    id: 'governor_valve', tag: 'GV-101', title: 'Governor Valve', tier: 'instrumentation', name: 'governor valve', line: 'It decides how much steam gets in, and shuts at once if the shaft starts to run away.',
    reads: 'Open', live: [['Open', READ.valve], ['Free to move', READ.governor], ['Steam', READ.steam]],
    summary: 'A row of valves over the inlet, worked by the shaft’s own speed.', detail: 'On the grid it sets the power. If the grid lets go it has about a third of a second to shut.', equation: '\\dot m \\propto \\sqrt{p_0^2 - p_1^2}',
    view: 'governor', sources: ['stodola', 'swing'], at: [CHEST[0], CHEST[1] + 0.28, 0.4], size: [0.7, 0.9, 0.9], pad: 1.9, aliases: ['governor', 'governor valve', 'control valve', 'gv-101', 'throttle'], apart: [1, [...APART.casing]], primary: true,
  },
  {
    id: 'stop_valve', tag: 'SV-101', title: 'Stop Valve', tier: 'instrumentation', name: 'stop valve', line: 'It waits behind everything else, and slams shut if the turbine goes too fast.',
    reads: 'Steam behind it', live: [['Steam arrives at', READ.arrives], ['Temperature', READ.hot], ['Fastest it went', READ.peak]],
    summary: 'The last chance: a separate valve with its own trigger, set a tenth above normal speed.', detail: 'It has one job and hopes never to do it. Good stations test it every week.', equation: '\\omega > 1.1 \\, \\omega_0',
    view: 'governor', sources: ['swing'], at: [STOP_VALVE[0], STOP_VALVE[1] + 0.1, 0.22], size: [0.7, 0.9, 0.6], pad: 2, aliases: ['stop valve', 'trip valve', 'emergency valve', 'sv-101'], primary: true,
  },
  {
    id: 'bearings', tag: 'Bearings', title: 'Bearings', tier: 'core', name: 'bearings', line: 'They carry the shaft on a film of oil thinner than a hair, so that steel never touches steel.',
    reads: 'Running at', live: [['Bearing', READ.bearing], ['Oil reaching them', READ.oil]],
    summary: 'Blocks lined with soft metal, one at each end.', detail: 'If the oil fails, the soft metal melts first and saves the shaft. That is what it is for.', equation: 'T \\approx T_{oil} + \\Delta T / q^{0.75}',
    view: 'bearing', sources: ['bearing'], at: [-2.12, AXIS_Y + 0.12, 0.4], size: [0.5, 1.4, 0.8], pad: 2, aliases: ['bearing', 'bearings', 'journal bearing'], primary: true,
  },
  {
    id: 'oil_pump', tag: 'OP-101', title: 'Oil Pump', tier: 'hydraulic', name: 'oil pump', line: 'It keeps cool oil running to the bearings, without a pause.',
    reads: 'Oil reaching the bearings', live: [['Oil', READ.oil], ['Bearing', READ.bearing]],
    summary: 'It lifts oil from the tank to both bearings.', detail: 'A second pump on batteries stands by in every real station, because the shaft takes half an hour to stop.', equation: 'n/a',
    view: 'bearing', sources: ['bearing'], at: [OIL_PUMP[0], OIL_PUMP[1] + 0.15, OIL_PUMP[2] + 0.2], size: [0.9, 0.8, 0.6], pad: 2, aliases: ['oil pump', 'lube oil', 'oil', 'op-101'],
  },
  {
    id: 'exhaust', tag: 'Exhaust', title: 'Exhaust Hood', tier: 'hydraulic', name: 'exhaust', line: 'It leads the worn-out steam down to the condenser, where it is turned back into water.',
    reads: 'Steam leaves at', live: [['Temperature', READ.outC], ['Pressure', READ.out], ['Room it takes up', READ.swell], ['Lost with its speed', READ.leaving]],
    summary: 'A wide hood under a deep vacuum.', detail: 'The condenser below keeps it nearly empty. That emptiness pulls the steam through the last rows.', equation: 'p = p_{sat}(T_c)',
    view: 'exhaust', sources: ['if97', 'leaving'], at: [1.85, AXIS_Y - 0.55, 0.75], size: [1.3, 2.6, 2.4], pad: 1.7, aliases: ['exhaust', 'hood', 'condenser neck', 'outlet'], primary: true,
  },
  {
    id: 'coupling', tag: 'Coupling', title: 'Coupling to the Generator', tier: 'core', name: 'coupling', line: 'It bolts the turbine to the generator, and through it to everybody who has a light on.',
    reads: 'The grid is', live: [['Grid', READ.grid], ['Power', READ.power], ['Speed', READ.rpm]],
    summary: 'Two bolted discs between turbine and generator.', detail: 'On the other side of it the grid holds the shaft at exactly one speed.', equation: '2H \\, \\dot\\omega = P_m - P_e',
    view: 'grid', sources: ['swing'], at: [COUPLING_X, AXIS_Y + 0.05, 0.3], size: [0.5, 0.8, 0.8], pad: 2.2, aliases: ['coupling', 'generator', 'grid', 'load'], primary: true,
  },
  {
    id: 'speed_gauge', tag: 'SI-101', title: 'Speed Gauge', tier: 'instrumentation', name: 'speed gauge', line: 'It counts how fast the shaft turns, and the governor listens to it.',
    reads: 'Speed', live: [['Speed', READ.rpm], ['Fastest it went', READ.peak]],
    summary: 'A pickup at the free end of the shaft.', detail: 'It also remembers the highest speed, which is the first thing anybody asks after a trip.', equation: 'n/a',
    view: 'bearing', sources: ['swing'], at: [SPEED_GAUGE[0], SPEED_GAUGE[1], SPEED_GAUGE[2]], size: [0.3, 0.3, 0.2], pad: 3.4, aliases: ['speed gauge', 'tachometer', 'si-101', 'speed'], primary: true,
  },
  {
    id: 'pressure_gauge', tag: 'PI-101', title: 'First Row Pressure', tier: 'instrumentation', name: 'first row gauge', line: 'It shows the pressure that is left once the steam is through the governor valve.',
    reads: 'Pressure', live: [['Pressure', READ.first], ['Steam arrives at', READ.arrives]],
    summary: 'Pressure in front of the first blades.', detail: 'If it climbs while power falls, something is blocking the way through the blades.', equation: '\\dot m = K \\sqrt{p_1^2 - p_2^2}/\\sqrt{T}',
    view: 'overview', sources: ['stodola'], at: [INLET_GAUGE[0], INLET_GAUGE[1], INLET_GAUGE[2]], size: [0.3, 0.3, 0.2], pad: 3.4, aliases: ['first row gauge', 'pressure gauge', 'inlet pressure', 'pi-101'], apart: [1, [...APART.casing]], primary: true,
  },
  {
    id: 'vacuum_gauge', tag: 'PI-102', title: 'Vacuum Gauge', tier: 'instrumentation', name: 'vacuum gauge', line: 'It shows how empty the condenser is, and lower is better.',
    reads: 'Pressure in the condenser', live: [['Condenser', READ.out], ['Steam leaves at', READ.outC]],
    summary: 'Pressure under the last blades, far below that of the air outside.', detail: 'The air we breathe is at about one bar. In here there is almost nothing.', equation: 'p = p_{sat}(T_c)',
    view: 'exhaust', sources: ['if97'], at: [VACUUM_GAUGE[0], VACUUM_GAUGE[1], VACUUM_GAUGE[2]], size: [0.3, 0.3, 0.2], pad: 3.4, aliases: ['vacuum gauge', 'vacuum', 'pi-102', 'condenser pressure'], primary: true,
  },
]);
