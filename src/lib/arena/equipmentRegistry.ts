import type { EquipmentCatalogEntry, MachineJob } from './types';

export const EQUIPMENT_REGISTRY: EquipmentCatalogEntry[] = [
  {
    id: 'distillation',
    slug: 'distillation',
    job: 'separate',
    tag: 'T-101',
    name: 'Sieve-Tray Distillation Column',
    shortTitle: 'Distillation Column',
    status: 'live',
    statusLabel: 'LIVE',
    versionLabel: 'LIVE',
    systemSummary: 'Benzene–Toluene · 14 stages',
    physicsSummary: 'Peng–Robinson EOS & McCabe–Thiele staged solver',
    autopsySummary: '4 live process upsets + 8 interactive mastery challenges',
    href: '/lab/distillation',
    availableInLab: true,
    access: 'free',
  },
  {
    id: 'heat-exchanger',
    slug: 'heat-exchanger',
    job: 'heat',
    tag: 'E-100',
    name: 'Shell & Tube Heat Exchanger',
    shortTitle: 'Heat Exchanger',
    status: 'live',
    statusLabel: 'LIVE',
    versionLabel: 'LIVE',
    systemSummary: 'TEMA-AES · Toluene / Cooling Water (128 Copper Tubes)',
    physicsSummary: 'Bell–Delaware, Gnielinski, Darcy ΔP & ε–NTU/Ft solver',
    autopsySummary: 'Fouling Rf, baffle bypass, plugged tubes & co-current pinch upsets',
    href: '/lab/heat-exchanger',
    availableInLab: true,
    access: 'free',
  },
  {
    id: 'pump',
    slug: 'pump',
    job: 'move',
    tag: 'P-100',
    name: 'Centrifugal Feed Pump',
    shortTitle: 'Centrifugal Pump',
    status: 'live',
    statusLabel: 'LIVE',
    versionLabel: 'LIVE',
    systemSummary: 'ISO 2858 40-200 end-suction · 7.5 kW on VFD · duty/standby',
    physicsSummary: 'Pump and system curves, affinity laws, NPSH3 cavitation & Darcy friction',
    autopsySummary: 'Hot-lift cavitation, blocked strainer, reverse rotation, worn rings, gas lock & more',
    href: '/lab/pump',
    availableInLab: true,
    access: 'free',
  },
  {
    id: 'cstr',
    slug: 'cstr',
    job: 'react',
    tag: 'R-100',
    name: 'Jacketed Exothermic CSTR',
    shortTitle: 'Stirred Reactor',
    status: 'live',
    statusLabel: 'LIVE',
    versionLabel: 'LIVE',
    systemSummary: 'ASME VIII 2.5 m³ · PO Hydrolysis (Spiral Jacket + Dual Impeller)',
    physicsSummary: 'Van Heerden multiplicity, RK4 ODE + PID, Nagata vortex & API 520 PSV',
    autopsySummary: 'Runaway relief, agitator trip, unbaffled vortex, fouling, washout & PID hunting',
    href: '/lab/cstr',
    availableInLab: true,
    access: 'free',
  },
  {
    id: 'flash-drum',
    slug: 'flash-drum',
    job: 'separate',
    tag: 'V-102',
    name: 'Vacuum Flash Drum',
    shortTitle: 'Flash Drum',
    status: 'live',
    statusLabel: 'LIVE',
    versionLabel: 'NEW',
    systemSummary: 'Vertical 1.2 m drum under vacuum · vane inlet, mesh pad, vortex breaker',
    physicsSummary: 'Rachford–Rice adiabatic flash, Souders–Brown load, mesh pad carry-over & saturated NPSH',
    autopsySummary: 'Vacuum trip, set-point drift, foam-over, torn and plugged mesh pads, low level',
    href: '/lab/flash-drum',
    availableInLab: true,
    access: 'free',
  },
  {
    id: 'decanter',
    slug: 'decanter',
    job: 'separate',
    tag: 'D-101',
    name: 'Gravity Decanter',
    shortTitle: 'Decanter',
    status: 'live',
    statusLabel: 'LIVE',
    versionLabel: 'NEW',
    systemSummary: 'Horizontal 1.2 m vessel · diverter, plate pack, overflow weir',
    physicsSummary: 'Stokes settling, drop cut size, emulsion band & interface level control',
    autopsySummary: 'Soap emulsion, glycerol valve stuck shut or open, cold rushed feed',
    href: '/lab/decanter',
    availableInLab: true,
    access: 'free',
  },
  {
    id: 'boiler',
    slug: 'boiler',
    job: 'heat',
    tag: 'B-101',
    name: 'Industrial Steam Boiler',
    shortTitle: 'Steam Boiler',
    status: 'live',
    statusLabel: 'LIVE',
    versionLabel: 'NEW',
    systemSummary: 'D-type water-tube · natural gas · 10 t/h of steam at 10 bar',
    physicsSummary: 'Combustion and stack loss, furnace radiation, IAPWS steam properties, drum balances & tube-metal temperature',
    autopsySummary: 'Low water, scaled tubes, blocked relief valve and a fire short of air',
    href: '/lab/boiler',
    availableInLab: true,
    access: 'free',
  },
  {
    id: 'compressor',
    slug: 'compressor',
    job: 'move',
    tag: 'K-101',
    name: 'Centrifugal Gas Compressor',
    shortTitle: 'Gas Compressor',
    status: 'live',
    statusLabel: 'LIVE',
    versionLabel: 'NEW',
    systemSummary: 'Three-wheel barrel · natural gas from 35 to 70 bar · 6.8 MW motor · anti-surge recycle',
    physicsSummary: 'Real-gas squeeze, performance map with affinity laws, stonewall & the Greitzer surge cycle',
    autopsySummary: 'Surge, light gas, a blocked strainer, caked wheels and a recycle valve stuck open',
    href: '/lab/compressor',
    availableInLab: true,
    access: 'free',
  },
  {
    id: 'turbine',
    slug: 'turbine',
    job: 'power',
    tag: 'ST-101',
    name: 'Condensing Steam Turbine',
    shortTitle: 'Steam Turbine',
    status: 'live',
    statusLabel: 'LIVE',
    versionLabel: 'NEW',
    systemSummary: 'Nine rows · steam at 80 bar and 510 °C · about 40 MW · vacuum exhaust',
    physicsSummary: 'IF97 steam row by row, Stodola flow, wet-steam losses, blade pull & overspeed when the grid lets go',
    autopsySummary: 'A stuck governor valve, wet steam, salt on the blades, lost vacuum and a dry bearing',
    href: '/lab/turbine',
    availableInLab: true,
    access: 'free',
  },
  {
    id: 'generator',
    slug: 'generator',
    job: 'power',
    tag: 'G-101',
    name: 'Synchronous Generator',
    shortTitle: 'Generator',
    status: 'live',
    statusLabel: 'LIVE',
    versionLabel: 'NEW',
    systemSummary: 'Two-pole magnet in copper · 47 MVA at 11,000 volts · air cooled',
    physicsSummary: 'Round-rotor theory: power as an angle, the pull-out limit, support for the grid & heating of coils and magnet',
    autopsySummary: 'A weakened field, shorted turns, blocked air passages and a closed cooling valve',
    href: '/lab/generator',
    availableInLab: true,
    access: 'free',
  },
  {
    id: 'cooling-tower',
    slug: 'cooling-tower',
    job: 'heat',
    tag: 'CT-101',
    name: 'Natural-draught Cooling Tower',
    shortTitle: 'Cooling Tower',
    status: 'live',
    statusLabel: 'LIVE',
    versionLabel: 'NEW',
    systemSummary: '55 m concrete shell · 1,900 kg/s of water · no fan anywhere',
    physicsSummary: 'Damp air and the wet-bulb limit, the wind it makes itself, evaporation & the salt left in the pool',
    autopsySummary: 'A closed drain, blocked sprays, ice on the packing and missing drop slats',
    href: '/lab/cooling-tower',
    availableInLab: true,
    access: 'free',
  },
];

export function getEquipmentBySlug(slug: string): EquipmentCatalogEntry | undefined {
  return EQUIPMENT_REGISTRY.find((entry) => entry.slug === slug);
}

/** The order feed travels through the plant (pump to column), then the machines outside it. */
export const LAB_PROCESS_ORDER = ['P-100', 'R-100', 'E-100', 'V-102', 'T-101', 'D-101', 'B-101', 'K-101', 'ST-101', 'G-101', 'CT-101'];

/** Every live lab, in process order. */
export function liveLabs(): EquipmentCatalogEntry[] {
  return EQUIPMENT_REGISTRY.filter((e) => e.status === 'live').sort(
    (a, b) => LAB_PROCESS_ORDER.indexOf(a.tag) - LAB_PROCESS_ORDER.indexOf(b.tag),
  );
}

/**
 * What a machine is for, in plain words. The labs are shown by these, a few at a time, so the pages stay
 * the same size however many machines there are. A new machine names its job in the registry and lands in
 * its group; a new job (making power, say) is one more line here.
 */
export const MACHINE_JOBS: ReadonlyArray<{ id: MachineJob; title: string }> = [
  { id: 'move', title: 'Move things' },
  { id: 'heat', title: 'Heat and cool' },
  { id: 'react', title: 'Make it react' },
  { id: 'separate', title: 'Pull it apart' },
  { id: 'power', title: 'Make power' },
];

export interface JobGroup {
  id: MachineJob;
  title: string;
  labs: EquipmentCatalogEntry[];
}

/** The live labs by what they do; jobs with no machine yet are left out. */
export function labsByJob(labs: readonly EquipmentCatalogEntry[] = liveLabs()): JobGroup[] {
  return MACHINE_JOBS.map((j) => ({ ...j, labs: labs.filter((l) => l.job === j.id) })).filter((g) => g.labs.length > 0);
}

/** "Pump, Compressor", or "Pump, Compressor and 4 more" once the names would run on. */
export function namesOf(labs: readonly EquipmentCatalogEntry[], show = 3): string {
  const names = labs.slice(0, show).map((l) => l.shortTitle);
  const more = labs.length - names.length;
  return more > 0 ? `${names.join(', ')} and ${more} more` : names.join(', ');
}
