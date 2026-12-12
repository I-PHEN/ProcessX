import type { PumpWarningCode } from './schema';

export interface PumpRagChunk {
  id: string;
  title: string;
  keywords: string[];
  warningMatches: PumpWarningCode[];
  partMatches: string[];
  body: string;
}

export interface PumpRagResult {
  formatted: string;
  selectedTopicIds: string[];
  relevantTopicIds: string[];
}

const PUMP_RAG_CHUNKS: PumpRagChunk[] = [
  {
    id: 'pump_curve_system',
    title: 'Pump curve meets system curve',
    keywords: ['curve', 'operating point', 'system', 'throttle', 'valve', 'head', 'flow', 'fv-100', 'bep'],
    warningMatches: ['OUTSIDE_POR', 'RUNOUT', 'VALVE_WASTE', 'FEED_SHORT'],
    partMatches: ['casing', 'fv100', 'ft100'],
    body:
      'A centrifugal pump does not pick its own flow. Its head falls as flow rises; the system needs static head plus friction that rises with flow squared. The pump runs where the two curves cross. Closing FV-100 adds valve loss, steepening the system curve and moving the point left. Slowing the VFD lowers the whole pump curve by the affinity laws. The preferred operating region (API 610) is 70 to 120 % of the best efficiency point flow.',
  },
  {
    id: 'npsh_cavitation',
    title: 'NPSH and cavitation',
    keywords: ['npsh', 'cavitation', 'cavitate', 'bubbles', 'gravel', 'noise', 'vapour', 'vapor', 'suction', 'hot', 'boil', 'lift', 'pi-101'],
    warningMatches: ['CAVITATION', 'NPSH_MARGIN_LOW', 'SUCTION_THROTTLED', 'STRAINER_BLOCKED'],
    partMatches: ['impeller', 'pi101', 't100', 'strainer', 'hv101', 'suction_line'],
    body:
      'NPSH available is the absolute pressure head at the suction flange above the liquid vapour pressure: tank pressure plus level minus suction losses minus vapour pressure. NPSH required (NPSH3) is what the pump needs before it loses 3 % of its head; it rises steeply with flow. Hot liquid, a suction lift, a throttled suction valve or a blocked strainer all cut NPSHa. Hydraulic Institute 9.6.1 recommends a margin ratio of at least 1.1 to 1.5 on top of NPSH3 depending on service.',
  },
  {
    id: 'affinity_energy',
    title: 'Affinity laws and energy',
    keywords: ['speed', 'vfd', 'rpm', 'affinity', 'energy', 'power', 'cost', 'kw', 'save', 'cube', 'trim', 'impeller diameter'],
    warningMatches: ['VALVE_WASTE', 'MOTOR_OVERLOAD'],
    partMatches: ['vfd', 'motor', 'impeller'],
    body:
      'For one pump, flow scales with speed, head with speed squared and power with speed cubed. Trimming the impeller follows similar laws over small cuts. Throttling a valve burns the excess pressure as heat; slowing the pump removes it at the source, which is why VFD control of a pump with mostly friction head saves a lot of energy. Where static head dominates, the saving is smaller because the pump cannot slow much before it stops delivering.',
  },
  {
    id: 'low_flow',
    title: 'Running too far back on the curve',
    keywords: ['deadhead', 'closed', 'shut', 'minimum flow', 'recirculation', 'vibration', 'overheat', 'radial', 'bearing'],
    warningMatches: ['DEADHEAD', 'BELOW_MCSF', 'SUCTION_RECIRCULATION', 'HIGH_VIBRATION'],
    partMatches: ['bearing_frame', 'mech_seal', 'check_valve', 'casing'],
    body:
      'Far below BEP the volute pressure is uneven, so radial thrust on the shaft rises (Stepanoff), and flow reverses at the impeller eye (suction recirculation), raising vibration. With the discharge shut nearly all shaft power heats the trapped liquid; a small casing can reach boiling in minutes and the seal runs dry. Vibration zones follow ISO 10816-7: A and B are acceptable, C is for limited periods, D damages the pump.',
  },
  {
    id: 'faults_mechanical',
    title: 'Wear rings, reverse rotation and parallel pumps',
    keywords: ['wear ring', 'clearance', 'leak', 'reverse', 'backwards', 'rotation', 'parallel', 'two pumps', 'p-100b', 'standby', 'gas', 'air'],
    warningMatches: ['WORN_WEAR_RINGS', 'REVERSE_ROTATION', 'GAS_BINDING', 'GAS_LOCK'],
    partMatches: ['wear_rings', 'coupling', 'p100b', 'motor'],
    body:
      'Worn wear rings let discharge liquid leak back to suction, so the pump delivers less at every head and efficiency falls. A motor with two phases swapped spins the impeller backwards: it still makes some head, often about half, and is easy to miss on the gauges. Two identical pumps in parallel add flow at each head, but against a friction-heavy system the total rises far less than double and each pump runs further back on its curve. Free gas collects in the impeller eye; a few percent cuts head, about 10 % stops the pump moving liquid.',
  },
];

export function retrievePumpContext(params: {
  query: string;
  selectedPartId: string | null;
  activeWarnings: PumpWarningCode[];
}): PumpRagResult {
  const q = params.query.toLowerCase();
  const scored = PUMP_RAG_CHUNKS.map((chunk) => {
    let score = 0;
    if (params.selectedPartId && chunk.partMatches.includes(params.selectedPartId)) score += 4;
    for (const w of params.activeWarnings) if (chunk.warningMatches.includes(w)) score += 6;
    for (const kw of chunk.keywords) if (q.includes(kw)) score += 2;
    if (chunk.id === 'pump_curve_system') score += 1;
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

export function retrievePumpTopics(query: string, limit = 2): PumpRagChunk[] {
  const q = query.toLowerCase();
  return PUMP_RAG_CHUNKS.map((chunk) => ({
    chunk,
    score: chunk.keywords.reduce((acc, kw) => acc + (q.includes(kw) ? 1 : 0), 0),
  }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.chunk);
}
