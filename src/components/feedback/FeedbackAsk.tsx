'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { newId } from '@/lib/analytics/track';
import { C } from '@/lib/design/tokens';
import { onJustFinished, type Moment } from '@/lib/feedback/moment';
import { ASK_AFTER_MS, ASK_GONE_MS, LINE_MAX, nextAskStep, type LabId } from '@/lib/feedback/rules';
import { markAsked, mayAskNow, sendAnswer } from '@/lib/feedback/send';
import { useGibbsPanelOpen, useTalking } from '@/lib/gibbs/talkSession';
import { useDeviceGraphicsProfile } from '@/lib/three/deviceProfile';

const PILL = 'focus-ring hover-band inline-flex h-9 shrink-0 items-center justify-center rounded-full border px-3.5 text-[13.5px] font-semibold disabled:opacity-45';
const QUIET = { borderColor: C.glassBorder, color: C.textPrimary };
const RETRY_MS = 1_000;
const THANKS_MS = 2_200;

type Shown = { id: string; moment: Moment; step: 'ask' | 'more' | 'thanks'; answer?: 'yes' | 'no' };

const dialogOpen = () => document.querySelector('[role="dialog"][data-state="open"], [role="dialog"][aria-modal="true"]') !== null;

/**
 * "Did that make sense?", once, after a story or a Fix case. It sits with the bars at the bottom of
 * the lab, holds nothing up, and goes away by itself. `busy` is anything it must never sit over:
 * a story, a prediction, an open case, Prove. `sheetOpen` is a sheet that covers the bottom bars on a
 * phone: the question waits for it to close.
 */
export function FeedbackAsk({ lab, busy, sheetOpen = false, onShown }: { lab: LabId; busy: boolean; sheetOpen?: boolean; onShown?: (shown: boolean) => void }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [line, setLine] = useState('');
  const [writing, setWriting] = useState(false);
  const talking = useTalking();
  const gibbsOpen = useGibbsPanelOpen();
  const { isMobile: phone } = useDeviceGraphicsProfile();
  const covered = talking || gibbsOpen || (phone && sheetOpen);

  const now = useRef({ busy, covered });
  useEffect(() => {
    now.current = { busy, covered };
  });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stop = onJustFinished((moment) => {
      if (moment.lab !== lab || !mayAskNow(lab)) return;
      if (timer) clearTimeout(timer);
      const from = Date.now() + ASK_AFTER_MS;
      const look = () => {
        const step = nextAskStep({ busy: now.current.busy, covered: now.current.covered || dialogOpen(), waitedMs: Date.now() - from });
        if (step === 'wait') timer = setTimeout(look, RETRY_MS);
        if (step !== 'show' || !mayAskNow(lab)) return;
        markAsked(lab);
        setLine('');
        setShown({ id: newId(), moment, step: 'ask' });
      };
      timer = setTimeout(look, ASK_AFTER_MS);
    });
    return () => {
      stop();
      if (timer) clearTimeout(timer);
    };
  }, [lab]);

  const close = useCallback(() => {
    setShown(null);
    setWriting(false);
  }, []);
  const step = shown?.step ?? null;
  // Untouched, it leaves; while they write, it stays.
  useEffect(() => {
    if (!step || (writing && step !== 'thanks')) return;
    const t = setTimeout(close, step === 'thanks' ? THANKS_MS : ASK_GONE_MS);
    return () => clearTimeout(t);
  }, [close, step, writing]);
  // Something it may not sit over has begun: the moment has passed.
  useEffect(() => {
    if (!busy || !step) return;
    const t = setTimeout(close, 0);
    return () => clearTimeout(t);
  }, [busy, close, step]);

  const visible = Boolean(shown) && !busy && !covered;
  useEffect(() => {
    onShown?.(visible);
  }, [onShown, visible]);

  if (!shown || !visible) return null;
  const { id, moment, answer } = shown;
  const say = (a: 'yes' | 'no') => {
    setShown({ ...shown, step: 'more', answer: a });
    // Their answer is a favour: if it cannot be sent, say nothing about it.
    void sendAnswer({ id, ...moment, answer: a }).catch(() => undefined);
  };
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const message = line.trim();
    if (!message || !answer) return;
    setWriting(false);
    setShown({ ...shown, step: 'thanks' });
    void sendAnswer({ id, ...moment, answer, message }).catch(() => undefined);
  };

  return (
    <section
      data-testid="feedback-ask"
      aria-label="A quick question"
      aria-live="polite"
      className="pointer-events-auto w-full max-w-[400px] animate-in rounded-[20px] border px-3.5 py-2.5 shadow-lg duration-300 fade-in slide-in-from-bottom-2 motion-reduce:animate-none"
      style={{ backgroundColor: C.bgElevated, borderColor: C.glassBorder, color: C.textPrimary }}
    >
      {shown.step === 'thanks' ? (
        <p className="py-1.5 text-center text-[14px] font-semibold">Thank you. That helps.</p>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 text-[14px] font-semibold leading-snug">
              {shown.step === 'ask' ? 'Did that make sense?' : answer === 'no' ? 'What was confusing?' : 'Anything to add?'}
            </p>
            {shown.step === 'ask' && (
              <>
                <button type="button" onClick={() => say('yes')} className={PILL} style={QUIET}>
                  Yes
                </button>
                <button type="button" onClick={() => say('no')} className={PILL} style={QUIET}>
                  Not really
                </button>
              </>
            )}
            <button type="button" onClick={close} aria-label="Close the question" className="focus-ring hover-band -mr-1.5 shrink-0 rounded-full p-2" style={{ color: C.textMuted }}>
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {shown.step === 'more' && (
            <form onSubmit={add} className="mt-1.5 flex items-center gap-2">
              <input
                type="text"
                value={line}
                maxLength={LINE_MAX}
                onChange={(e) => setLine(e.target.value)}
                onFocus={() => setWriting(true)}
                onBlur={() => setWriting(line.trim().length > 0)}
                aria-label={answer === 'no' ? 'What was confusing?' : 'Anything to add?'}
                placeholder="One line is enough"
                autoComplete="off"
                className="focus-ring h-10 min-w-0 flex-1 rounded-full border px-3.5 text-[16px] outline-none md:text-[14px]"
                style={{ borderColor: C.glassBorder, backgroundColor: C.bgBase, color: C.textPrimary }}
              />
              <button
                type="submit"
                disabled={!line.trim()}
                className={`${PILL} h-10`}
                style={{ borderColor: C.accentPrimary, backgroundColor: C.accentPrimary, color: C.onAccentPrimary }}
              >
                Send
              </button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
