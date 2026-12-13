/**
 * Better Auth, configured for ProcessX: optional accounts, no passwords. People sign in with a
 * passkey (Face ID, fingerprint, Windows Hello) or with Google. Sessions last 90 days and renew
 * while in use, so an engineer who comes back every few weeks never has to sign in again.
 *
 * Accounts switch on only when the deployment has a database and a secret. Without them, `getAuth`
 * returns null and every account route answers 503 "not set up yet".
 */
import { randomUUID } from 'node:crypto';
import { passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import { getPool } from './db';

const DAY = 60 * 60 * 24;

/** Placeholder address for passkey-only accounts. `.invalid` is reserved and can never receive mail. */
export const PASSKEY_EMAIL_DOMAIN = 'passkey.processx.invalid';

export function isPlaceholderEmail(email: string | null | undefined): boolean {
  return !email || email.endsWith(`@${PASSKEY_EMAIL_DOMAIN}`);
}

/**
 * The one public address of this deployment. Passkeys are bound to its host name, so it must be the
 * address people actually use: BETTER_AUTH_URL when set (the custom domain), otherwise the Vercel
 * production address, or the branch address on a preview.
 */
export function authBaseUrl(): string {
  const explicit = (process.env.BETTER_AUTH_URL ?? '').trim();
  if (explicit) return explicit.replace(/\/$/, '');
  const env = process.env.VERCEL_ENV;
  const host =
    env === 'production'
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL
      : (process.env.VERCEL_BRANCH_URL ?? process.env.VERCEL_URL);
  if (host) return `https://${host}`;
  return `http://localhost:${process.env.PORT ?? 3001}`;
}

export function googleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

export function accountsConfigured(): boolean {
  return Boolean(getPool() && (process.env.BETTER_AUTH_SECRET ?? '').length >= 32);
}

/** A display name someone typed: letters, numbers and simple punctuation, at most 40 characters. */
export function cleanDisplayName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = raw
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N} .'\-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
    .trim();
  return clean || null;
}

function createAuth() {
  const pool = getPool();
  if (!pool) throw new Error('no database');
  const baseURL = authBaseUrl();
  const extraOrigins = (process.env.AUTH_TRUSTED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return betterAuth({
    appName: 'ProcessX',
    baseURL,
    secret: process.env.BETTER_AUTH_SECRET,
    database: pool,
    trustedOrigins: [baseURL, ...extraOrigins],
    telemetry: { enabled: false },
    session: {
      expiresIn: 90 * DAY,
      // Renew the 90 days at most once a day, so an active engineer never gets signed out.
      updateAge: DAY,
      // Saves a database read on most requests; a sign-out elsewhere takes effect within 5 minutes.
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    account: {
      accountLinking: { enabled: true, trustedProviders: ['google'] },
    },
    socialProviders: googleConfigured()
      ? {
          google: {
            clientId: process.env.GOOGLE_CLIENT_ID!.trim(),
            clientSecret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
            prompt: 'select_account',
          },
        }
      : {},
    rateLimit: {
      enabled: process.env.NODE_ENV === 'production' || process.env.AUTH_RATE_LIMIT === '1',
      // Shared by every server instance, so the limit holds on Vercel too.
      storage: 'database',
      window: 60,
      max: 60,
      customRules: {
        '/sign-in/*': { window: 60, max: 10 },
        '/passkey/*': { window: 60, max: 20 },
      },
    },
    advanced: {
      cookiePrefix: 'px',
      ipAddress: { ipAddressHeaders: ['x-vercel-forwarded-for', 'x-forwarded-for'] },
    },
    plugins: [
      passkey({
        rpName: 'ProcessX',
        rpID: new URL(baseURL).hostname,
        origin: [baseURL, ...extraOrigins],
        authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
        registration: {
          // A passkey can start a brand-new account: no email, no password, one tap.
          requireSession: false,
          resolveUser: ({ context }) => {
            const name = cleanDisplayName(context) ?? 'ProcessX engineer';
            return { id: randomUUID(), name, displayName: name };
          },
          afterVerification: async ({ ctx, user }) => {
            const existing = await ctx.context.internalAdapter.findUserById(user.id);
            if (existing) return { userId: existing.id };
            const created = await ctx.context.internalAdapter.createUser({
              id: user.id,
              name: user.displayName ?? user.name,
              email: `${user.id}@${PASSKEY_EMAIL_DOMAIN}`,
              emailVerified: false,
            }, { method: 'passkey' });
            return { userId: created.id, name: 'ProcessX passkey' };
          },
        },
      }),
    ],
  });
}

type Auth = ReturnType<typeof createAuth>;
let auth: Auth | null | undefined;

/** The Better Auth instance, or null when accounts are not set up on this deployment. */
export function getAuth(): Auth | null {
  if (auth !== undefined) return auth;
  auth = accountsConfigured() ? createAuth() : null;
  return auth;
}

/** The signed-in user for this request, or null. Never throws. */
export async function sessionUser(headers: Headers): Promise<{ id: string; name: string; email: string } | null> {
  const a = getAuth();
  if (!a) return null;
  try {
    const s = await a.api.getSession({ headers });
    return s?.user ? { id: s.user.id, name: s.user.name, email: s.user.email } : null;
  } catch {
    return null;
  }
}

/** For tests: drop the cached instance so a changed environment takes effect. */
export function resetAuthForTests(): void {
  auth = undefined;
}
