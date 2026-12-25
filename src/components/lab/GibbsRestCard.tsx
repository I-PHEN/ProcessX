'use client';

/** Gibbs has run out: why, when he is back, and what is still open. */
import { X } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import { backWords } from '@/lib/gibbs/aiRest';

export interface GibbsRestCardProps {
  /** Whose questions ran out: the ones everyone shares, or this student's own. */
  whose: 'everyone' | 'you';
  /** When he is back; 0 when that is not known. */
  backAt: number;
  onClose: () => void;
}

export function GibbsRestCard({ whose, backAt, onClose }: GibbsRestCardProps) {
  const back = backAt > 0 ? backWords(backAt) : 'tomorrow';
  return (
    <section
      role="status"
      aria-label="Gibbs is out of questions"
      data-testid="gibbs-rest"
      className="pointer-events-auto relative w-full max-w-[440px] rounded-[20px] max-md:mb-8 border px-5 py-4 text-left shadow-lg"
      // Solid, not glass: it stands over the running machine.
      style={{ backgroundColor: C.bgElevated, borderColor: C.glassBorder, color: C.textPrimary }}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="focus-ring hover-band absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full"
        style={{ color: C.textSecondary }}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
      <h2 className="m-0 pr-8 text-[16px] font-bold leading-snug">
        {whose === 'everyone' ? 'Gibbs has answered all he can today' : 'You have asked all your questions for today'}
      </h2>
      <p className="m-0 mt-1.5 text-[14px] leading-relaxed" style={{ color: C.textSecondary }}>
        {whose === 'everyone'
          ? 'ProcessX is free, so everyone shares one daily limit for the AI, and today it ran out. '
          : 'Each person gets a set number a day, so there is enough for everyone. '}
        <strong style={{ color: C.textPrimary }}>He is back {back}.</strong>
      </p>
      <p className="m-0 mt-2 text-[14px] leading-relaxed" style={{ color: C.textSecondary }}>
        Everything else still works: his stories, every machine, Fix and Prove.
      </p>
    </section>
  );
}
