import Link from 'next/link';
import { ArrowRight, Lock } from 'lucide-react';
import type { EquipmentCatalogEntry } from '@/lib/arena/types';
import { C } from '@/lib/design/tokens';

const SHADE = 'linear-gradient(0deg, var(--bg-base) 6%, color-mix(in srgb, var(--bg-base) 62%, transparent) 38%, transparent 74%)';

/**
 * One lab as a picture card: the unit on its own, its name, and one action.
 * `locked` shows a small lock for labs that open after a free sign-in.
 */
export function LabCard({
  lab,
  armed = true,
  locked = false,
  note,
  arrives = true,
  small = false,
  done = 0,
  className = '',
}: {
  lab: EquipmentCatalogEntry;
  /** Load the picture now. The home page waits until the first screen has painted. */
  armed?: boolean;
  locked?: boolean;
  /** One quiet line under the name, such as how far they got. */
  note?: string;
  /** Fades in as it is scrolled to. Off where a tap has just asked for it. */
  arrives?: boolean;
  /** Two across on a phone: a smaller name and no arrow there. */
  small?: boolean;
  /** Share done, 0 to 1: a thin line along the bottom. */
  done?: number;
  className?: string;
}) {
  return (
    <Link
      href={lab.href}
      className={`px-lab-card focus-ring ${arrives ? 'px-reveal' : ''} group relative aspect-[4/3] overflow-hidden rounded-[22px] ${className}`}
    >
      <span
        className={`px-card-art px-lab-art absolute inset-0 ${armed ? `px-lab-art-${lab.slug}` : ''}`}
        aria-hidden="true"
      />
      <span className="px-card-shade absolute inset-0" aria-hidden="true" />
      {/* A short card: the shade has to reach higher for the name to read. */}
      {small && <span className="absolute inset-0 sm:hidden" style={{ background: SHADE }} aria-hidden="true" />}
      {locked && (
        <span
          className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium backdrop-blur-md"
          style={{ borderColor: C.glassBorder, background: C.glassBgStrong, color: C.textSecondary }}
        >
          <Lock className="h-3 w-3" aria-hidden="true" />
          Free with sign-in
        </span>
      )}
      <span className={`relative mt-auto flex items-end justify-between gap-3 ${small ? 'p-3 sm:p-5' : 'p-5'}`}>
        <span className="min-w-0">
          <span className={`font-display block font-medium leading-tight ${small ? 'text-[16px] sm:text-[1.35rem]' : 'text-[1.5rem]'}`}>{lab.shortTitle}</span>
          {note && (
            <span className={`mt-1 block ${small ? 'text-[12.5px] sm:text-[13.5px]' : 'text-[13.5px]'}`} style={{ color: C.textSecondary }}>
              {note}
            </span>
          )}
        </span>
        <span className={`px-icon-btn h-10 w-10 shrink-0 ${small ? '!hidden sm:!inline-flex' : ''}`} style={{ color: C.textPrimary }}>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </span>
      </span>
      {done > 0 && (
        <span className="absolute inset-x-0 bottom-0 h-[3px] origin-left" style={{ backgroundColor: C.accentPrimary, transform: `scaleX(${done})` }} aria-hidden="true" />
      )}
    </Link>
  );
}
