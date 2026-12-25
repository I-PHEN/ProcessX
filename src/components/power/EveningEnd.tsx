'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Image as ImageIcon, RotateCcw, Share2, X } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { BOILER_HURRY, clockText, DISTRICTS, EVENING_S } from '@/lib/power/evening';
import { eveningUrl, lightText, litStrips, shareText } from '@/lib/power/share';
import { drawShareCard } from '@/lib/power/shareCard';
import type { EveningRunner } from '@/lib/power/runner';

const MEDAL = { gold: { name: 'Gold', color: '#ffcf4a' }, silver: { name: 'Silver', color: '#d3dbe6' }, bronze: { name: 'Bronze', color: '#e09a63' } } as const;

/** How the evening went: the score, why the lights went out, and the ways on. */
export function EveningEnd({ runner, best, isRecord, onAgain, onNext, onClose }: {
  runner: EveningRunner;
  best: number | null;
  isRecord: boolean;
  onAgain: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const score = runner.score!;
  const strips = litStrips(runner.state);
  const [said, setSaid] = useState<string | null>(null);
  const again = useRef<HTMLButtonElement>(null);
  const picture = useRef<Promise<Blob | null> | null>(null);
  useEffect(() => {
    again.current?.focus({ preventScroll: true });
    // Drawn ahead of time: a share sheet must open straight from the tap.
    picture.current = drawShareCard(runner.score!, litStrips(runner.state));
  }, [runner]);
  const text = shareText(score);
  const url = eveningUrl(typeof window === 'undefined' ? '' : window.location.origin, score.seed);
  const file = async () => {
    const blob = await picture.current;
    return blob ? new File([blob], `keep-the-lights-on-${score.seed}.png`, { type: 'image/png' }) : null;
  };
  const share = async () => {
    try {
      const f = await file();
      if (navigator.share && f && navigator.canShare?.({ files: [f] })) return void (await navigator.share({ text: `${text} ${url}`, files: [f] }));
      if (navigator.share) return void (await navigator.share({ text, url }));
      await navigator.clipboard.writeText(`${text} ${url}`);
      setSaid('Copied. Paste it anywhere.');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setSaid(`${text} ${url}`);
    }
  };
  const save = async () => {
    const f = await file();
    if (!f) return setSaid('This browser could not draw the picture.');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    setSaid('Picture saved.');
  };
  const medal = score.medal ? MEDAL[score.medal] : null;
  return (
    <div className="absolute inset-0 z-40 flex items-end justify-center overflow-y-auto p-2.5 sm:items-center" style={{ background: 'linear-gradient(180deg, rgba(5,7,14,0.1), rgba(5,7,14,0.62))' }}>
      <section role="dialog" aria-modal="true" aria-label="How the evening went" data-testid="evening-end" className="px-power-card relative w-full max-w-[460px] rounded-[26px] border p-5 sm:p-6" style={{ backgroundColor: '#12141f', borderColor: C.glassBorder, color: C.textPrimary }}>
        <button type="button" onClick={onClose} aria-label="Back to the station" className="focus-ring hover-band absolute right-3 top-3 rounded-full p-2" style={{ color: C.textSecondary }}>
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
        <p className="pr-8 text-[15px] font-semibold" style={{ color: score.medal ? C.accentPrimary : '#fca5a5' }}>
          {score.headline}
          {medal && <span className="ml-2 inline-flex items-center gap-1.5 align-middle text-[13px]" style={{ color: medal.color }}><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: medal.color }} aria-hidden="true" />{medal.name}</span>}
        </p>
        <h2 className="font-display mt-1 text-[44px] font-medium leading-[1.05] sm:text-[52px]" data-testid="evening-score">{lightText(score.litMin)}</h2>
        <p className="text-[14px]" style={{ color: C.textSecondary }}>
          of light for the city, out of {lightText(score.ofMin)}.{' '}
          {runner.demo ? 'Played by the station itself.' : isRecord ? <strong style={{ color: C.statusSuccess }}>Your best yet.</strong> : best !== null && best > score.litMin + 0.5 ? `Your best is ${lightText(best)}.` : null}
        </p>

        <div className="mt-4 space-y-1" aria-hidden="true">
          {DISTRICTS.map((d, i) => (
            <div key={d.id} className="flex items-center gap-2 text-[12px]" style={{ color: C.textSecondary }}>
              <span className="w-[62px] shrink-0 text-right">{d.name}</span>
              <span className="flex h-2.5 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: '#262c42' }}>
                {strips[i].map((on, k) => <span key={k} className="h-full flex-1" style={{ backgroundColor: on ? '#ffb84d' : 'transparent' }} />)}
              </span>
            </div>
          ))}
          <div className="flex justify-between pl-[70px] text-[11px] tabular-nums" style={{ color: C.textMuted }}><span>{clockText(0)}</span><span>{clockText(EVENING_S)}</span></div>
        </div>

        <p className="mt-3 text-[14.5px] leading-snug" data-testid="evening-why">{score.why}</p>
        <p className="mt-1.5 text-[13.5px] leading-snug" style={{ color: C.textSecondary }}>{score.tip}</p>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button ref={again} type="button" onClick={onAgain} className="focus-ring col-span-2 inline-flex h-[52px] items-center justify-center gap-2 rounded-full text-[16px] font-bold" style={{ backgroundColor: C.accentPrimary, color: C.onAccentPrimary }}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" /> Try again
          </button>
          <button type="button" onClick={() => void share()} className="focus-ring hover-band inline-flex h-11 items-center justify-center gap-2 rounded-full border text-[14px] font-semibold" style={{ borderColor: C.glassBorder }}>
            <Share2 className="h-4 w-4" aria-hidden="true" /> Challenge a friend
          </button>
          <button type="button" onClick={() => void save()} className="focus-ring hover-band inline-flex h-11 items-center justify-center gap-2 rounded-full border text-[14px] font-semibold" style={{ borderColor: C.glassBorder }}>
            <ImageIcon className="h-4 w-4" aria-hidden="true" /> Save picture
          </button>
          <button type="button" onClick={onNext} className="focus-ring hover-band col-span-2 inline-flex h-10 items-center justify-center gap-1.5 rounded-full text-[14px] font-semibold" style={{ color: C.textSecondary }}>
            A different evening <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
        {said && <p role="status" className="mt-2 break-words text-center text-[13px]" style={{ color: C.statusSuccess }}>{said}</p>}
        <p className="mt-3 text-[11.5px] leading-snug" style={{ color: C.textMuted }}>
          The city is invented. The physics is real, with one cheat: the boiler runs {BOILER_HURRY} times faster than life, so an evening fits in {EVENING_S} seconds.
        </p>
      </section>
    </div>
  );
}
