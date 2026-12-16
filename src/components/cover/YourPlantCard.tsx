'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowRight, Activity } from 'lucide-react';
import { C } from '@/lib/design/tokens';

// Read straight from storage with no schema or simulation code, so the cover stays as light as
// before for everyone; only a returning visitor loads the simulation, once the page is idle.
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

function fmtAway(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 90) return `${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} days`;
}

/** "Your plant kept running": the way back in for someone who has left a plant running. */
export function YourPlantCard() {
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
    // Wait for the page to go idle: the cover's own first paint comes first.
    const idle = (window as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const cancelIdle = (window as { cancelIdleCallback?: (h: number) => void }).cancelIdleCallback;
    const handle = idle ? idle.call(window, () => void run(), { timeout: 4000 }) : window.setTimeout(() => void run(), 1200);
    return () => {
      cancelled = true;
      if (idle && cancelIdle) cancelIdle.call(window, handle);
      else window.clearTimeout(handle);
    };
  }, [save]);

  if (!save) return null;
  const away = Date.now() - save.savedAtMs;
  return (
    <Link
      href="/plant"
      className="px-rise focus-ring group mt-5 flex max-w-[440px] items-center gap-3 rounded-2xl border px-4 py-3 backdrop-blur-xl"
      style={{ borderColor: C.accentPrimary, background: C.glassBgStrong }}
    >
      <Activity className="h-5 w-5 shrink-0" style={{ color: C.accentPrimary }} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block font-mono text-[10px] font-semibold uppercase tracking-[0.14em]" style={{ color: C.textMuted }}>
          Your plant · running for {fmtAway(away)} since you left
        </span>
        <span className="mt-0.5 block text-[14px] font-semibold" style={{ color: C.textPrimary }}>
          {headline ?? 'See what it did while you were away'}
        </span>
      </span>
      <span className="inline-flex items-center gap-1 text-[13px] font-semibold" style={{ color: C.accentPrimary }}>
        Open my plant
        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </Link>
  );
}
