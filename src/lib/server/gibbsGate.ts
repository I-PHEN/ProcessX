/**
 * Who is asking Gibbs, and may they? Once accounts are switched on, visitors get a few free
 * questions a day on each device, then Gibbs asks them to sign in (free, one tap). Signed-in people
 * get the full daily allowance on their account, whichever device they use.
 *
 * Free questions are counted per device (an http-only cookie), so a whole campus behind one
 * address is not locked out by its first three students, and per address too, with a much higher
 * cap, so clearing cookies in a loop does not buy unlimited questions.
 */
import { randomUUID } from 'node:crypto';
import { getAuth, sessionUser } from './auth';
import { checkRateLimitDurable, requestClientKey } from './rateLimit';

export const FREE_GIBBS_QUESTIONS = 3;
const FREE_PER_ADDRESS = 60;
const DAY_MS = 86_400_000;
const DEVICE_COOKIE = 'px_dev';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type GibbsGate =
  | { ok: true; quotaKey: string; setCookie?: string; /** What this question was counted against. */ counted: string[] }
  | { ok: false; response: Response };

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

function hasSessionCookie(req: Request): boolean {
  return /(?:^|;\s*)(?:__Secure-)?px\.session_token=/.test(req.headers.get('cookie') ?? '');
}

export async function gibbsGate(req: Request): Promise<GibbsGate> {
  const address = requestClientKey(req);
  // Accounts off: the original per-address allowance, nothing else.
  if (!getAuth()) return { ok: true, quotaKey: address, counted: [] };

  const user = hasSessionCookie(req) ? await sessionUser(req.headers) : null;
  if (user) return { ok: true, quotaKey: `user:${user.id}`, counted: [] };

  let device = readCookie(req, DEVICE_COOKIE);
  let setCookie: string | undefined;
  if (!device || !UUID.test(device)) {
    device = randomUUID();
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    setCookie = `${DEVICE_COOKIE}=${device}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}`;
  }

  const counted = [`tutor:free:ip:${address}`, `tutor:free:dev:${device}`];
  const perAddress = await checkRateLimitDurable(counted[0], FREE_PER_ADDRESS, DAY_MS);
  const perDevice = await checkRateLimitDurable(counted[1], FREE_GIBBS_QUESTIONS, DAY_MS);
  if (!perDevice.allowed || !perAddress.allowed) {
    const headers = new Headers({ 'Cache-Control': 'no-store' });
    if (setCookie) headers.append('Set-Cookie', setCookie);
    return {
      ok: false,
      response: Response.json(
        {
          error: `That was today's ${FREE_GIBBS_QUESTIONS} free questions. Sign in (free, one tap) to keep asking Gibbs.`,
          code: 'SIGN_IN_REQUIRED',
        },
        { status: 401, headers },
      ),
    };
  }
  return { ok: true, quotaKey: `dev:${device}`, setCookie, counted };
}
