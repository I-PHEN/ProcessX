'use client';

/**
 * The account panel: sign in (Google or an emailed link; a passkey for those who have one) for visitors; for signed-in people, what their
 * account holds, their saved plants, download, sign out and delete. Loaded only when opened, so
 * the auth client never weighs on a first visit.
 */
import { useCallback, useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  CalendarCheck2,
  Download,
  ExternalLink,
  Fingerprint,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  MailCheck,
  Trash2,
  X,
} from 'lucide-react';
import { authClient } from '@/lib/account/authClient';
import {
  accountHint,
  AUTH_ERROR_PARAM,
  AUTH_RETURN_PARAM,
  EMAIL_SIGNIN_ENABLED,
  GOOGLE_SIGNIN_ENABLED,
  initials,
  type PanelReason,
  setAccountHint,
} from '@/lib/account/state';
import { startCloudSync, stopCloudSync } from '@/lib/account/sync';
import { C } from '@/lib/design/tokens';
import { afterSignIn, INTRO_PARAM } from '@/lib/frontDoor/rules';
import { replaceLearner } from '@/lib/gibbs/learnerMemory';
import { missionsSnapshot, replaceMissions } from '@/lib/missions/progress';

interface Me {
  user: { name: string; email: string | null; image: string | null; createdAt: string };
  signIn: { passkeys: number; google: boolean };
  counts: { savedPlants: number; activeDays: number };
}

interface SavedPlantRow {
  id: string;
  name: string;
  updatedAt: string;
}

const TITLES: Record<PanelReason, string> = {
  header: 'Sign up free, or sign back in',
  'save-plant': 'Sign up free to save this plant',
  mission: 'Keep this mission on every device',
  gibbs: 'Sign up free to keep asking Gibbs',
  lab: 'Sign up free to open this lab',
  shift: 'Sign up free to see how you rank today',
  living: 'Keep your plant running on every device',
  win: 'Save your plant and your streak',
};

function returnUrl(param = AUTH_RETURN_PARAM): string {
  const url = new URL(window.location.href);
  if (param === AUTH_RETURN_PARAM) url.pathname = afterSignIn(url.pathname);
  url.searchParams.delete(INTRO_PARAM);
  url.searchParams.set(param, '1');
  return url.pathname + url.search + url.hash;
}

/** A light check before asking the server; the server does the real one. */
function looksLikeEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim());
}

function passkeysSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.PublicKeyCredential === 'function';
}

/** Turns WebAuthn and server errors into one plain sentence. */
function friendly(error: { message?: string; code?: string; status?: number } | null | undefined): string {
  const msg = `${error?.code ?? ''} ${error?.message ?? ''}`.toLowerCase();
  if (msg.includes('cancel') || msg.includes('notallowed') || msg.includes('not allowed') || msg.includes('timed out')) {
    return 'The passkey request was cancelled. Try again when you are ready.';
  }
  if (msg.includes('not found') || msg.includes('passkey_not_found')) {
    return 'There is no ProcessX passkey on this device. Use your email instead.';
  }
  if (error?.status === 429) {
    return msg.includes('hour') ? 'Too many sign-in emails to this address. Try again in an hour.' : 'Too many tries. Wait a minute and try again.';
  }
  if (error?.status === 400 && msg.includes('email')) return 'Check the email address and try again.';
  if (error?.status === 503) return 'Accounts are switching on. Try again in a few minutes.';
  return 'That did not work. Check your connection and try again.';
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return 'This device';
}

async function loadMe(): Promise<Me | null> {
  const res = await fetch('/api/account', { credentials: 'same-origin' }).catch(() => null);
  if (!res?.ok) return null;
  return (await res.json()) as Me;
}

export function AccountPanel({
  reason,
  notice = null,
  onClose,
}: {
  reason: PanelReason;
  /** A message to open with, such as an emailed link that had expired. */
  notice?: string | null;
  onClose: () => void;
}) {
  const [signedIn, setSignedIn] = useState(() => accountHint() !== null);

  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/45 backdrop-blur-[2px]" />
        <Dialog.Content
          className="glass-strong fixed left-1/2 top-1/2 z-[91] max-h-[min(640px,calc(100dvh-24px))] w-[min(400px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-3xl p-5 text-[14px] leading-relaxed outline-none"
          style={{ color: C.textPrimary }}
        >
          <Dialog.Close
            className="focus-ring absolute right-3 top-3 rounded-full p-1.5"
            aria-label="Close"
            style={{ color: C.textMuted }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Dialog.Close>
          {signedIn ? (
            <SignedIn onSignedOut={() => setSignedIn(false)} />
          ) : (
            <SignedOut
              reason={reason}
              notice={notice}
              onSignedIn={() => {
                const to = afterSignIn(window.location.pathname);
                if (to !== window.location.pathname) {
                  // A full load: a "/home" the router fetched while signed out is a redirect back here.
                  window.location.assign(to);
                  return;
                }
                setSignedIn(true);
                // Signed in to do something: close and let it carry on.
                if (reason !== 'header') onClose();
              }}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SignedOut({
  reason,
  notice,
  onSignedIn,
}: {
  reason: PanelReason;
  notice: string | null;
  onSignedIn: () => void;
}) {
  const [busy, setBusy] = useState<null | 'signin' | 'create' | 'google' | 'email'>(null);
  const [error, setError] = useState<string | null>(notice);
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const canPasskey = passkeysSupported();

  const finish = useCallback(async () => {
    const me = await loadMe();
    if (!me) {
      setError('Signed in, but your account did not load. Refresh the page.');
      return;
    }
    setAccountHint({ name: me.user.name });
    // Brings this device's missions and Gibbs memory into the account, and the account's here.
    await startCloudSync();
    onSignedIn();
  }, [onSignedIn]);

  const signInWithPasskey = async () => {
    setBusy('signin');
    setError(null);
    try {
      const out = await authClient.signIn.passkey();
      if (out?.error) setError(friendly(out.error));
      else await finish();
    } catch (e) {
      setError(friendly({ message: String(e) }));
    } finally {
      setBusy(null);
    }
  };

  const createWithPasskey = async () => {
    setBusy('create');
    setError(null);
    try {
      const out = await authClient.passkey.addPasskey({
        context: name.trim() || null,
        createSession: true,
        name: `ProcessX on ${deviceLabel()}`,
      });
      if (out && 'error' in out && out.error) setError(friendly(out.error));
      else await finish();
    } catch (e) {
      setError(friendly({ message: String(e) }));
    } finally {
      setBusy(null);
    }
  };

  const google = async () => {
    setBusy('google');
    setError(null);
    const out = await authClient.signIn.social({ provider: 'google', callbackURL: returnUrl() }).catch((e) => ({
      error: { message: String(e) },
    }));
    // On success the browser is already on its way to Google.
    if (out && 'error' in out && out.error) {
      setError(friendly(out.error));
      setBusy(null);
    }
  };

  const sendLink = async () => {
    const address = email.trim();
    if (!looksLikeEmail(address)) {
      setError('Check the email address and try again.');
      return;
    }
    setBusy('email');
    setError(null);
    const out = await authClient.signIn
      .magicLink({
        email: address,
        callbackURL: returnUrl(),
        newUserCallbackURL: returnUrl(),
        errorCallbackURL: returnUrl(AUTH_ERROR_PARAM),
      })
      .catch((e) => ({ error: { message: String(e) } }));
    setBusy(null);
    if (out && 'error' in out && out.error) setError(friendly(out.error));
    else setSentTo(address);
  };

  return (
    <div>
      <Dialog.Title className="pr-8 text-[18px] font-semibold leading-snug">{TITLES[reason]}</Dialog.Title>
      <Dialog.Description className="mt-1.5 text-[13.5px]" style={{ color: C.textSecondary }}>
        {reason === 'win'
          ? '10 seconds, no password. Your plant, your streak and what Gibbs remembers follow you to any phone or laptop.'
          : 'No password needed. Your missions, saved plants and what Gibbs remembers follow you to any phone or laptop.'}
      </Dialog.Description>

      {GOOGLE_SIGNIN_ENABLED && !sentTo && (
        <>
          <button
            type="button"
            onClick={google}
            disabled={busy !== null}
            className="focus-ring mt-4 inline-flex h-12 w-full items-center justify-center gap-2.5 rounded-full border border-black/10 bg-white px-4 text-[15px] font-semibold text-neutral-900 transition-colors hover:bg-neutral-100 disabled:opacity-60"
          >
            {busy === 'google' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <GoogleMark />
            )}
            Continue with Google
          </button>
          {EMAIL_SIGNIN_ENABLED && (
            <div className="mt-4 flex items-center gap-3 text-[12px]" style={{ color: C.textMuted }}>
              <span className="h-px flex-1" style={{ background: C.glassBorder }} aria-hidden="true" />
              or use your email
              <span className="h-px flex-1" style={{ background: C.glassBorder }} aria-hidden="true" />
            </div>
          )}
        </>
      )}

      {EMAIL_SIGNIN_ENABLED &&
        (sentTo ? (
          <div
            role="status"
            className="mt-3 flex gap-2.5 rounded-2xl border p-3 text-[13.5px]"
            style={{ borderColor: C.glassBorder }}
          >
            <MailCheck className="mt-0.5 h-4 w-4 shrink-0" style={{ color: C.accentPrimary }} aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-medium">Check your inbox</p>
              <p className="mt-0.5 break-words" style={{ color: C.textSecondary }}>
                We sent a sign-in link to {sentTo}. Open it on this device; it works once, for 15 minutes.
                Not there? Look in Spam or Promotions.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSentTo(null);
                  setError(null);
                }}
                className="focus-ring mt-1.5 rounded-md text-[12.5px] underline underline-offset-2"
                style={{ color: C.textMuted }}
              >
                Use a different email
              </button>
            </div>
          </div>
        ) : (
          <form
            className={GOOGLE_SIGNIN_ENABLED ? 'mt-3' : 'mt-4'}
            onSubmit={(e) => {
              e.preventDefault();
              void sendLink();
            }}
          >
            <label htmlFor="px-account-email" className="sr-only">
              Email address
            </label>
            <input
              id="px-account-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={254}
              placeholder="you@example.com"
              className="focus-ring h-11 w-full rounded-xl border bg-transparent px-3.5 text-[15px]"
              style={{ borderColor: C.glassBorder, color: C.textPrimary }}
            />
            <button
              type="submit"
              disabled={busy !== null}
              className={`${GOOGLE_SIGNIN_ENABLED ? 'px-btn-secondary' : 'px-btn-primary'} focus-ring mt-2 h-11 w-full px-4 text-[14px] disabled:opacity-60`}
            >
              {busy === 'email' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Mail className="h-4 w-4" aria-hidden="true" />
              )}
              Email me a link
            </button>
          </form>
        ))}

      {/* Nobody new is asked for a passkey, but an account made with only one has no other way back in. */}
      {canPasskey && !sentTo && (
        <button
          type="button"
          onClick={signInWithPasskey}
          disabled={busy !== null}
          className="focus-ring mx-auto mt-4 flex items-center gap-1.5 rounded-md text-[13px] disabled:opacity-60"
          style={{ color: C.textSecondary }}
        >
          {busy === 'signin' && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
          Already use a passkey?
          <span className="font-semibold underline underline-offset-2">Sign in</span>
        </button>
      )}

      {canPasskey && !GOOGLE_SIGNIN_ENABLED && !EMAIL_SIGNIN_ENABLED && (
        <div className="mt-4 rounded-2xl border p-3" style={{ borderColor: C.glassBorder }}>
          {creating ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void createWithPasskey();
              }}
            >
              <label htmlFor="px-account-name" className="text-[13px] font-medium">
                What should Gibbs call you?
              </label>
              <input
                id="px-account-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={40}
                autoComplete="given-name"
                placeholder="Your first name (optional)"
                className="focus-ring mt-1.5 h-10 w-full rounded-xl border bg-transparent px-3 text-[14px]"
                style={{ borderColor: C.glassBorder, color: C.textPrimary }}
              />
              <button
                type="submit"
                disabled={busy !== null}
                className="px-btn-secondary focus-ring mt-2 h-10 w-full px-4 text-[13.5px] disabled:opacity-60"
              >
                {busy === 'create' ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                )}
                Create my passkey
              </button>
              <p className="mt-2 text-[12px]" style={{ color: C.textMuted }}>
                Your phone or laptop saves a passkey and unlocks it with your face, fingerprint or
                screen lock. Nothing to remember.
              </p>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="focus-ring w-full text-left text-[13.5px]"
              style={{ color: C.textSecondary }}
            >
              New here?{' '}
              <span className="font-semibold underline underline-offset-2" style={{ color: C.accentPrimary }}>
                Create an account with a passkey
              </span>
            </button>
          )}
        </div>
      )}

      {!canPasskey && !GOOGLE_SIGNIN_ENABLED && !EMAIL_SIGNIN_ENABLED && (
        <p className="mt-4 text-[13px]" style={{ color: C.textSecondary }}>
          This browser cannot use passkeys. Open ProcessX in an up-to-date Chrome, Safari, Edge or Firefox
          to sign in.
        </p>
      )}

      {error && (
        <p role="alert" className="mt-3 text-[13px]" style={{ color: C.fail }}>
          {error}
        </p>
      )}

      <p className="mt-4 text-[12px]" style={{ color: C.textMuted }}>
        {reason === 'gibbs' || reason === 'lab'
          ? 'The 3D plant and every lab stay open without an account.'
          : 'Signing in is optional; the plant and every lab work without it.'}{' '}
        Voice is never recorded or stored, and you can download or delete your data at any time.
      </p>
    </div>
  );
}

function SignedIn({ onSignedOut }: { onSignedOut: () => void }) {
  const [me, setMe] = useState<Me | null>(null);
  const [plants, setPlants] = useState<SavedPlantRow[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState<null | 'signout' | 'passkey' | 'google' | 'delete'>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const missions = missionsSnapshot().done.length;

  const refresh = useCallback(async () => {
    const [m, p] = await Promise.all([
      loadMe(),
      fetch('/api/account/plants', { credentials: 'same-origin' })
        .then((r) => (r.ok ? (r.json() as Promise<{ plants: SavedPlantRow[] }>) : null))
        .catch(() => null),
    ]);
    if (!m) {
      setLoadError(true);
      return;
    }
    setMe(m);
    setPlants(p?.plants ?? []);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the account once on open
    void refresh();
  }, [refresh]);

  const forgetDevice = () => {
    stopCloudSync();
    setAccountHint(null);
    // On a shared lab computer the next person should not see this person's progress or memory.
    // It is all in the account and comes back on the next sign-in.
    replaceMissions({ done: [], seenLabs: missionsSnapshot().seenLabs });
    replaceLearner(null, 0);
  };

  const signOut = async () => {
    setBusy('signout');
    await authClient.signOut().catch(() => undefined);
    forgetDevice();
    onSignedOut();
  };

  const addPasskey = async () => {
    setBusy('passkey');
    setNote(null);
    const out = await authClient.passkey
      .addPasskey({ name: `ProcessX on ${deviceLabel()}` })
      .catch((e) => ({ error: { message: String(e) } }));
    setBusy(null);
    if (out && 'error' in out && out.error) setNote(friendly(out.error));
    else {
      setNote('Passkey added. Next time, sign in with one tap.');
      void refresh();
    }
  };

  const linkGoogle = async () => {
    setBusy('google');
    const out = await authClient
      .linkSocial({ provider: 'google', callbackURL: returnUrl() })
      .catch((e) => ({ error: { message: String(e) } }));
    if (out && 'error' in out && out.error) {
      setNote(friendly(out.error));
      setBusy(null);
    }
  };

  const deleteAccount = async () => {
    setBusy('delete');
    const res = await fetch('/api/account', {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'DELETE' }),
    }).catch(() => null);
    setBusy(null);
    if (!res?.ok) {
      setNote('Could not delete the account just now. Try again.');
      return;
    }
    forgetDevice();
    onSignedOut();
  };

  const removePlant = async (id: string) => {
    const res = await fetch(`/api/account/plants/${id}`, { method: 'DELETE', credentials: 'same-origin' }).catch(
      () => null,
    );
    if (res?.ok) setPlants((cur) => cur?.filter((p) => p.id !== id) ?? null);
  };

  if (loadError) {
    return (
      <div>
        <Dialog.Title className="pr-8 text-[18px] font-semibold">You were signed out</Dialog.Title>
        <Dialog.Description className="mt-1.5 text-[13.5px]" style={{ color: C.textSecondary }}>
          Your session ended. Sign in again to pick up where you left off.
        </Dialog.Description>
        <button
          type="button"
          onClick={() => {
            forgetDevice();
            onSignedOut();
          }}
          className="px-btn-primary focus-ring mt-4 h-11 w-full px-4"
        >
          Sign in again
        </button>
      </div>
    );
  }

  if (!me) {
    return (
      <div className="flex min-h-[200px] items-center justify-center" aria-busy="true">
        <Dialog.Title className="sr-only">Your account</Dialog.Title>
        <Dialog.Description className="sr-only">Loading your account</Dialog.Description>
        <Loader2 className="h-5 w-5 animate-spin" style={{ color: C.textMuted }} aria-hidden="true" />
      </div>
    );
  }

  const stat = (value: number, label: string) => (
    <div className="rounded-2xl border px-3 py-2" style={{ borderColor: C.glassBorder }}>
      <div className="text-[18px] font-semibold tabular-nums">{value}</div>
      <div className="text-[12px]" style={{ color: C.textMuted }}>
        {label}
      </div>
    </div>
  );

  return (
    <div>
      <div className="flex items-center gap-3 pr-8">
        <span
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[15px] font-semibold"
          style={{ background: C.accentPrimary, color: C.onAccentPrimary }}
          aria-hidden="true"
        >
          {initials(me.user.name)}
        </span>
        <div className="min-w-0">
          <Dialog.Title className="truncate text-[17px] font-semibold">{me.user.name}</Dialog.Title>
          <Dialog.Description className="truncate text-[12.5px]" style={{ color: C.textMuted }}>
            {me.user.email ?? 'Signed in with a passkey'} · since {shortDate(me.user.createdAt)}
          </Dialog.Description>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2">
        {stat(missions, missions === 1 ? 'mission' : 'missions')}
        {stat(me.counts.savedPlants, me.counts.savedPlants === 1 ? 'saved plant' : 'saved plants')}
        {stat(me.counts.activeDays, me.counts.activeDays === 1 ? 'day active' : 'days active')}
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-[12px]" style={{ color: C.textMuted }}>
        <CalendarCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
        Saved to your account. Open ProcessX anywhere and it is all there.
      </p>

      <section className="mt-4" aria-labelledby="px-saved-plants">
        <h3 id="px-saved-plants" className="text-[13px] font-semibold">
          Saved plants
        </h3>
        {plants && plants.length === 0 && (
          <p className="mt-1 text-[12.5px]" style={{ color: C.textMuted }}>
            None yet. In the connected plant, press Save to keep a setup you want to come back to.
          </p>
        )}
        {plants && plants.length > 0 && (
          <ul className="mt-1.5 flex flex-col gap-1">
            {plants.map((p) => (
              <li
                key={p.id}
                className="flex items-center gap-2 rounded-xl border px-2.5 py-1.5"
                style={{ borderColor: C.glassBorder }}
              >
                <a
                  href={`/plant?saved=${p.id}`}
                  className="focus-ring min-w-0 flex-1 rounded-md"
                  title={`Open ${p.name}`}
                >
                  <span className="block truncate text-[13.5px] font-medium">{p.name}</span>
                  <span className="block text-[11.5px]" style={{ color: C.textMuted }}>
                    {shortDate(p.updatedAt)}
                  </span>
                </a>
                <a
                  href={`/plant?saved=${p.id}`}
                  className="focus-ring rounded-full p-1.5"
                  aria-label={`Open ${p.name}`}
                  style={{ color: C.textSecondary }}
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
                <button
                  type="button"
                  onClick={() => void removePlant(p.id)}
                  className="focus-ring rounded-full p-1.5"
                  aria-label={`Delete ${p.name}`}
                  style={{ color: C.textMuted }}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-4 flex flex-col gap-1.5">
        {me.signIn.passkeys === 0 && (
          <button
            type="button"
            onClick={addPasskey}
            disabled={busy !== null}
            className="px-btn-secondary focus-ring h-10 w-full px-4 text-[13.5px] disabled:opacity-60"
          >
            <Fingerprint className="h-4 w-4" aria-hidden="true" />
            Add a passkey (face, fingerprint or screen lock)
          </button>
        )}
        {GOOGLE_SIGNIN_ENABLED && !me.signIn.google && (
          <button
            type="button"
            onClick={linkGoogle}
            disabled={busy !== null}
            className="px-btn-secondary focus-ring h-10 w-full px-4 text-[13.5px] disabled:opacity-60"
          >
            <GoogleMark />
            Also sign in with Google
          </button>
        )}
        <a
          href="/api/account/export"
          download
          className="px-btn-secondary focus-ring h-10 w-full px-4 text-[13.5px]"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Download my data
        </a>
        <button
          type="button"
          onClick={signOut}
          disabled={busy !== null}
          className="px-btn-secondary focus-ring h-10 w-full px-4 text-[13.5px] disabled:opacity-60"
        >
          {busy === 'signout' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <LogOut className="h-4 w-4" aria-hidden="true" />
          )}
          Sign out
        </button>
      </div>

      {note && (
        <p role="status" className="mt-3 text-[13px]" style={{ color: C.textSecondary }}>
          {note}
        </p>
      )}

      <div className="mt-4 border-t pt-3" style={{ borderColor: C.glassBorder }}>
        {confirmDelete ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (deleteText === 'DELETE') void deleteAccount();
            }}
          >
            <label htmlFor="px-delete-confirm" className="text-[13px]" style={{ color: C.textSecondary }}>
              This erases your account, progress and saved plants for good. Type DELETE to confirm.
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="px-delete-confirm"
                value={deleteText}
                onChange={(e) => setDeleteText(e.target.value)}
                autoComplete="off"
                className="focus-ring h-10 min-w-0 flex-1 rounded-xl border bg-transparent px-3 text-[14px]"
                style={{ borderColor: C.glassBorder, color: C.textPrimary }}
              />
              <button
                type="submit"
                disabled={deleteText !== 'DELETE' || busy !== null}
                className="focus-ring h-10 rounded-full px-4 text-[13.5px] font-semibold disabled:opacity-50"
                style={{ background: C.fail, color: '#fff' }}
              >
                {busy === 'delete' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : 'Delete'}
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="focus-ring rounded-md text-[12.5px] underline underline-offset-2"
            style={{ color: C.textMuted }}
          >
            Delete my account
          </button>
        )}
      </div>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.7-4.9H1.3v3.1A12 12 0 0 0 12 24Z"
      />
      <path fill="#FBBC05" d="M5.3 14.4a7.2 7.2 0 0 1 0-4.7V6.6h-4a12 12 0 0 0 0 10.8l4-3Z" />
      <path
        fill="#EA4335"
        d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8Z"
      />
    </svg>
  );
}
