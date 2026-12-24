/** The first answer to every Prove item, kept in this browser. A later try never replaces it. */
import type { ProveAnswer } from './types';

type Lab = Readonly<Record<string, ProveAnswer>>;
type Store = Readonly<Record<string, Lab>>;

const KEY = 'processx.prove.v1';
const NONE: Lab = {};
const listeners = new Set<() => void>();
let cache: Store | null = null;

export function parseProve(raw: string | null): Store {
  try {
    const out: Record<string, Record<string, ProveAnswer>> = {};
    for (const [lab, items] of Object.entries(JSON.parse(raw ?? '{}') ?? {})) {
      for (const [id, a] of Object.entries((items ?? {}) as Record<string, Partial<ProveAnswer>>)) {
        if (a?.mark !== 'hit' && a?.mark !== 'near' && a?.mark !== 'off') continue;
        (out[lab] ??= {})[id] = typeof a.guess === 'number' && Number.isFinite(a.guess) ? { mark: a.mark, guess: a.guess } : { mark: a.mark };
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
    cache = parseProve(window.localStorage.getItem(KEY));
  } catch {
    cache = {};
  }
  return cache;
}

export const proveAnswers = (lab: string): Lab => read()[lab] ?? NONE;
export const proveAnswersServer = (): Lab => NONE;

export function keepFirstAnswer(store: Store, lab: string, id: string, answer: ProveAnswer): Store {
  return store[lab]?.[id] ? store : { ...store, [lab]: { ...store[lab], [id]: answer } };
}

export function recordProve(lab: string, id: string, answer: ProveAnswer): void {
  const next = keepFirstAnswer(read(), lab, id, answer);
  if (next === cache) return;
  cache = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage blocked: the answers last for this page only
  }
  listeners.forEach((fn) => fn());
}

export function subscribeProve(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
