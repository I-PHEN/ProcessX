'use client';

import { useState } from 'react';
import { Check, MessageSquare, Send, Star, X } from 'lucide-react';
import { C } from '@/lib/design/tokens';

// Used only as a fallback when the feedback sheet cannot be reached.
const WHATSAPP_PHONE = '233242679643';

const RATING_LABELS: Record<number, string> = {
  1: 'Needs work 🛠️',
  2: 'A bit laggy 🐢',
  3: 'Good start 👍',
  4: 'Really cool 🔥',
  5: 'Mind-blowing! 🚀',
};

const PERFORMANCE_OPTIONS = [
  'Super smooth ⚡',
  'A bit laggy 🐢',
  'Controls were tricky 🕹️',
] as const;

export interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  equipmentTag?: string;
}

export function FeedbackModal({ isOpen, onClose, equipmentTag = 'T-101' }: FeedbackModalProps) {
  if (!isOpen) return null;
  return <FeedbackDialogContent onClose={onClose} equipmentTag={equipmentTag} />;
}

function FeedbackDialogContent({ onClose, equipmentTag }: { onClose: () => void; equipmentTag: string }) {
  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [performance, setPerformance] = useState<string>('Super smooth ⚡');
  const [confused, setConfused] = useState<string>('');
  const [wish, setWish] = useState<string>('');
  const [contact, setContact] = useState<string>('');
  const [website, setWebsite] = useState<string>('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [errorText, setErrorText] = useState<string>('');

  const currentRating = hoverRating ?? rating;

  const deviceType = () => {
    if (typeof navigator === 'undefined') return 'Unknown';
    if (/iPad|Tablet/i.test(navigator.userAgent)) return 'Tablet';
    if (/Android|webOS|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)) return 'Phone';
    return 'Laptop/Desktop';
  };

  const markDismissed = () => {
    try {
      window.sessionStorage.setItem('processx_feedback_dismissed', '1');
    } catch {
      // ignore restricted storage
    }
  };

  const whatsappFallbackUrl = () => {
    const lines = [
      `ProcessX feedback (${equipmentTag})`,
      `Rating: ${rating}/5`,
      `Performance: ${performance}`,
      confused.trim() && `Confusing: ${confused.trim()}`,
      wish.trim() && `Add next: ${wish.trim()}`,
      `Device: ${deviceType()}`,
    ].filter(Boolean);
    return `https://wa.me/${WHATSAPP_PHONE}?text=${encodeURIComponent(lines.join('\n'))}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (status === 'sending') return;
    setStatus('sending');
    setErrorText('');
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rating,
          performance,
          confused,
          wish,
          contact,
          website,
          unit: equipmentTag,
          page: window.location.pathname,
          device: deviceType(),
          screen: `${window.innerWidth}x${window.innerHeight}`,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? 'Could not send feedback right now.');
      }
      markDismissed();
      setStatus('sent');
      window.setTimeout(onClose, 2200);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Could not send feedback right now.');
      setStatus('error');
    }
  };

  const handleDismiss = () => {
    markDismissed();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-dialog-title"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
        onClick={handleDismiss}
        aria-hidden="true"
      />

      {/* Modal Card */}
      <div
        className="glass-strong relative z-10 w-full max-h-[92svh] max-w-[440px] overflow-y-auto rounded-[24px] border p-6 shadow-2xl transition-all sm:p-7"
        style={{
          borderColor: C.glassBorder,
          backgroundColor: C.paperA95,
          color: C.textPrimary,
        }}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Close feedback"
          className="focus-ring hover-band absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors"
          style={{ borderColor: C.glassBorder, color: C.textMuted }}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        {status === 'sent' ? (
          /* Thank You State */
          <div className="flex flex-col items-center py-6 text-center">
            <div
              className="flex h-14 w-14 items-center justify-center rounded-full"
              style={{ backgroundColor: C.chipBg, color: C.accentPrimary }}
            >
              <Check className="h-7 w-7" aria-hidden="true" />
            </div>
            <h3 id="feedback-dialog-title" className="mt-4 text-xl font-bold">
              Thanks so much!
            </h3>
            <p className="mt-1.5 text-sm" style={{ color: C.textSecondary }}>
              Your feedback is in. It goes straight into the next update.
            </p>
          </div>
        ) : (
          /* Feedback Form */
          <form onSubmit={handleSubmit} className="flex flex-col">
            {/* Header */}
            <div className="flex items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold tracking-[0.12em]"
                style={{
                  backgroundColor: C.chipBg,
                  color: C.chipText,
                  borderColor: C.chipBorder,
                }}
              >
                <MessageSquare className="h-2.5 w-2.5" aria-hidden="true" />
                QUICK FEEDBACK · 1 MIN
              </span>
            </div>

            <h3 id="feedback-dialog-title" className="mt-2 text-xl font-bold tracking-tight">
              How’s your experience?
            </h3>
            <p className="mt-1 text-xs" style={{ color: C.textSecondary }}>
              Help shape ProcessX. Every answer is read.
            </p>

            {/* Question 1: Star Rating */}
            <div className="mt-5 flex flex-col items-center rounded-[18px] border p-4" style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated }}>
              <span className="font-mono text-[10px] font-bold tracking-[0.14em]" style={{ color: C.textMuted }}>
                RATE THIS LAB
              </span>

              <div className="mt-2 flex items-center gap-1.5" role="radiogroup" aria-label="Rating from 1 to 5 stars">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    onMouseEnter={() => setHoverRating(star)}
                    onMouseLeave={() => setHoverRating(null)}
                    aria-label={`${star} star`}
                    className="focus-ring p-1 transition-transform hover:scale-115"
                  >
                    <Star
                      className="h-7 w-7 transition-colors"
                      fill={star <= currentRating ? '#F59E0B' : 'transparent'}
                      stroke={star <= currentRating ? '#F59E0B' : C.textMuted}
                      strokeWidth={1.75}
                    />
                  </button>
                ))}
              </div>

              <span className="mt-2 font-mono text-xs font-bold" style={{ color: C.accentPrimary }}>
                {RATING_LABELS[currentRating]}
              </span>
            </div>

            {/* Question 2: Performance Chip Check */}
            <div className="mt-4">
              <label className="block text-xs font-semibold" style={{ color: C.textSecondary }}>
                Did the 3D run smoothly on your device?
              </label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {PERFORMANCE_OPTIONS.map((opt) => {
                  const selected = performance === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setPerformance(opt)}
                      className="focus-ring rounded-full border px-3 py-1 text-xs font-medium transition-colors"
                      style={{
                        borderColor: selected ? C.accentPrimary : C.glassBorder,
                        backgroundColor: selected ? C.accentPrimary : C.bgElevated,
                        color: selected ? C.onAccentPrimary : C.textSecondary,
                      }}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4">
              <label htmlFor="feedback-confused" className="block text-xs font-semibold" style={{ color: C.textSecondary }}>
                Was anything confusing, or did you get stuck?
              </label>
              <textarea
                id="feedback-confused"
                rows={2}
                maxLength={1500}
                value={confused}
                onChange={(e) => setConfused(e.target.value)}
                placeholder="e.g. I didn't know what the Probe did"
                className="focus-ring mt-1.5 w-full rounded-[14px] border p-2.5 text-xs outline-none transition-colors resize-none"
                style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated, color: C.textPrimary }}
              />
            </div>

            <div className="mt-3">
              <label htmlFor="feedback-wish" className="block text-xs font-semibold" style={{ color: C.textSecondary }}>
                What should we add next?
              </label>
              <textarea
                id="feedback-wish"
                rows={2}
                maxLength={1500}
                value={wish}
                onChange={(e) => setWish(e.target.value)}
                placeholder="e.g. a pump, a compressor, an absorber..."
                className="focus-ring mt-1.5 w-full rounded-[14px] border p-2.5 text-xs outline-none transition-colors resize-none"
                style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated, color: C.textPrimary }}
              />
            </div>

            <div className="mt-3">
              <label htmlFor="feedback-contact" className="block text-xs font-semibold" style={{ color: C.textSecondary }}>
                Your name or contact <span style={{ color: C.textMuted }}>(optional, if you want a reply)</span>
              </label>
              <input
                id="feedback-contact"
                type="text"
                maxLength={120}
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="Name, email or WhatsApp"
                className="focus-ring mt-1.5 w-full rounded-[14px] border p-2.5 text-xs outline-none transition-colors"
                style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated, color: C.textPrimary }}
              />
            </div>

            {/* Honeypot for bots: hidden from people and screen readers. */}
            <input
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              className="absolute -left-[9999px] h-0 w-0 opacity-0"
            />

            {status === 'error' && (
              <p role="alert" className="mt-3 text-xs" style={{ color: C.textSecondary }}>
                {errorText}{' '}
                <a
                  href={whatsappFallbackUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold underline"
                  style={{ color: C.accentPrimary }}
                >
                  Send it on WhatsApp instead
                </a>
              </p>
            )}

            <div className="mt-5 flex items-center gap-2">
              <button
                type="submit"
                disabled={status === 'sending'}
                className="focus-ring hover-band flex flex-1 items-center justify-center gap-2 rounded-full py-2.5 text-xs font-bold shadow-md transition-all active:scale-[0.98] disabled:opacity-70"
                style={{ backgroundColor: C.accentPrimary, color: C.onAccentPrimary }}
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                {status === 'sending' ? 'Sending…' : 'Send feedback'}
              </button>

              <button
                type="button"
                onClick={handleDismiss}
                className="focus-ring hover-band rounded-full border px-4 py-2.5 text-xs font-medium transition-colors"
                style={{ borderColor: C.glassBorder, color: C.textSecondary }}
              >
                Maybe later
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
