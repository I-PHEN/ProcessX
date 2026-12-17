'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Copy, Share, SquarePlus } from 'lucide-react';
import { C } from '@/lib/design/tokens';
import type { InstallPlatform } from '@/lib/frontDoor/rules';

/** One sheet, one layout per platform. Calm: one clear action and a quiet "Not now". */
export function InstallSheet({
  platform,
  onInstall,
  onClose,
}: {
  platform: Exclude<InstallPlatform, 'installed' | 'unsupported'>;
  onInstall: () => void;
  onClose: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);

  // Focus moves into the sheet when it opens and goes back where it was when it closes.
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    headingRef.current?.focus();
    return () => {
      if (before?.isConnected) before.focus();
    };
  }, []);

  // Escape closes; Tab stays inside the sheet while it is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !sheetRef.current) return;
      const buttons = Array.from(sheetRef.current.querySelectorAll<HTMLElement>('button:not([disabled])'));
      if (buttons.length === 0) return;
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      const active = document.activeElement;
      const inside = active instanceof Node && sheetRef.current.contains(active);
      if (e.shiftKey && (!inside || active === first || active === headingRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || active === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin + '/home');
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[95] flex items-end justify-center bg-black/45" onClick={onClose}>
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl border-t p-5"
        style={{
          backgroundColor: C.bgElevated,
          borderColor: C.glassBorder,
          color: C.textPrimary,
          paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))',
        }}
      >
        <div className="flex items-center gap-3">
          <Image src="/icons/icon-192.png" alt="" width={48} height={48} className="rounded-xl" />
          <div>
            <h2 id="install-title" ref={headingRef} tabIndex={-1} className="text-[16px] font-bold leading-snug outline-none">
              Put your plant on your home screen
            </h2>
            <p className="text-[13px]" style={{ color: C.textSecondary }}>
              One tap to today&rsquo;s puzzle, and your streak reminder reaches you.
            </p>
          </div>
        </div>

        {platform === 'native' && (
          <button
            type="button"
            onClick={onInstall}
            className="focus-ring mt-5 w-full rounded-full py-3 text-sm font-extrabold"
            style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}
          >
            Install ProcessX
          </button>
        )}

        {platform === 'ios' && (
          <ol className="mt-4 grid gap-2 text-[13.5px]">
            <li className="flex items-center gap-3 rounded-xl p-3" style={{ backgroundColor: C.bgBase }}>
              <span className="grid h-6 w-6 place-items-center rounded-full text-[12px] font-extrabold" style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}>1</span>
              <span>
                Tap <Share className="inline h-4 w-4 align-[-2px]" aria-label="Share" /> in your browser&rsquo;s toolbar
              </span>
            </li>
            <li className="flex items-center gap-3 rounded-xl p-3" style={{ backgroundColor: C.bgBase }}>
              <span className="grid h-6 w-6 place-items-center rounded-full text-[12px] font-extrabold" style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}>2</span>
              <span>
                Tap <SquarePlus className="inline h-4 w-4 align-[-2px]" aria-hidden="true" /> <b>Add to Home Screen</b>
              </span>
            </li>
          </ol>
        )}

        {platform === 'in-app' && (
          <div className="mt-4 text-[13.5px]" style={{ color: C.textSecondary }}>
            <p>This app&rsquo;s built-in browser can&rsquo;t install ProcessX. Open it in Chrome or Safari, then install from there.</p>
            <button
              type="button"
              onClick={() => void copyLink()}
              className="focus-ring mt-3 inline-flex w-full items-center justify-center gap-2 rounded-full border py-3 text-sm font-bold"
              style={{ borderColor: C.glassBorder, color: C.textPrimary }}
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
              <span aria-live="polite">{copied ? 'Link copied' : 'Copy the link'}</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="focus-ring mt-3 w-full text-center text-[13px] underline underline-offset-4"
          style={{ color: C.textSecondary }}
        >
          Not now
        </button>
      </div>
    </div>
  );
}
