'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTheme } from 'next-themes';
import { ArrowRight } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { fmtAway, useLivingPeek } from '@/lib/plant/useLivingPeek';

/**
 * On a laptop the picture moves: the same short film as the cover, already in the cache for most.
 * Never on a phone, on a metered line or for someone who asked for less motion.
 */
function useFilm(): string | null {
  const { resolvedTheme } = useTheme();
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    const saving = Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (saving || calm || !window.matchMedia('(min-width: 1024px) and (pointer: fine)').matches) return;
    if (document.createElement('video').canPlayType('video/webm; codecs="vp9"') === '') return;
    const t = window.setTimeout(() => setWanted(true), 900);
    return () => window.clearTimeout(t);
  }, []);
  if (!wanted || !resolvedTheme) return null;
  return `/hero/plant-overview-${resolvedTheme === 'light' ? 'light' : 'dark'}.webm`;
}

/** The student's own plant as a picture: one status line, one tap in. */
export function HomePlantCard() {
  const { savedAtMs, headline } = useLivingPeek();
  const film = useFilm();
  const [playing, setPlaying] = useState(false);
  const status =
    savedAtMs === null
      ? 'Meet every machine with Gibbs, in 3 minutes'
      : `Running for ${fmtAway(Date.now() - savedAtMs)} · ${headline ?? 'see what it did'}`;
  return (
    <Link
      href="/plant"
      className="px-lab-card focus-ring group relative flex aspect-[16/10] flex-col justify-end overflow-hidden rounded-3xl p-4 lg:aspect-auto lg:h-full lg:p-7"
    >
      <span className="px-card-art absolute inset-0 px-poster-overview" aria-hidden="true" />
      {film && (
        <video
          key={film}
          src={film}
          muted
          loop
          autoPlay
          playsInline
          aria-hidden="true"
          onPlaying={() => setPlaying(true)}
          className="absolute inset-0 h-full w-full object-cover object-[74%_50%] transition-opacity duration-500"
          style={{ opacity: playing ? 1 : 0 }}
        />
      )}
      <span className="px-card-shade absolute inset-0" aria-hidden="true" />
      <span className="relative flex items-end justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-[16px] font-bold lg:text-[24px] lg:leading-tight">Your plant</span>
          <span className="mt-0.5 block truncate text-[12.5px] lg:mt-1 lg:text-[15px]" style={{ color: C.textSecondary }}>
            {status}
          </span>
        </span>
        <span
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full lg:h-12 lg:w-12"
          style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
        >
          <ArrowRight className="h-4 w-4 lg:h-5 lg:w-5" aria-hidden="true" />
        </span>
      </span>
    </Link>
  );
}

/** The second plant: one evening, the same for everyone that day. */
export function HomePowerCard() {
  return (
    <Link
      href="/power"
      className="px-lab-card focus-ring group relative flex aspect-[16/9] flex-col justify-end overflow-hidden rounded-3xl p-4 lg:aspect-auto lg:h-full lg:p-6"
    >
      <span className="px-card-art px-poster-power absolute inset-0" aria-hidden="true" />
      <span className="px-card-shade absolute inset-0" aria-hidden="true" />
      <span className="relative block text-[16px] font-bold lg:text-[21px] lg:leading-tight">Keep the lights on</span>
      <span className="relative mt-0.5 block text-[12.5px] lg:mt-1 lg:text-[14.5px]" style={{ color: C.textSecondary }}>
        A city, an evening, one fire
      </span>
    </Link>
  );
}
