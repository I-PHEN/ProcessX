import type { FlashWarningCode } from './schema';

export interface FlashRagChunk {
  id: string;
  title: string;
  keywords: string[];
  warningMatches: FlashWarningCode[];
  partMatches: string[];
  body: string;
}

export interface FlashRagResult {
  formatted: string;
  selectedTopicIds: string[];
  relevantTopicIds: string[];
}

const FLASH_RAG_CHUNKS: FlashRagChunk[] = [
  {
    id: 'flash_equilibrium',
    title: 'What a flash does',
    keywords: ['flash', 'vapour fraction', 'vapor', 'boil', 'rachford', 'rice', 'k value', 'equilibrium', 'bubble', 'dew', 'pressure', 'vacuum', 'recovery', 'po'],
    warningMatches: ['NO_FLASH', 'PO_SLIP', 'VACUUM_LOST'],
    partMatches: ['shell', 'pi105', 'pt105'],
    body:
      'Feed that is hotter than its bubble point at the drum pressure partly boils on entry. Each species splits by its K value, K = γ·Psat/P: PO (bubble point 34 °C at 1 atm) has the highest K, then methanol, then water; propylene glycol hardly vaporises at all. The vapour fraction β satisfies the Rachford–Rice equation. One flash is one equilibrium stage, so it cannot make a sharp split: at 0.15 bar V-102 takes about a quarter of the PO overhead along with some methanol.',
  },
  {
    id: 'adiabatic_cooling',
    title: 'Why the drum is colder than its feed',
    keywords: ['temperature', 'cold', 'cool', 'adiabatic', 'energy', 'latent', 'heat', 'ti-105', 'hotter', 'warm feed', 'feed temperature'],
    warningMatches: ['NO_FLASH'],
    partMatches: ['ti105', 'fv300', 'inlet_device'],
    body:
      'V-102 has no heater. The heat to boil the vapour comes from the feed itself, so the liquid cools until it sits at its bubble point at the drum pressure. A hotter feed flashes more, but because PO is only about 1 % of the feed, the extra heat mostly boils methanol and water: PO recovery rises slowly while methanol losses rise fast. Lowering the pressure flashes more and cools the drum further.',
  },
  {
    id: 'souders_brown',
    title: 'Souders–Brown and vapour load',
    keywords: ['souders', 'brown', 'velocity', 'load', 'k factor', 'diameter', 'flood', 'flooding', 'overload', 'capacity', 'size'],
    warningMatches: ['VAPOUR_OVERLOAD', 'MESH_FLOODING', 'PV_SATURATED'],
    partMatches: ['shell', 'mesh_pad', 'pv105'],
    body:
      'A droplet falls if the vapour rises slower than its settling velocity. Souders and Brown wrote the allowable as v_max = K·√((ρL − ρV)/ρV). For a vertical drum with a mesh pad GPSA gives K about 0.107 m/s, derated to about 60 % under vacuum; gravity alone allows only about a third of that. Deep vacuum makes the vapour light and bulky, so the same mass flow means much more velocity. Design for 85 % of v_max or less.',
  },
  {
    id: 'mesh_and_inlet',
    title: 'Mesh pads and inlet devices',
    keywords: ['mesh', 'demister', 'pad', 'torn', 'damaged', 'plugged', 'fouled', 'dp', 'pressure drop', 'carry-over', 'carryover', 'entrainment', 'droplet', 'mist', 'vane', 'inlet', 'momentum', 'glycol', 'pg'],
    warningMatches: ['MESH_DAMAGED', 'MESH_PLUGGED', 'NO_DEMISTER', 'CARRY_OVER', 'INLET_MOMENTUM'],
    partMatches: ['mesh_pad', 'inlet_device', 'e106'],
    body:
      'A knitted wire mesh pad catches about 99.8 % of droplets above 10 µm in its working range. It loses efficiency at very low load, floods above its Souders–Brown limit, and a hole lets droplets bypass it, which shows as a ΔP that falls instead of rising. Fouling blinds part of the face so the vapour speeds up through what is left. Upstream, a vane inlet device keeps the feed jet from shattering into mist; a bare nozzle should stay under about 1400 Pa of ρv², a vane device under about 6000 Pa. Glycol cannot boil here, so PG in the overhead means liquid droplets.',
  },
  {
    id: 'foam_level_npsh',
    title: 'Foam, level and the pump below',
    keywords: ['foam', 'foaming', 'froth', 'antifoam', 'level', 'lic', 'lt-105', 'gauge glass', 'residence', 'surge', 'npsh', 'p-101', 'cavitation', 'cavitate', 'skirt', 'gravel'],
    warningMatches: ['FOAMING', 'FROTH_HIGH', 'LOW_RESIDENCE', 'HIGH_LEVEL', 'LOW_LEVEL', 'NPSH_LOW'],
    partMatches: ['lt105', 'lv105', 'p101', 'skirt', 'vortex_breaker'],
    body:
      'Foam takes up height and lowers the allowable velocity; froth that reaches the feed nozzle or the mesh pad goes straight overhead. A DP level transmitter reads froth as almost nothing, so the gauge glass and the transmitter disagree. The liquid leaving V-102 is at its boiling point, so P-101 gets NPSH only from the height of liquid above its eye: the 1.8 m skirt plus the level. Running the level low saves surge volume but costs NPSH and gives LIC-105 less than the five minutes it needs.',
  },
];

export function retrieveFlashContext(params: {
  query: string;
  selectedPartId: string | null;
  activeWarnings: FlashWarningCode[];
}): FlashRagResult {
  const q = params.query.toLowerCase();
  const scored = FLASH_RAG_CHUNKS.map((chunk) => {
    let score = 0;
    if (params.selectedPartId && chunk.partMatches.includes(params.selectedPartId)) score += 4;
    for (const w of params.activeWarnings) if (chunk.warningMatches.includes(w)) score += 6;
    for (const kw of chunk.keywords) if (q.includes(kw)) score += 2;
    if (chunk.id === 'flash_equilibrium') score += 1;
    return { chunk, score };
  }).sort((a, b) => b.score - a.score);
  const picked = scored.slice(0, 3).map((s) => s.chunk);
  let formatted = picked.map((c) => `### ${c.title}\n${c.body}`).join('\n\n');
  if (formatted.length > 2400) formatted = formatted.slice(0, 2397) + '...';
  return {
    formatted,
    selectedTopicIds: picked.map((c) => c.id),
    relevantTopicIds: scored
      .slice(0, 3)
      .filter((s) => s.score >= 4)
      .slice(0, 2)
      .map((s) => s.chunk.id),
  };
}

export function retrieveFlashTopics(query: string, limit = 2): FlashRagChunk[] {
  const q = query.toLowerCase();
  return FLASH_RAG_CHUNKS.map((chunk) => ({
    chunk,
    score: chunk.keywords.reduce((acc, kw) => acc + (q.includes(kw) ? 1 : 0), 0),
  }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.chunk);
}
