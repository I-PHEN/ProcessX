'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Star, X } from 'lucide-react';
import { newId, track } from '@/lib/analytics/track';
import { C } from '@/lib/design/tokens';
import { CONTACT_MAX, MESSAGE_MAX } from '@/lib/feedback/rules';
import { sendForm } from '@/lib/feedback/send';

// Used only as a fallback when the message cannot be saved.
const WHATSAPP_PHONE = '233242679643';
const FIELD = 'focus-ring mt-1.5 w-full rounded-[14px] border px-3 py-2.5 text-[16px] outline-none md:text-[14px]';
const FIELD_STYLE = { borderColor: C.glassBorder, backgroundColor: C.bgBase, color: C.textPrimary };

export interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  equipmentTag?: string;
}

export function FeedbackModal({ isOpen, onClose, equipmentTag = 'T-101' }: FeedbackModalProps) {
  if (!isOpen) return null;
  return <FeedbackDialogContent onClose={onClose} equipmentTag={equipmentTag} />;
}

/** A message; a rating and a way to reply only if they want to. Nothing is chosen for them. */
function FeedbackDialogContent({ onClose, equipmentTag }: { onClose: () => void; equipmentTag: string }) {
  const [message, setMessage] = useState('');
  const [rating, setRating] = useState<number | null>(null);
  const [contact, setContact] = useState('');
  const [website, setWebsite] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [errorText, setErrorText] = useState('');
  // One id for this form, however often Send is pressed, so a retry never saves it twice.
  const [id] = useState(newId);

  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (status !== 'sent') return;
    const t = window.setTimeout(() => closeRef.current(), 2200);
    return () => window.clearTimeout(t);
  }, [status]);

  const whatsappUrl = () => {
    const lines = [`ProcessX feedback (${equipmentTag})`, rating ? `Rating: ${rating}/5` : '', message.trim()].filter(Boolean);
    return `https://wa.me/${WHATSAPP_PHONE}?text=${encodeURIComponent(lines.join('\n'))}`;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (status === 'sending' || !message.trim()) return;
    setStatus('sending');
    try {
      await sendForm({ id, message, rating, contact, unit: equipmentTag.slice(0, 40), website });
      track('feedback_answered', { form: equipmentTag.slice(0, 40) });
      setStatus('sent');
    } catch (err) {
      setErrorText(err instanceof TypeError ? 'No connection right now.' : (err as Error).message);
      setStatus('error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="feedback-dialog-title">
      {/* Plain, not blurred: it can stand over the running 3D. */}
      <div className="fixed inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <div
        className="relative z-10 max-h-[92svh] w-full max-w-[420px] overflow-y-auto rounded-[24px] border p-5 shadow-2xl sm:p-6"
        style={{ borderColor: C.glassBorder, backgroundColor: C.bgElevated, color: C.textPrimary }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close feedback"
          className="focus-ring hover-band absolute right-3.5 top-3.5 inline-flex h-9 w-9 items-center justify-center rounded-full"
          style={{ color: C.textMuted }}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        {status === 'sent' ? (
          <div className="flex flex-col items-center py-8 text-center" role="status">
            <Check className="h-8 w-8" style={{ color: C.statusSuccess }} aria-hidden="true" />
            <h3 id="feedback-dialog-title" className="mt-3 text-xl font-bold">
              Thank you
            </h3>
            <p className="mt-1 text-[14px]" style={{ color: C.textSecondary }}>
              Your message is in. Every one is read.
            </p>
          </div>
        ) : (
          <form onSubmit={submit}>
            <h3 id="feedback-dialog-title" className="pr-10 text-xl font-bold tracking-tight">
              Send feedback
            </h3>

            <label htmlFor="feedback-message" className="mt-4 block text-[13.5px] font-semibold">
              What would you like to tell us?
            </label>
            <textarea
              id="feedback-message"
              rows={4}
              autoFocus
              required
              maxLength={MESSAGE_MAX}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Something confusing, broken, missing, or good"
              className={`${FIELD} resize-none`}
              style={FIELD_STYLE}
            />

            <div className="mt-4 flex items-center justify-between gap-3">
              <span id="feedback-rating" className="text-[13.5px] font-semibold">
                Rating <span className="font-normal" style={{ color: C.textMuted }}>(optional)</span>
              </span>
              <div className="flex items-center" role="group" aria-labelledby="feedback-rating">
                {[1, 2, 3, 4, 5].map((star) => {
                  const on = rating !== null && star <= rating;
                  return (
                    <button
                      key={star}
                      type="button"
                      // Tapping the same star again takes the rating back.
                      onClick={() => setRating(rating === star ? null : star)}
                      aria-pressed={rating === star}
                      aria-label={`${star} out of 5`}
                      className="focus-ring rounded-full p-1.5"
                    >
                      <Star className="h-6 w-6" style={{ fill: on ? C.accentPrimary : 'transparent', stroke: on ? C.accentPrimary : C.textMuted }} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>

            <label htmlFor="feedback-contact" className="mt-3 block text-[13.5px] font-semibold">
              Want a reply? <span className="font-normal" style={{ color: C.textMuted }}>(optional)</span>
            </label>
            <input
              id="feedback-contact"
              type="text"
              maxLength={CONTACT_MAX}
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="Email or WhatsApp number"
              className={FIELD}
              style={FIELD_STYLE}
            />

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
              <p role="alert" className="mt-3 text-[13.5px]" style={{ color: C.textSecondary }}>
                {errorText}{' '}
                <a href={whatsappUrl()} target="_blank" rel="noopener noreferrer" className="font-semibold underline" style={{ color: C.accentPrimary }}>
                  Send it on WhatsApp instead
                </a>
              </p>
            )}

            <button
              type="submit"
              disabled={status === 'sending' || !message.trim()}
              className="focus-ring mt-5 h-11 w-full rounded-full text-[14.5px] font-bold disabled:opacity-45"
              style={{ backgroundColor: C.accentPrimary, color: C.onAccentPrimary }}
            >
              {status === 'sending' ? 'Sending…' : 'Send feedback'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
