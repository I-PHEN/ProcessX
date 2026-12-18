'use client';

import { useEffect, useState } from 'react';
import { Share2 } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { openInstallSheet } from '@/lib/frontDoor/install';
import { cardParamsOf, cardQuery, shareWeekText } from '@/lib/week/card';
import { enablePush, pushAvailability, pushSubscribedHere, type PushAvailability } from '@/lib/week/pushClient';
import { reportLines, type WeekReport } from '@/lib/week/report';
import { Sheet } from './Sheet';

/** The Monday report in the app, once per week per device, with Share my week and the push offer. */
export function WeekCard({ report, pushKey, onClose }: { report: WeekReport; pushKey: string | null; onClose: () => void }) {
  const { heading, title, lines } = reportLines(report);
  const [note, setNote] = useState('');
  const [offer, setOffer] = useState<PushAvailability | null>(null);

  useEffect(() => {
    if (!pushKey) return;
    let cancelled = false;
    void pushSubscribedHere().then((on) => {
      if (!cancelled && !on) setOffer(pushAvailability());
    });
    return () => {
      cancelled = true;
    };
  }, [pushKey]);

  const share = async () => {
    const p = cardParamsOf(report);
    const text = shareWeekText(p, `${window.location.origin}/predict`);
    try {
      const res = await fetch(`/api/week/card?${cardQuery(p)}`);
      if (!res.ok) throw new Error('no picture');
      const blob = await res.blob();
      const file = new File([blob], 'processx-week.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text });
        return;
      }
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = 'processx-week.png';
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
      setNote('Picture saved. Share it on WhatsApp from your downloads.');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    }
  };

  const turnOn = async () => {
    if (!pushKey) return;
    let result: Awaited<ReturnType<typeof enablePush>> = 'unavailable';
    try {
      result = await enablePush(pushKey, 'week-card');
    } catch {
      // the permission prompt can reject; say so calmly below
    }
    setOffer(null);
    setNote(
      result === 'on'
        ? 'Done. You will hear from us only when your streak is at risk or your plant raises an alarm.'
        : result === 'denied'
          ? 'Notifications are blocked for this site. You can allow them in your browser settings.'
          : 'Notifications are not available in this browser.',
    );
  };

  return (
    <Sheet labelledBy="week-title" onClose={onClose}>
      <div className="font-mono text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: C.accentPrimary }}>
        {heading}
      </div>
      <h2 id="week-title" tabIndex={-1} className="mt-1.5 text-[21px] font-bold outline-none">
        {title}
      </h2>
      <ul className="mt-3 grid gap-1.5 text-[14px]" style={{ color: C.textSecondary }}>
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => void share()}
        className="focus-ring mt-5 flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-extrabold"
        style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
      >
        <Share2 className="h-4 w-4" aria-hidden="true" />
        Share my week
      </button>
      {offer === 'ready' && (
        <button
          type="button"
          onClick={() => void turnOn()}
          className="focus-ring mt-2 block w-full rounded-full border py-2.5 text-center text-[13.5px] font-semibold"
          style={{ borderColor: C.glassBorder, color: C.textPrimary }}
        >
          Tell me when my streak is at risk
        </button>
      )}
      {offer === 'needs-install' && (
        <button
          type="button"
          onClick={() => {
            onClose();
            openInstallSheet();
          }}
          className="focus-ring mt-2 block w-full rounded-full border py-2.5 text-center text-[13px]"
          style={{ borderColor: C.glassBorder, color: C.textSecondary }}
        >
          On iPhone, install ProcessX to be told when your streak is at risk
        </button>
      )}
      {note && (
        <p role="status" className="mt-3 text-center text-[12.5px]" style={{ color: C.textSecondary }}>
          {note}
        </p>
      )}
      <button
        type="button"
        onClick={onClose}
        className="focus-ring mt-2 block w-full py-2 text-center text-[13px]"
        style={{ color: C.textMuted }}
      >
        Close
      </button>
    </Sheet>
  );
}
