import Link from 'next/link';
import { ArrowRight, Lock } from 'lucide-react';
import type { EquipmentCatalogEntry } from '@/lib/arena/types';
import { C } from '@/lib/design/tokens';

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
      {locked && (
        <span
          className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium backdrop-blur-md"
          style={{ borderColor: C.glassBorder, background: C.glassBgStrong, color: C.textSecondary }}
        >
          <Lock className="h-3 w-3" aria-hidden="true" />
          Free with sign-in
        </span>
      )}
      <span className="relative mt-auto flex items-end justify-between gap-3 p-5">
        <span>
          <span className="font-display block text-[1.5rem] font-medium leading-tight">{lab.shortTitle}</span>
          {note && (
            <span className="mt-1 block text-[13.5px]" style={{ color: C.textSecondary }}>
              {note}
            </span>
          )}
        </span>
        <span className="px-icon-btn h-10 w-10" style={{ color: C.textPrimary }}>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </span>
      </span>
    </Link>
  );
}
