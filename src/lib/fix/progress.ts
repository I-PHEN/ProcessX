/** Solved cases and the least each one has cost, kept in this browser. */
type Store = Readonly<Record<string, Readonly<Record<string, number>>>>;

const KEY = 'processx.fix.v1';
const NONE: Readonly<Record<string, number>> = {};
const listeners = new Set<() => void>();
let cache: Store | null = null;

export function parseFix(raw: string | null): Store {
  try {
    const out: Record<string, Record<string, number>> = {};
    for (const [lab, cases] of Object.entries(JSON.parse(raw ?? '{}') ?? {})) {
      for (const [id, best] of Object.entries((cases ?? {}) as Record<string, unknown>)) {
        if (typeof best === 'number' && Number.isFinite(best) && best >= 0) (out[lab] ??= {})[id] = best;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function read(): Store {
  if (cache) return cache;
  if (typeof window === 'undefined') return {};
  try {
    cache = parseFix(window.localStorage.getItem(KEY));
  } catch {
    cache = {};
  }
  return cache;
}

export const solvedCases = (lab: string) => read()[lab] ?? NONE;
export const solvedCasesServer = () => NONE;

export const keepBest = (store: Store, lab: string, id: string, usd: number): Store =>
  (store[lab]?.[id] ?? Infinity) <= usd ? store : { ...store, [lab]: { ...store[lab], [id]: usd } };

export function recordSolved(lab: string, id: string, usd: number): void {
  const next = keepBest(read(), lab, id, usd);
  if (next === cache) return;
  cache = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage blocked: it lasts for this page only
  }
  listeners.forEach((fn) => fn());
}

export function subscribeFix(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
