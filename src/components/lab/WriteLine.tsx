'use client';

/** Writing to Gibbs: one line, with two things worth asking until the student has their own. */
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Volume2, VolumeX, X } from 'lucide-react';
import { C } from '@/lib/design/tokens';

const ROUND = 'focus-ring flex h-10 w-10 shrink-0 items-center justify-center rounded-full';

export function WriteLine({
  about,
  suggestions,
  notice,
  busy,
  muted,
  onToggleMuted,
  onSend,
  onClose,
}: {
  /** What the student is looking at, e.g. "the pump". */
  about: string;
  suggestions: string[];
  notice: string | null;
  busy: boolean;
  muted: boolean;
  onToggleMuted: () => void;
  onSend: (text: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const empty = draft.trim() === '';

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  const send = (text: string) => {
    if (!text.trim() || busy) return;
    setDraft('');
    // Puts a phone's keyboard away, so the machine is in view while he answers.
    if (window.matchMedia('(pointer: coarse)').matches) inputRef.current?.blur();
    onSend(text);
  };

  return (
    <div className="pointer-events-auto flex w-full flex-col gap-2">
      {notice && (
        <p role="status" className="glass-strong m-0 self-center rounded-2xl px-3.5 py-1.5 text-center text-[13px] font-medium leading-snug" style={{ color: C.textPrimary }}>
          {notice}
        </p>
      )}
      {empty && !busy && suggestions.length > 0 && (
        <div className="flex flex-wrap justify-center gap-1.5">
          {suggestions.map((s) => (
            <button key={s} type="button" onClick={() => send(s)} className="glass-strong focus-ring hover-band min-h-9 rounded-full px-3.5 py-1.5 text-[13px] font-medium" style={{ color: C.textPrimary }}>
              {s}
            </button>
          ))}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
        className="glass-strong flex items-center gap-0.5 rounded-full p-1 pl-4 focus-within:ring-1 focus-within:ring-amber-500/60"
        aria-label="Write to Gibbs"
      >
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            onClose();
          }}
          aria-label={`Ask about ${about}`}
          placeholder={busy ? 'Gibbs is answering' : `Ask about ${about}`}
          enterKeyHint="send"
          autoComplete="off"
          // 16px: anything smaller makes an iPhone zoom the page.
          className="h-10 min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:opacity-60 sm:text-[15px]"
          style={{ color: C.textPrimary }}
        />
        {empty ? (
          <button type="button" onClick={onToggleMuted} aria-pressed={muted} aria-label={muted ? 'Turn his voice on' : 'Turn his voice off'} title={muted ? 'His voice is off' : 'His voice is on'} className={`${ROUND} hover-band`} style={{ color: C.textSecondary }}>
            {muted ? <VolumeX className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
          </button>
        ) : (
          <button type="submit" disabled={busy} aria-label="Send" className={`${ROUND} bg-amber-500 text-black disabled:opacity-45`}>
            <ArrowUp className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Stop writing" title="Back to talking" className={`${ROUND} hover-band`} style={{ color: C.textSecondary }}>
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
