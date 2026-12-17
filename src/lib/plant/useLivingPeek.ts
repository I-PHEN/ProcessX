'use client';

/**
 * "Your plant kept running": how long since the student left their plant, and a one-line headline
 * of what happened since. Reads storage with no schema or simulation code; the simulation loads
 * only for a returning visitor, once the page is idle.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';

const LIVING_KEY = 'processx.livingPlant.v1';

interface Peek {
  raw: string;
  savedAtMs: number;
}

let cachedRaw: string | null | undefined;
let cachedPeek: Peek | null = null;

function peek(): Peek | null {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(LIVING_KEY);
  } catch {
    raw = null;
  }
  if (raw === cachedRaw) return cachedPeek;
  cachedRaw = raw;
  cachedPeek = null;
  if (raw) {
    try {
      const savedAtMs = (JSON.parse(raw) as { savedAtMs?: unknown }).savedAtMs;
      if (typeof savedAtMs === 'number' && Number.isFinite(savedAtMs)) cachedPeek = { raw, savedAtMs };
    } catch {
      cachedPeek = null;
    }
  }
  return cachedPeek;
}

const noopSubscribe = () => () => undefined;

export function fmtAway(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 90) return `${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} days`;
}

export function useLivingPeek(): { savedAtMs: number | null; headline: string | null } {
  const save = useSyncExternalStore(noopSubscribe, peek, () => null);
  const [headline, setHeadline] = useState<string | null>(null);

  useEffect(() => {
    if (!save) return;
    let cancelled = false;
    const run = async () => {
      const living = await import('@/lib/plant/living');
      const parsed = living.parseLivingSave(JSON.parse(save.raw));
      if (!parsed || cancelled) return;
      const sim = structuredClone(parsed.sim);
      const clock = { clockEpochMs: parsed.clockEpochMs, tzOffsetMin: parsed.tzOffsetMin, held: { ...parsed.held } };
      const report = living.catchUp(sim, clock, Date.now());
      if (!cancelled) setHeadline(living.awayHeadline(report));
    };
    const idle = (window as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const cancelIdle = (window as { cancelIdleCallback?: (h: number) => void }).cancelIdleCallback;
    const handle = idle ? idle.call(window, () => void run(), { timeout: 4000 }) : window.setTimeout(() => void run(), 1200);
    return () => {
      cancelled = true;
      if (idle && cancelIdle) cancelIdle.call(window, handle);
      else window.clearTimeout(handle);
    };
  }, [save]);

  return { savedAtMs: save?.savedAtMs ?? null, headline };
}
