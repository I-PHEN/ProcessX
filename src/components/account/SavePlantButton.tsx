'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, Check, Loader2 } from 'lucide-react';
import { MAX_SAVED_PLANTS } from '@/lib/account/plants';
import {
  ACCOUNTS_ENABLED,
  accountHint,
  accountHintServer,
  openAccountPanel,
  subscribeAccountHint,
} from '@/lib/account/state';
import { C } from '@/lib/design/tokens';
import type { PlantInput } from '@/lib/plant/schema';

function defaultName(): string {
  const d = new Date();
  return `My plant · ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
}

/**
 * "Save" beside Pin and Reset in the plant. Saves every setting of the connected plant to the
 * account under a name. A visitor who is not signed in is asked to sign in first, and the save
 * carries on as soon as they have.
 */
export function SavePlantButton({ input }: { input: PlantInput }) {
  const hint = useSyncExternalStore(subscribeAccountHint, accountHint, accountHintServer);
  const [pending, setPending] = useState(false);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // The plant's side panel clips its children, so the name box floats above the page instead.
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);

  const place = () => {
    const r = wrapRef.current?.getBoundingClientRect();
    if (!r) return;
    const width = 260;
    const right = Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - width - 8));
    setAnchor({ top: r.bottom + 6, right });
  };

  // Signed in from the prompt: carry on with the save they asked for.
  useEffect(() => {
    if (!pending || !hint) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resumes the save after sign-in
    setPending(false);
    setName(defaultName());
    place();
    setOpen(true);
  }, [pending, hint]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!wrapRef.current?.contains(t) && !formRef.current?.contains(t)) setOpen(false);
    };
    const onMove = () => setOpen(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('resize', onMove);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('resize', onMove);
    };
  }, [open]);

  if (!ACCOUNTS_ENABLED) return null;

  const onClick = () => {
    setError(null);
    if (!hint) {
      setPending(true);
      openAccountPanel('save-plant');
      return;
    }
    setName(defaultName());
    place();
    setOpen((v) => !v);
  };

  const save = async () => {
    setState('saving');
    setError(null);
    const res = await fetch('/api/account/plants', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim() || defaultName(), input }),
    }).catch(() => null);
    if (res?.ok) {
      setState('saved');
      setOpen(false);
      setTimeout(() => setState('idle'), 2_500);
      return;
    }
    setState('idle');
    if (res?.status === 401) {
      setOpen(false);
      setPending(true);
      openAccountPanel('save-plant');
    } else if (res?.status === 409) setError(`You can keep ${MAX_SAVED_PLANTS} plants. Delete one first.`);
    else setError('Could not save just now. Try again.');
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={onClick}
        aria-expanded={open}
        title="Save this plant to your account"
        className="focus-ring hover-band inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-medium"
        style={{ borderColor: C.glassBorder, color: state === 'saved' ? C.accentPrimary : C.textSecondary }}
      >
        {state === 'saved' ? <Check className="h-2.5 w-2.5" /> : <Bookmark className="h-2.5 w-2.5" />}
        {state === 'saved' ? 'Saved' : 'Save'}
      </button>
      {open &&
        anchor &&
        createPortal(
          <form
            ref={formRef}
            role="dialog"
            aria-label="Save this plant"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
            className="glass-strong fixed z-[80] w-[260px] rounded-2xl p-3"
            style={{ top: anchor.top, right: anchor.right }}
          >
            <label htmlFor="px-plant-name" className="text-[12.5px] font-medium" style={{ color: C.textPrimary }}>
              Name this plant
            </label>
            <input
              id="px-plant-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              autoFocus
              className="focus-ring mt-1 h-9 w-full rounded-lg border bg-transparent px-2.5 text-[13px]"
              style={{ borderColor: C.glassBorder, color: C.textPrimary }}
            />
            <button
              type="submit"
              disabled={state === 'saving'}
              className="px-btn-primary focus-ring mt-2 h-9 w-full px-3 text-[13px] disabled:opacity-60"
            >
              {state === 'saving' && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              Save to my account
            </button>
            <p className="mt-1.5 text-[11.5px]" style={{ color: C.textMuted }}>
              Keeps every setting of R-100, E-100, V-102 and T-101. Open it again from your account.
            </p>
          </form>,
          document.body,
        )}
      {error && (
        <p
          role="alert"
          className="absolute right-0 top-[calc(100%+6px)] z-50 w-[200px] rounded-lg px-2 py-1 text-right text-[11.5px]"
          style={{ color: C.fail, background: C.bgElevated }}
        >
          {error}
        </p>
      )}
    </div>
  );
}
