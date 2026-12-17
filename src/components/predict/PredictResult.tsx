'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { C } from '@/lib/design/tokens';
import { accountHint } from '@/lib/account/state';
import { accuracyPct, bandWord, shareText, squares } from '@/lib/predict/scoring';
import type { Band } from '@/lib/predict/types';

/** Three squares, an accuracy, a share button that gives nothing away, and who else played. */
export function PredictResult({ day, bands, focusHeading = false }: { day: string; bands: Band[]; focusHeading?: boolean }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [players, setPlayers] = useState<number | null>(null);
  const [shared, setShared] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/predict', { credentials: 'same-origin' })
      .then((r) => (r.ok ? (r.json() as Promise<{ players: number | null }>) : null))
      .then((b) => {
        if (!cancelled && b && typeof b.players === 'number') setPlayers(b.players);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (focusHeading) headingRef.current?.focus();
  }, [focusHeading]);

  const share = async () => {
    const text = shareText(day, bands, `${window.location.origin}/predict`);
    if (navigator.share) {
      try {
        await navigator.share({ text });
        setShared(true);
        return;
      } catch (e) {
        // the student closed the share sheet: nothing was shared and nothing more to do
        if (e instanceof DOMException && e.name === 'AbortError') return;
        // any other failure: fall back to WhatsApp
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    setShared(true);
  };

  const home = accountHint() ? '/home' : '/';

  return (
    <section aria-labelledby="result-title" className="rounded-3xl p-5" style={{ backgroundColor: C.bgElevated }}>
      <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
        Today&rsquo;s result
      </div>
      <h2 id="result-title" ref={headingRef} tabIndex={-1} className="mt-2 text-[34px] leading-none outline-none" aria-label={bands.map(bandWord).join(', ')}>
        {squares(bands)}
      </h2>
      <p className="mt-3 text-[14px]" style={{ color: C.textSecondary }}>
        Accuracy today: <b style={{ color: C.textPrimary }}>{accuracyPct(bands)} %</b>
      </p>
      {players !== null && players > 0 && (
        <p className="mt-1 text-[13px]" style={{ color: C.textMuted }}>
          {players === 1 ? '1 student played today' : `${players} students played today`}
        </p>
      )}
      <button
        type="button"
        onClick={() => void share()}
        className="focus-ring mt-4 w-full rounded-full py-3 text-sm font-extrabold"
        style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
      >
        {shared ? 'Shared' : 'Share my result'}
      </button>
      <Link href={home} className="focus-ring mt-3 block text-center text-[13px] underline underline-offset-4" style={{ color: C.textSecondary }}>
        Done for today · see you tomorrow
      </Link>
    </section>
  );
}
