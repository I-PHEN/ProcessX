import type { EquipmentCatalogEntry } from './types';

export const EQUIPMENT_REGISTRY: EquipmentCatalogEntry[] = [
  {
    id: 'distillation',
    slug: 'distillation',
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
    tag: 'E-100',
    name: 'Shell & Tube Heat Exchanger',
    shortTitle: 'Shell & Tube Exchanger',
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
    tag: 'R-100',
    name: 'Jacketed Exothermic CSTR',
    shortTitle: 'Jacketed CSTR',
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
    id: 'boiler',
    slug: 'boiler',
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
];

export function getEquipmentBySlug(slug: string): EquipmentCatalogEntry | undefined {
  return EQUIPMENT_REGISTRY.find((entry) => entry.slug === slug);
}

/** The order feed travels through the plant: pump, reactor, cooler, flash drum, column; then the utilities. */
export const LAB_PROCESS_ORDER = ['P-100', 'R-100', 'E-100', 'V-102', 'T-101', 'B-101'];

/** Every live lab, in process order. */
export function liveLabs(): EquipmentCatalogEntry[] {
  return EQUIPMENT_REGISTRY.filter((e) => e.status === 'live').sort(
    (a, b) => LAB_PROCESS_ORDER.indexOf(a.tag) - LAB_PROCESS_ORDER.indexOf(b.tag),
  );
}
