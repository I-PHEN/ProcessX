/**
 * Accounts and cloud save, end to end.
 *
 * Part 1 (always): the merge rules, name cleaning and origin checks, as pure functions.
 * Part 2 (when TEST_DATABASE_URL is set): against a real, throwaway Postgres database, a software
 * passkey signs up and signs in through Better Auth's real handler, then every account route is
 * exercised with that session: progress merging from two devices, saved plants and their limits,
 * other people's data staying out of reach, cross-site refusal, export with no secrets, and
 * account deletion leaving no row behind.
 *
 *   bun scripts/validate-accounts.ts
 *   TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5433/processx_test bun scripts/validate-accounts.ts
 *
 * The test database is wiped. Never point it at a real one.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, type KeyObject, randomBytes, sign } from 'node:crypto';
import { EMPTY_PROGRESS, mergeProgress, parseStoredProgress, type CloudProgress } from '../src/lib/account/progress';
import { PlantNameSchema, MAX_SAVED_PLANTS } from '../src/lib/account/plants';
import { initials } from '../src/lib/account/state';
import { BASELINE_PLANT_INPUT } from '../src/lib/plant/schema';

let passed = 0;
async function check(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

// ── Part 1: pure rules ──────────────────────────────────────────────────────────────────────────

console.log('Merge rules');

const learnerA = { name: 'Ama', labsVisited: ['cstr'], recentQuestions: [], missedChecks: [], missionsDone: [], turns: 3 };
const learnerB = { ...learnerA, name: 'Kofi', turns: 9 };
const devA: CloudProgress = {
  missions: { done: ['m1', 'm2'], seenLabs: ['cstr'] },
  tours: ['lab'],
  learner: { profile: learnerA, at: 1000 },
};
const devB: CloudProgress = {
  missions: { done: ['m2', 'm3'], seenLabs: ['plant'] },
  tours: ['plant'],
  learner: { profile: learnerB, at: 2000 },
};

await check('missions and tours merge as a union, first copy order kept', () => {
  const m = mergeProgress(devA, devB);
  assert.deepEqual(m.missions.done, ['m1', 'm2', 'm3']);
  assert.deepEqual(m.missions.seenLabs, ['cstr', 'plant']);
  assert.deepEqual(m.tours, ['lab', 'plant']);
});
await check('Gibbs memory: the newest change wins, whichever side it is on', () => {
  assert.equal(mergeProgress(devA, devB).learner?.profile?.name, 'Kofi');
  assert.equal(mergeProgress(devB, devA).learner?.profile?.name, 'Kofi');
});
await check('"Forget me" on one device erases the cloud copy (newer null wins)', () => {
  const forgot: CloudProgress = { ...devA, learner: { profile: null, at: 3000 } };
  assert.equal(mergeProgress(devB, forgot).learner?.profile, null);
  // ...and an older device cannot bring it back.
  assert.equal(mergeProgress(mergeProgress(devB, forgot), devB).learner?.profile, null);
});
await check('merging is idempotent and empty is neutral', () => {
  const m = mergeProgress(devA, devB);
  assert.deepEqual(mergeProgress(m, devB), m);
  assert.deepEqual(mergeProgress(m, m), m);
  assert.deepEqual(mergeProgress(EMPTY_PROGRESS, devA), devA);
  assert.deepEqual(mergeProgress(devA, EMPTY_PROGRESS), devA);
});
await check('lists stay capped however many devices merge', () => {
  const many = (n: number, p: string) => Array.from({ length: n }, (_, i) => `${p}${i}`);
  const a = { ...EMPTY_PROGRESS, missions: { done: many(300, 'a'), seenLabs: [] } };
  const b = { ...EMPTY_PROGRESS, missions: { done: many(300, 'b'), seenLabs: [] } };
  assert.equal(mergeProgress(a, b).missions.done.length, 300);
});
await check('stored progress that no longer fits the schema degrades, never throws', () => {
  assert.deepEqual(parseStoredProgress(null), EMPTY_PROGRESS);
  assert.deepEqual(parseStoredProgress('junk'), EMPTY_PROGRESS);
  const partial = parseStoredProgress({ missions: { done: ['ok'] }, tours: [42], learner: { at: 'x' } });
  assert.deepEqual(partial.missions.done, ['ok']);
  assert.deepEqual(partial.tours, []);
  assert.equal(partial.learner, null);
});

console.log('Names and labels');
await check('plant names are trimmed, control characters dropped, 1 to 60 characters', () => {
  assert.equal(PlantNameSchema.parse('  High   boil-up\u0000 run  '), 'High boil-up run');
  assert.equal(PlantNameSchema.safeParse('   ').success, false);
  assert.equal(PlantNameSchema.safeParse('x'.repeat(61)).success, false);
});
await check('avatar initials', () => {
  assert.equal(initials('Ama Owusu'), 'AO');
  assert.equal(initials('kofi'), 'K');
  assert.equal(initials('  '), '?');
});

console.log('\nSign-in email');
{
  const mailer = await import('../src/lib/server/mailer');
  const { nameFromEmail } = await import('../src/lib/server/auth');
  const saved = { ...process.env };
  const restore = () => {
    for (const k of ['RESEND_API_KEY', 'EMAIL_FROM', 'GMAIL_USER', 'GMAIL_APP_PASSWORD', 'EMAIL_DEV_LOG']) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  };
  await check('the sender is Resend with a domain, else Gmail, else none', () => {
    try {
      for (const k of ['RESEND_API_KEY', 'EMAIL_FROM', 'GMAIL_USER', 'GMAIL_APP_PASSWORD']) delete process.env[k];
      assert.equal(mailer.emailSender(), null);
      assert.equal(mailer.emailConfigured(), false);
      process.env.GMAIL_USER = 'sender@example.com';
      assert.equal(mailer.emailSender(), null, 'a Gmail address alone is not enough');
      process.env.GMAIL_APP_PASSWORD = 'abcd efgh ijkl mnop';
      assert.equal(mailer.emailSender(), 'gmail');
      process.env.RESEND_API_KEY = 're_test';
      assert.equal(mailer.emailSender(), 'gmail', 'Resend needs a from address on our own domain too');
      process.env.EMAIL_FROM = 'ProcessX <hello@processx.example>';
      assert.equal(mailer.emailSender(), 'resend');
      for (const k of ['RESEND_API_KEY', 'EMAIL_FROM', 'GMAIL_USER', 'GMAIL_APP_PASSWORD']) delete process.env[k];
      process.env.EMAIL_DEV_LOG = '1';
      assert.equal(mailer.emailSender(), 'log', 'a developer can print links instead of sending');
      const env = process.env as Record<string, string | undefined>;
      const node = env.NODE_ENV;
      env.NODE_ENV = 'production';
      assert.equal(mailer.emailSender(), null, 'never in production');
      env.NODE_ENV = node;
      delete process.env.EMAIL_DEV_LOG;
    } finally {
      restore();
    }
  });
  await check('the sign-in email carries the link, and a hostile link cannot break out of the HTML', () => {
    const url = 'https://processx.example/api/auth/magic-link/verify?token=abc&callbackURL=%2F"><script>x</script>';
    const mail = mailer.signInEmail('ama@example.com', url, 15);
    assert.equal(mail.to, 'ama@example.com');
    assert.ok(mail.text.includes(url), 'plain text has the exact link');
    assert.ok(mail.text.includes('15 minutes'));
    assert.ok(!mail.html.includes('<script>'), 'no raw tags from the link');
    assert.ok(mail.html.includes('&quot;&gt;&lt;script&gt;'));
  });
  await check('a new account without a name is greeted by its address', () => {
    assert.equal(nameFromEmail('ama.mensah92@gmail.com'), 'Ama Mensah');
    assert.equal(nameFromEmail('kofi_boateng@knust.example'), 'Kofi Boateng');
    assert.equal(nameFromEmail('12345@example.com'), 'ProcessX engineer');
  });
}

// ── Part 2: real database ───────────────────────────────────────────────────────────────────────

const TEST_DB = process.env.TEST_DATABASE_URL?.trim();
if (!TEST_DB) {
  console.log(`\nSkipping the database suite: set TEST_DATABASE_URL to a throwaway Postgres.`);
  console.log(`\n${passed} account checks passed.`);
  process.exit(0);
}

const ORIGIN = 'http://localhost:3001';
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
process.env.BETTER_AUTH_URL = ORIGIN;
process.env.BETTER_AUTH_SECRET = randomBytes(36).toString('base64');
delete process.env.GOOGLE_CLIENT_ID;

const { closePool } = await import('../src/lib/server/db');
const { getAuth, resetAuthForTests, cleanDisplayName } = await import('../src/lib/server/auth');
const { sameOrigin } = await import('../src/lib/server/accountRoute');
const authRoute = await import('../src/app/api/auth/[...all]/route');
const accountRoute = await import('../src/app/api/account/route');
const progressRoute = await import('../src/app/api/account/progress/route');
const plantsRoute = await import('../src/app/api/account/plants/route');
const plantRoute = await import('../src/app/api/account/plants/[id]/route');
const exportRoute = await import('../src/app/api/account/export/route');
const livingRoute = await import('../src/app/api/account/living/route');
const shiftRoute = await import('../src/app/api/account/shift/route');
const tutorRoute = await import('../src/app/api/tutor/route');
const { FREE_GIBBS_QUESTIONS } = await import('../src/lib/server/gibbsGate');
const { resetRateLimits } = await import('../src/lib/server/rateLimit');

/** Asks Gibbs from one address with an optional cookie; returns the status, code and any cookie set. */
async function askGibbs(ip: string, cookie = ''): Promise<{ status: number; code?: string; device?: string }> {
  const res = await tutorRoute.POST(
    new Request(`${ORIGIN}/api/tutor`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-vercel-forwarded-for': ip, cookie },
      body: JSON.stringify({ equipment: 'plant' }),
    }),
  );
  const set = res.headers.getSetCookie().find((c) => c.startsWith('px_dev='));
  const body = res.status === 401 ? ((await res.json()) as { code?: string }) : undefined;
  await res.body?.cancel().catch(() => undefined);
  return { status: res.status, code: body?.code, device: set?.split(';')[0] };
}

console.log('\nWith accounts switched off');
await check('every account route answers 503, and nothing tries to connect', async () => {
  assert.equal(getAuth(), null);
  assert.equal((await authRoute.GET(new Request(`${ORIGIN}/api/auth/get-session`))).status, 503);
  assert.equal((await accountRoute.GET(new Request(`${ORIGIN}/api/account`))).status, 503);
  assert.equal((await progressRoute.GET(new Request(`${ORIGIN}/api/account/progress`))).status, 503);
});
await check('Gibbs never asks anyone to sign in while accounts are off', async () => {
  resetRateLimits();
  for (let i = 0; i < FREE_GIBBS_QUESTIONS + 2; i += 1) {
    const r = await askGibbs('198.51.100.1');
    assert.notEqual(r.status, 401);
    assert.equal(r.device, undefined, 'no device cookie when accounts are off');
  }
});

// Switch on against a fresh database.
await closePool();
process.env.DATABASE_URL = TEST_DB;
resetAuthForTests();
const pg = await import('pg');
const admin = new pg.default.Client({ connectionString: TEST_DB });
await admin.connect();
await admin.query('drop schema public cascade; create schema public;');
execFileSync('node', ['scripts/db-migrate.mjs'], { env: { ...process.env, DATABASE_URL: TEST_DB }, stdio: 'pipe' });

console.log('\nSchema');
await check('migrations match what Better Auth expects for this config (no drift)', async () => {
  const { getMigrations } = await import('better-auth/db/migration');
  const plan = await getMigrations(getAuth()!.options);
  assert.deepEqual(plan.toBeCreated.map((t) => t.table), []);
  assert.deepEqual(plan.toBeAdded.map((t) => `${t.table}.${Object.keys(t.fields).join(',')}`), []);
});
await check('migrations are safe to run again', () => {
  const out = execFileSync('node', ['scripts/db-migrate.mjs'], { env: { ...process.env, DATABASE_URL: TEST_DB } });
  assert.match(String(out), /0 applied/);
});

// ── A software passkey (ES256, "none" attestation), as a phone's secure enclave would make ──────

function b64url(buf: Buffer | Uint8Array): string {
  return Buffer.from(buf).toString('base64url');
}

/** Just enough CBOR for WebAuthn: unsigned/negative ints, byte and text strings, maps. */
function cbor(value: unknown): Buffer {
  const head = (major: number, n: number): Buffer => {
    if (n < 24) return Buffer.from([(major << 5) | n]);
    if (n < 256) return Buffer.from([(major << 5) | 24, n]);
    const b = Buffer.alloc(3);
    b[0] = (major << 5) | 25;
    b.writeUInt16BE(n, 1);
    return b;
  };
  if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === 'string') return Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)]);
  if (value instanceof Uint8Array) return Buffer.concat([head(2, value.length), Buffer.from(value)]);
  if (value instanceof Map) {
    const parts = [head(5, value.size)];
    for (const [k, v] of value) parts.push(cbor(k), cbor(v));
    return Buffer.concat(parts);
  }
  throw new Error(`cbor: unsupported ${typeof value}`);
}

interface SoftPasskey {
  credentialId: Buffer;
  privateKey: KeyObject;
  userHandle: string;
  counter: number;
}

const rpIdHash = createHash('sha256').update('localhost').digest();

function registrationResponse(options: { challenge: string; user: { id: string } }): {
  key: SoftPasskey;
  response: unknown;
} {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const cose = cbor(
    new Map<number, unknown>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(jwk.x!, 'base64url')],
      [-3, Buffer.from(jwk.y!, 'base64url')],
    ]),
  );
  const credentialId = randomBytes(32);
  const idLen = Buffer.alloc(2);
  idLen.writeUInt16BE(credentialId.length);
  const authData = Buffer.concat([
    rpIdHash,
    Buffer.from([0x45]), // user present, user verified, attested credential data
    Buffer.alloc(4),
    Buffer.alloc(16),
    idLen,
    credentialId,
    cose,
  ]);
  const clientDataJSON = Buffer.from(
    JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin: ORIGIN, crossOrigin: false }),
  );
  const attestationObject = cbor(
    new Map<string, unknown>([
      ['fmt', 'none'],
      ['attStmt', new Map()],
      ['authData', authData],
    ]),
  );
  return {
    key: { credentialId, privateKey, userHandle: options.user.id, counter: 0 },
    response: {
      id: b64url(credentialId),
      rawId: b64url(credentialId),
      type: 'public-key',
      authenticatorAttachment: 'platform',
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64url(clientDataJSON),
        attestationObject: b64url(attestationObject),
        transports: ['internal'],
      },
    },
  };
}

function authenticationResponse(key: SoftPasskey, challenge: string): unknown {
  key.counter += 1;
  const counter = Buffer.alloc(4);
  counter.writeUInt32BE(key.counter);
  const authData = Buffer.concat([rpIdHash, Buffer.from([0x05]), counter]);
  const clientDataJSON = Buffer.from(
    JSON.stringify({ type: 'webauthn.get', challenge, origin: ORIGIN, crossOrigin: false }),
  );
  const signature = sign(
    'sha256',
    Buffer.concat([authData, createHash('sha256').update(clientDataJSON).digest()]),
    key.privateKey,
  );
  return {
    id: b64url(key.credentialId),
    rawId: b64url(key.credentialId),
    type: 'public-key',
    authenticatorAttachment: 'platform',
    clientExtensionResults: {},
    response: {
      clientDataJSON: b64url(clientDataJSON),
      authenticatorData: b64url(authData),
      signature: b64url(signature),
      userHandle: key.userHandle,
    },
  };
}

/** One browser: a cookie jar in front of the real handlers. */
class Browser {
  jar = new Map<string, string>();
  constructor(readonly origin = ORIGIN) {}
  cookieHeader(): string {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  absorb(res: Response) {
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired = attrs.some((a) => /max-age=0\b/i.test(a.trim())) || value === '';
      if (expired) this.jar.delete(name);
      else this.jar.set(name, value);
    }
  }
  request(path: string, init: { method?: string; body?: unknown; origin?: string | null } = {}): Request {
    const headers = new Headers({ cookie: this.cookieHeader() });
    const method = init.method ?? 'GET';
    if (method !== 'GET') {
      const origin = init.origin === undefined ? this.origin : init.origin;
      if (origin) headers.set('origin', origin);
      headers.set('content-type', 'application/json');
    }
    return new Request(`${ORIGIN}${path}`, {
      method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  }
  async auth(path: string, init: { method?: string; body?: unknown } = {}) {
    const req = this.request(`/api/auth${path}`, init);
    const res = await (req.method === 'GET' ? authRoute.GET(req) : authRoute.POST(req));
    this.absorb(res);
    return res;
  }
  async signUp(name: string): Promise<SoftPasskey> {
    const opts = await this.auth(`/passkey/generate-register-options?context=${encodeURIComponent(name)}`);
    assert.equal(opts.status, 200, `register options: ${await opts.clone().text()}`);
    const { key, response } = registrationResponse(await opts.json());
    const verify = await this.auth('/passkey/verify-registration', {
      method: 'POST',
      body: { response, createSession: true, name: 'ProcessX on test' },
    });
    assert.equal(verify.status, 200, `verify registration: ${await verify.clone().text()}`);
    return key;
  }
  async signIn(key: SoftPasskey): Promise<Response> {
    const opts = await this.auth('/passkey/generate-authenticate-options');
    assert.equal(opts.status, 200);
    const { challenge } = (await opts.json()) as { challenge: string };
    return this.auth('/passkey/verify-authentication', {
      method: 'POST',
      body: { response: authenticationResponse(key, challenge) },
    });
  }
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

console.log('\nPasskey sign-up and sign-in (real Better Auth handler, software authenticator)');
const ama = new Browser();
let amaKey!: SoftPasskey;
let amaId = '';
await check('a passkey creates a brand-new account with the name typed, and signs in', async () => {
  amaKey = await ama.signUp('Ama  <b>Owusu</b>');
  const me = await accountRoute.GET(ama.request('/api/account'));
  assert.equal(me.status, 200);
  const body = (await me.json()) as { user: { name: string; email: string | null }; signIn: { passkeys: number } };
  assert.equal(body.user.name, 'Ama bOwusub');
  assert.equal(body.user.email, null, 'placeholder email is never shown');
  assert.equal(body.signIn.passkeys, 1);
  const row = await admin.query('select id from "user"');
  assert.equal(row.rowCount, 1);
  amaId = row.rows[0].id;
});
await check('display names are cleaned (markup, emoji and length)', () => {
  assert.equal(cleanDisplayName('  <script>Kofi</script> 🔥 '), 'scriptKofiscript');
  assert.equal(cleanDisplayName('x'.repeat(80))?.length, 40);
  assert.equal(cleanDisplayName('🔥'), null);
});
await check('the session lasts 90 days and the cookie is http-only', async () => {
  const s = await admin.query('select "expiresAt" from session where "userId" = $1', [amaId]);
  const days = (new Date(s.rows[0].expiresAt).getTime() - Date.now()) / 86_400_000;
  assert.ok(days > 89.9 && days <= 90.01, `expires in ${days} days`);
  const fresh = new Browser();
  const res = await fresh.signIn(amaKey);
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith('px.session_token='));
  assert.ok(cookie && /httponly/i.test(cookie) && /samesite=lax/i.test(cookie), cookie);
});
await check('a second device signs in with the same passkey', async () => {
  const laptop = new Browser();
  const res = await laptop.signIn(amaKey);
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal((await accountRoute.GET(laptop.request('/api/account'))).status, 200);
});
await check('a forged passkey signature is refused', async () => {
  const thief = new Browser();
  const fake = { ...amaKey, privateKey: generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey };
  const res = await thief.signIn(fake);
  assert.notEqual(res.status, 200);
  assert.equal((await accountRoute.GET(thief.request('/api/account'))).status, 401);
});

console.log('\nGuards');
await check('no session: 401 on every route', async () => {
  const anon = new Browser();
  assert.equal((await accountRoute.GET(anon.request('/api/account'))).status, 401);
  assert.equal((await progressRoute.GET(anon.request('/api/account/progress'))).status, 401);
  assert.equal((await plantsRoute.GET(anon.request('/api/account/plants'))).status, 401);
  assert.equal((await exportRoute.GET(anon.request('/api/account/export'))).status, 401);
});
await check('another site cannot change data with the visitor\'s cookies', async () => {
  const req = ama.request('/api/account/plants', {
    method: 'POST',
    body: { name: 'evil', input: BASELINE_PLANT_INPUT },
    origin: 'https://evil.example',
  });
  assert.equal((await plantsRoute.POST(req)).status, 403);
  const del = ama.request('/api/account', { method: 'DELETE', body: { confirm: 'DELETE' }, origin: 'https://evil.example' });
  assert.equal((await accountRoute.DELETE(del)).status, 403);
  assert.equal(sameOrigin(new Request(`${ORIGIN}/x`, { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } })), false);
});
await check('a tampered session cookie is not a session', async () => {
  const forged = new Browser();
  forged.jar = new Map(ama.jar);
  forged.jar.set('px.session_token', 'not-a-real-token.signature');
  forged.jar.delete('px.session_data');
  assert.equal((await accountRoute.GET(forged.request('/api/account'))).status, 401);
});
await check('oversized and malformed bodies are refused', async () => {
  const huge = { progress: { ...EMPTY_PROGRESS, tours: Array.from({ length: 5000 }, (_, i) => `t${i}`) } };
  assert.equal((await progressRoute.PUT(ama.request('/api/account/progress', { method: 'PUT', body: huge }))).status, 413);
  assert.equal(
    (await progressRoute.PUT(ama.request('/api/account/progress', { method: 'PUT', body: { progress: { tours: 'x' } } }))).status,
    400,
  );
});

console.log('\nGibbs: free questions, then sign in');
await check(`a visitor gets ${FREE_GIBBS_QUESTIONS} free questions per device, then a sign-in prompt`, async () => {
  resetRateLimits();
  const first = await askGibbs('198.51.100.2');
  assert.notEqual(first.status, 401);
  assert.ok(first.device, 'first question sets an http-only device cookie');
  for (let i = 1; i < FREE_GIBBS_QUESTIONS; i += 1) {
    assert.notEqual((await askGibbs('198.51.100.2', first.device)).status, 401);
  }
  const blocked = await askGibbs('198.51.100.2', first.device);
  assert.equal(blocked.status, 401);
  assert.equal(blocked.code, 'SIGN_IN_REQUIRED');
});
await check('classmates behind the same campus address each get their own free questions', async () => {
  const classmate = await askGibbs('198.51.100.2');
  assert.notEqual(classmate.status, 401);
});
await check('clearing cookies in a loop is capped per address', async () => {
  resetRateLimits();
  let blockedAt = -1;
  for (let i = 0; i < 70; i += 1) {
    if ((await askGibbs('198.51.100.3')).status === 401) {
      blockedAt = i;
      break;
    }
  }
  assert.equal(blockedAt, 60);
});
await check('a signed-in person is never asked, on any device', async () => {
  resetRateLimits();
  for (let i = 0; i < FREE_GIBBS_QUESTIONS + 2; i += 1) {
    const r = await askGibbs('198.51.100.2', ama.cookieHeader());
    assert.notEqual(r.status, 401);
  }
  resetRateLimits();
});

console.log('\nCloud save');
await check('two devices merge: union of missions, newest Gibbs memory', async () => {
  const phone = await progressRoute.PUT(ama.request('/api/account/progress', { method: 'PUT', body: { progress: devA } }));
  assert.equal(phone.status, 200);
  const laptop = await progressRoute.PUT(ama.request('/api/account/progress', { method: 'PUT', body: { progress: devB } }));
  const merged = ((await laptop.json()) as { progress: CloudProgress }).progress;
  assert.deepEqual(merged.missions.done, ['m1', 'm2', 'm3']);
  assert.equal(merged.learner?.profile?.name, 'Kofi');
  const stored = ((await (await progressRoute.GET(ama.request('/api/account/progress'))).json()) as { progress: CloudProgress })
    .progress;
  assert.deepEqual(stored, merged);
});
await check('ten devices syncing at once lose nothing (row lock)', async () => {
  const puts = Array.from({ length: 10 }, (_, i) =>
    progressRoute.PUT(
      ama.request('/api/account/progress', {
        method: 'PUT',
        body: { progress: { ...EMPTY_PROGRESS, missions: { done: [`burst${i}`], seenLabs: [] } } },
      }),
    ),
  );
  for (const r of await Promise.all(puts)) assert.equal(r.status, 200);
  const stored = ((await (await progressRoute.GET(ama.request('/api/account/progress'))).json()) as { progress: CloudProgress })
    .progress;
  for (let i = 0; i < 10; i += 1) assert.ok(stored.missions.done.includes(`burst${i}`), `burst${i} missing`);
});
await check('syncing marks today as an active day, once', async () => {
  const d = await admin.query('select count(*)::int as n from px_active_day where user_id = $1', [amaId]);
  assert.equal(d.rows[0].n, 1);
});

console.log('\nSaved plants');
let plantId = '';
await check('save, list, open and rename a plant', async () => {
  const res = await plantsRoute.POST(
    ama.request('/api/account/plants', { method: 'POST', body: { name: '  Hot reactor ', input: BASELINE_PLANT_INPUT } }),
  );
  assert.equal(res.status, 201);
  plantId = ((await res.json()) as { plant: { id: string } }).plant.id;
  const list = (await (await plantsRoute.GET(ama.request('/api/account/plants'))).json()) as { plants: { name: string }[] };
  assert.deepEqual(list.plants.map((p) => p.name), ['Hot reactor']);
  const one = (await (await plantRoute.GET(ama.request(`/api/account/plants/${plantId}`), params(plantId))).json()) as {
    plant: { input: unknown };
  };
  assert.deepEqual(one.plant.input, BASELINE_PLANT_INPUT);
  const ren = await plantRoute.PATCH(
    ama.request(`/api/account/plants/${plantId}`, { method: 'PATCH', body: { name: 'Hot reactor v2' } }),
    params(plantId),
  );
  assert.equal(ren.status, 200);
});
await check('a plant outside the model\'s limits is refused', async () => {
  const bad = structuredClone(BASELINE_PLANT_INPUT) as typeof BASELINE_PLANT_INPUT;
  bad.t101.stages = 99;
  const res = await plantsRoute.POST(ama.request('/api/account/plants', { method: 'POST', body: { name: 'x', input: bad } }));
  assert.equal(res.status, 400);
});
await check('someone else cannot see, rename or delete it', async () => {
  const kofi = new Browser();
  await kofi.signUp('Kofi');
  assert.equal((await plantRoute.GET(kofi.request(`/api/account/plants/${plantId}`), params(plantId))).status, 404);
  assert.equal(
    (await plantRoute.PATCH(kofi.request(`/api/account/plants/${plantId}`, { method: 'PATCH', body: { name: 'mine' } }), params(plantId)))
      .status,
    404,
  );
  assert.equal(
    (await plantRoute.DELETE(kofi.request(`/api/account/plants/${plantId}`, { method: 'DELETE' }), params(plantId))).status,
    404,
  );
  const list = (await (await plantsRoute.GET(kofi.request('/api/account/plants'))).json()) as { plants: unknown[] };
  assert.equal(list.plants.length, 0);
  assert.equal((await plantRoute.GET(kofi.request('/api/account/plants/not-a-uuid'), params('not-a-uuid'))).status, 404);
});
await check(`at most ${MAX_SAVED_PLANTS} plants, even when saved all at once`, async () => {
  const saves = Array.from({ length: MAX_SAVED_PLANTS + 10 }, (_, i) =>
    plantsRoute.POST(ama.request('/api/account/plants', { method: 'POST', body: { name: `p${i}`, input: BASELINE_PLANT_INPUT } })),
  );
  const codes = (await Promise.all(saves)).map((r) => r.status);
  const n = await admin.query('select count(*)::int as n from px_saved_plant where user_id = $1', [amaId]);
  assert.equal(n.rows[0].n, MAX_SAVED_PLANTS);
  assert.equal(codes.filter((c) => c === 201).length, MAX_SAVED_PLANTS - 1);
  assert.equal(codes.filter((c) => c === 409).length, 11);
});
await check('delete a plant', async () => {
  const res = await plantRoute.DELETE(ama.request(`/api/account/plants/${plantId}`, { method: 'DELETE' }), params(plantId));
  assert.equal(res.status, 200);
  assert.equal((await plantRoute.GET(ama.request(`/api/account/plants/${plantId}`), params(plantId))).status, 404);
});

console.log('\nLiving plant and shift of the day');
const { buildLivingSave } = await import('../src/lib/plant/living');
const { createTankSim } = await import('../src/lib/plant/tanks');
const { replayShift, shiftForDay, utcDayKey } = await import('../src/lib/plant/shift');
const livingAt = (savedAtMs: number, setPointC: number) => ({
  ...buildLivingSave({
    nowMs: savedAtMs,
    clock: { clockEpochMs: savedAtMs, tzOffsetMin: 0, held: {} },
    input: BASELINE_PLANT_INPUT,
    cooler: { setPointC, cwAvailable: true },
    sim: createTankSim(),
  }),
});
await check('the living plant: the copy written last wins, from either device', async () => {
  const now = Date.now();
  const phone = await livingRoute.PUT(ama.request('/api/account/living', { method: 'PUT', body: { plant: livingAt(now - 60_000, 41) } }));
  assert.equal(phone.status, 200);
  const laptop = await livingRoute.PUT(ama.request('/api/account/living', { method: 'PUT', body: { plant: livingAt(now - 30_000, 42) } }));
  assert.equal(((await laptop.json()) as { plant: { cooler: { setPointC: number } } }).plant.cooler.setPointC, 42);
  // An old tab closing late does not wind the plant back.
  const stale = await livingRoute.PUT(ama.request('/api/account/living', { method: 'PUT', body: { plant: livingAt(now - 120_000, 43) } }));
  assert.equal(((await stale.json()) as { plant: { cooler: { setPointC: number } } }).plant.cooler.setPointC, 42);
  const got = (await (await livingRoute.GET(ama.request('/api/account/living'))).json()) as { plant: { cooler: { setPointC: number } } };
  assert.equal(got.plant.cooler.setPointC, 42);
});
await check('a device clock running fast cannot lock its copy in', async () => {
  const future = Date.now() + 365 * 86_400_000;
  const res = await livingRoute.PUT(ama.request('/api/account/living', { method: 'PUT', body: { plant: livingAt(future, 44) } }));
  const kept = ((await res.json()) as { plant: { savedAtMs: number } }).plant;
  assert.ok(kept.savedAtMs <= Date.now(), 'saved time clamped to now');
  const later = await livingRoute.PUT(ama.request('/api/account/living', { method: 'PUT', body: { plant: livingAt(Date.now() + 5, 45) } }));
  assert.equal(((await later.json()) as { plant: { cooler: { setPointC: number } } }).plant.cooler.setPointC, 45);
});
await check('a broken living plant is refused, and nobody else sees it', async () => {
  const bad = livingAt(Date.now(), 40) as unknown as { sim: { tanks: { t100: { levelPct: number } } } };
  bad.sim.tanks.t100.levelPct = 400;
  assert.equal((await livingRoute.PUT(ama.request('/api/account/living', { method: 'PUT', body: { plant: bad } }))).status, 400);
  const esi = new Browser();
  await esi.signUp('Esi');
  const theirs = (await (await livingRoute.GET(esi.request('/api/account/living'))).json()) as { plant: unknown };
  assert.equal(theirs.plant, null);
  assert.equal((await livingRoute.GET(new Browser().request('/api/account/living'))).status, 401);
});
await check('a shift is scored by the server from its actions, and the best one is kept', async () => {
  const day = utcDayKey(Date.now());
  const scenario = shiftForDay(day);
  const actions = [{ tick: 40, kind: 'ack' as const }];
  const expected = replayShift(scenario, actions)!.score;
  const res = await shiftRoute.PUT(
    ama.request('/api/account/shift', { method: 'PUT', body: { day, shiftId: scenario.id, actions, score: 100 } }),
  );
  assert.equal(res.status, 200);
  const body = (await res.json()) as { score: number; best: number; operators: number };
  assert.equal(body.score, expected, 'the score sent by the browser is ignored');
  assert.equal(body.best, expected);
  assert.equal(body.operators, 1);
  const worse = await shiftRoute.PUT(
    ama.request('/api/account/shift', { method: 'PUT', body: { day, shiftId: scenario.id, actions: [] } }),
  );
  const w = (await worse.json()) as { score: number; best: number };
  assert.ok(w.score <= expected);
  assert.equal(w.best, expected, 'a worse run does not replace the best');
});
await check('ranking counts everyone on the same shift', async () => {
  const day = utcDayKey(Date.now());
  const scenario = shiftForDay(day);
  const yaw = new Browser();
  await yaw.signUp('Yaw');
  const res = await shiftRoute.PUT(yaw.request('/api/account/shift', { method: 'PUT', body: { day, shiftId: scenario.id, actions: [] } }));
  const r = (await res.json()) as { operators: number; beatPct: number | null };
  assert.equal(r.operators, 2);
  assert.equal(typeof r.beatPct, 'number');
  const mine = (await (await shiftRoute.GET(ama.request(`/api/account/shift?day=${day}`))).json()) as { beatPct: number };
  assert.ok(mine.beatPct >= 0 && mine.beatPct <= 100);
});
await check('closed days, wrong shifts and shuffled actions are refused', async () => {
  const day = utcDayKey(Date.now());
  const scenario = shiftForDay(day);
  const old = '2020-01-01';
  assert.equal(
    (await shiftRoute.PUT(ama.request('/api/account/shift', { method: 'PUT', body: { day: old, shiftId: shiftForDay(old).id, actions: [] } }))).status,
    409,
  );
  const other = ['lic100_manual', 'storage_switch'].find((id) => id !== scenario.id)!;
  assert.equal(
    (await shiftRoute.PUT(ama.request('/api/account/shift', { method: 'PUT', body: { day, shiftId: other, actions: [] } }))).status,
    409,
  );
  const shuffled = [
    { tick: 50, kind: 'ack' },
    { tick: 10, kind: 'ack' },
  ];
  assert.equal(
    (await shiftRoute.PUT(ama.request('/api/account/shift', { method: 'PUT', body: { day, shiftId: scenario.id, actions: shuffled } }))).status,
    400,
  );
});

console.log('\nExport and delete');
await check('export holds the person\'s data and none of the sign-in secrets', async () => {
  const res = await exportRoute.GET(ama.request('/api/account/export'));
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-disposition') ?? '', /attachment; filename="processx-my-data-/);
  const text = await res.text();
  const data = JSON.parse(text) as {
    user: { email: unknown };
    savedPlants: unknown[];
    activeDays: string[];
    livingPlant: unknown;
    shiftScores: unknown[];
    dailyPredict: unknown[];
    weeklyLoop: { playedDays: Array<{ source: string }> };
  };
  assert.ok(Array.isArray(data.dailyPredict), 'the daily predict results are in the export');
  assert.ok(data.weeklyLoop.playedDays.some((d) => d.source === 'shift'), 'the scored shift counted as a played day');
  assert.ok(data.livingPlant, 'the living plant is in the export');
  assert.equal(data.shiftScores.length, 1);
  assert.equal(data.user.email, null);
  assert.equal(data.savedPlants.length, MAX_SAVED_PLANTS - 1);
  assert.equal(data.activeDays.length, 1);
  const secrets = await admin.query(
    `select s.token, p."publicKey" from session s, passkey p where s."userId" = $1 and p."userId" = $1`,
    [amaId],
  );
  for (const row of secrets.rows) {
    assert.ok(!text.includes(row.token), 'session token leaked');
    assert.ok(!text.includes(row.publicKey), 'passkey key leaked');
  }
  assert.ok(!/accessToken|refreshToken|idToken|password/.test(text));
});
await check('delete needs the typed confirmation', async () => {
  const res = await accountRoute.DELETE(ama.request('/api/account', { method: 'DELETE', body: { confirm: 'yes' } }));
  assert.equal(res.status, 400);
});
await check('deleting the account removes every row and signs the browser out', async () => {
  const res = await accountRoute.DELETE(ama.request('/api/account', { method: 'DELETE', body: { confirm: 'DELETE' } }));
  assert.equal(res.status, 200);
  assert.ok(res.headers.getSetCookie().some((c) => c.startsWith('px.session_token=') && /max-age=0/i.test(c)));
  for (const [table, col] of [
    ['"user"', 'id'],
    ['session', '"userId"'],
    ['account', '"userId"'],
    ['passkey', '"userId"'],
    ['px_progress', 'user_id'],
    ['px_saved_plant', 'user_id'],
    ['px_active_day', 'user_id'],
    ['px_living_plant', 'user_id'],
    ['px_shift_score', 'user_id'],
    ['px_predict_result', 'user_id'],
    ['px_played_day', 'user_id'],
    ['px_week_goal', 'user_id'],
    ['px_week_settings', 'user_id'],
    ['px_push_sub', 'user_id'],
    ['px_push_log', 'user_id'],
    ['px_report_send', 'user_id'],
    ['px_feedback', 'user_id'],
  ]) {
    const r = await admin.query(`select count(*)::int as n from ${table} where ${col} = $1`, [amaId]);
    assert.equal(r.rows[0].n, 0, `${table} still has rows`);
  }
  // Everyone else's account is untouched.
  assert.equal((await admin.query('select count(*)::int as n from "user"')).rows[0].n, 3);
});
await check('the deleted passkey can no longer sign in', async () => {
  const res = await new Browser().signIn(amaKey);
  assert.notEqual(res.status, 200);
});

console.log('\nEmailed sign-in links (magic link)');
{
  const { captureEmailsForTests } = await import('../src/lib/server/mailer');
  const outbox: { to: string; text: string }[] = [];
  process.env.GMAIL_USER = 'sender@example.com';
  process.env.GMAIL_APP_PASSWORD = 'test-app-password';
  captureEmailsForTests(outbox as never);
  resetAuthForTests();

  const linkIn = (text: string): string => {
    const m = /https?:\/\/\S+\/api\/auth\/magic-link\/verify\?\S+/.exec(text);
    assert.ok(m, `no sign-in link in: ${text}`);
    return m[0];
  };
  const visit = async (b: Browser, url: string) => {
    const u = new URL(url);
    return b.auth(u.pathname.replace('/api/auth', '') + u.search);
  };
  const ask = (b: Browser, email: string) =>
    b.auth('/sign-in/magic-link', {
      method: 'POST',
      body: { email, callbackURL: '/plant?px_auth=1', errorCallbackURL: '/plant?px_auth_error=1' },
    });

  let efuaId = '';
  let firstLink = '';
  await check('a new address gets one email, and its link makes a verified account named from it', async () => {
    const b = new Browser();
    const res = await ask(b, 'Efua.Owusu@example.com');
    assert.equal(res.status, 200, await res.clone().text());
    assert.equal(outbox.length, 1);
    assert.equal(outbox[0].to.toLowerCase(), 'efua.owusu@example.com');
    firstLink = linkIn(outbox[0].text);
    const back = await visit(b, firstLink);
    assert.equal(back.status, 302);
    assert.match(back.headers.get('location') ?? '', /\/plant\?px_auth=1/);
    const me = await accountRoute.GET(b.request('/api/account'));
    assert.equal(me.status, 200);
    const body = (await me.json()) as { user: { name: string; email: string | null } };
    assert.equal(body.user.name, 'Efua Owusu');
    assert.equal(body.user.email, 'efua.owusu@example.com');
    const row = await admin.query('select id, "emailVerified" from "user" where email = $1', ['efua.owusu@example.com']);
    assert.equal(row.rows[0].emailVerified, true);
    efuaId = row.rows[0].id;
  });
  await check('a link works once', async () => {
    const b = new Browser();
    const again = await visit(b, firstLink);
    assert.equal(again.status, 302);
    assert.match(again.headers.get('location') ?? '', /px_auth_error=1/);
    assert.equal((await accountRoute.GET(b.request('/api/account'))).status, 401);
  });
  await check('only a hash of the token is stored', async () => {
    await ask(new Browser(), 'efua.owusu@example.com');
    const token = new URL(linkIn(outbox.at(-1)!.text)).searchParams.get('token')!;
    const rows = await admin.query('select identifier, value from verification');
    assert.ok(rows.rows.length >= 1);
    for (const r of rows.rows) {
      assert.ok(!String(r.identifier).includes(token) && !String(r.value).includes(token));
    }
  });
  await check('an expired link goes back to the page with a notice, and signs nobody in', async () => {
    const link = linkIn(outbox.at(-1)!.text);
    await admin.query(`update verification set "expiresAt" = now() - interval '1 minute'`);
    const b = new Browser();
    const res = await visit(b, link);
    assert.equal(res.status, 302);
    assert.match(res.headers.get('location') ?? '', /px_auth_error=1/);
    assert.equal((await accountRoute.GET(b.request('/api/account'))).status, 401);
  });
  await check('a second link to the same address opens the same account', async () => {
    const users = (await admin.query('select count(*)::int as n from "user"')).rows[0].n;
    const b = new Browser();
    await ask(b, 'efua.owusu@example.com');
    await visit(b, linkIn(outbox.at(-1)!.text));
    const me = (await (await accountRoute.GET(b.request('/api/account'))).json()) as { user: { email: string } };
    assert.equal(me.user.email, 'efua.owusu@example.com');
    assert.equal((await admin.query('select count(*)::int as n from "user"')).rows[0].n, users);
    const same = await admin.query('select id from "user" where email = $1', ['efua.owusu@example.com']);
    assert.equal(same.rows[0].id, efuaId);
  });
  await check('a passkey placeholder address is refused and nothing is sent', async () => {
    const before = outbox.length;
    const res = await ask(new Browser(), 'someone@passkey.processx.invalid');
    assert.equal(res.status, 400);
    assert.equal(outbox.length, before);
  });
  await check('one address gets at most 3 sign-in emails an hour, counted in the database', async () => {
    const before = outbox.length;
    const statuses: number[] = [];
    for (let i = 0; i < 5; i += 1) statuses.push((await ask(new Browser(), 'flood.target@example.com')).status);
    assert.deepEqual(statuses, [200, 200, 200, 429, 429]);
    assert.equal(outbox.length, before + 3);
    assert.equal((await ask(new Browser(), 'someone.else@example.com')).status, 200, 'other addresses unaffected');
    const keys = await admin.query(`select key from "rateLimit" where key like 'magic:%'`);
    assert.ok(keys.rows.every((r) => !String(r.key).includes('@')), 'addresses are stored only as hashes');
  });
  await check('with no email sender set up, asking for a link says so and sends nothing', async () => {
    delete process.env.GMAIL_USER;
    delete process.env.GMAIL_APP_PASSWORD;
    resetAuthForTests();
    const before = outbox.length;
    const res = await ask(new Browser(), 'nobody@example.com');
    assert.equal(res.status, 503);
    assert.equal(outbox.length, before);
  });
  captureEmailsForTests(null);
  resetAuthForTests();
}

console.log('\nAbuse limits');
await check('passkey endpoints are rate-limited per address, shared through the database', async () => {
  process.env.AUTH_RATE_LIMIT = '1';
  resetAuthForTests();
  const statuses: number[] = [];
  for (let i = 0; i < 25; i += 1) {
    const req = new Request(`${ORIGIN}/api/auth/passkey/generate-authenticate-options`, {
      headers: { 'x-forwarded-for': '203.0.113.7' },
    });
    statuses.push((await authRoute.GET(req)).status);
  }
  assert.equal(statuses.filter((s) => s === 200).length, 20, statuses.join(','));
  assert.equal(statuses.filter((s) => s === 429).length, 5);
  const other = new Request(`${ORIGIN}/api/auth/passkey/generate-authenticate-options`, {
    headers: { 'x-forwarded-for': '203.0.113.8' },
  });
  assert.equal((await authRoute.GET(other)).status, 200, 'another address is not affected');
  const rows = await admin.query('select count(*)::int as n from "rateLimit"');
  assert.ok(rows.rows[0].n >= 1);
  delete process.env.AUTH_RATE_LIMIT;
  resetAuthForTests();
});

await admin.end();
await closePool();
console.log(`\n${passed} account checks passed.`);
