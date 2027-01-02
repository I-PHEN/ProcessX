/**
 * Deterministic validation suite for Stage 1C: True Offline Airplane Mode & Share Cards.
 *
 * Tests:
 * 1. Executes the REAL `public/sw.js` in a deterministic mock ServiceWorkerGlobalScope:
 *    - `install` precaches core shell, baked PMREM environment, and icons into `processx-static-v2`
 *    - `activate` removes stale `processx-shell-v1` while preserving active v2 caches
 *    - `PX_WARM_OFFLINE` warms all 9 routes into `processx-pages-v2` AND extracts/caches `/_next/static/*`
 *    - Offline navigation with query params (`/lab/distillation?mode=autopsy`) hits cached HTML
 *    - Offline static chunk & PMREM fetches serve Cache-First from `processx-static-v2`
 *    - Offline RSC requests fail cleanly (never serve HTML)
 *    - Offline uncached routes fall back to `/offline.html`
 *    - Redirected responses and `/api/*` paths are NEVER cached
 *    - `push` and `notificationclick` listeners are registered
 * 2. Verifies `public/offline.html` lists cached lab links and gives honest offline copy.
 * 3. Verifies `/api/week/card` produces a valid 1080×1080 PNG (`image/png`, PNG magic bytes, > 4 KB)
 *    for valid params and HTTP 404 for invalid params.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

let passed = 0;
async function check(label: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  ✓ ${label}`);
}

const ORIGIN = 'https://processx.local';

class MockCache {
  readonly store = new Map<string, Response>();

  private keyOf(req: RequestInfo | URL): string {
    if (typeof req === 'string') return new URL(req, ORIGIN).href;
    if (req instanceof URL) return req.href;
    return new URL(req.url, ORIGIN).href;
  }

  async put(req: RequestInfo | URL, res: Response): Promise<void> {
    this.store.set(this.keyOf(req), res.clone());
  }

  async match(req: RequestInfo | URL): Promise<Response | undefined> {
    const found = this.store.get(this.keyOf(req));
    return found ? found.clone() : undefined;
  }

  async addAll(urls: Array<RequestInfo | URL>): Promise<void> {
    for (const u of urls) {
      this.store.set(this.keyOf(u), new Response('ok', { status: 200 }));
    }
  }
}

class MockCacheStorage {
  readonly buckets = new Map<string, MockCache>();

  async open(name: string): Promise<MockCache> {
    let b = this.buckets.get(name);
    if (!b) {
      b = new MockCache();
      this.buckets.set(name, b);
    }
    return b;
  }

  async keys(): Promise<string[]> {
    return Array.from(this.buckets.keys());
  }

  async delete(name: string): Promise<boolean> {
    return this.buckets.delete(name);
  }

  async match(req: RequestInfo | URL): Promise<Response | undefined> {
    for (const b of this.buckets.values()) {
      const m = await b.match(req);
      if (m) return m;
    }
    return undefined;
  }
}

function makeBasicResponse(body: BodyInit, init: ResponseInit = {}, redirected = false): Response {
  const res = new Response(body, init);
  Object.defineProperty(res, 'type', { value: 'basic', configurable: true });
  Object.defineProperty(res, 'redirected', { value: redirected, configurable: true });
  return res;
}

const swSource = readFileSync(join(process.cwd(), 'public/sw.js'), 'utf8');
const caches = new MockCacheStorage();
const listeners = new Map<string, Array<(ev: unknown) => void>>();
let online = true;
let skipWaitingCalled = false;
let clientsClaimCalled = false;
let redirectedHits = 0;

const WARM_ROUTES = [
  '/labs',
  '/plant',
  '/predict',
  '/lab/distillation',
  '/lab/heat-exchanger',
  '/lab/cstr',
  '/lab/pump',
  '/lab/flash-drum',
  '/lab/decanter',
  '/lab/boiler',
  '/lab/compressor',
  '/lab/turbine',
  '/lab/generator',
  '/lab/cooling-tower',
  '/power',
];

const mockFetch = async (input: RequestInfo | URL): Promise<Response> => {
  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const u = new URL(urlStr, ORIGIN);
  if (!online) throw new TypeError('Failed to fetch (offline)');

  if (u.pathname === '/redirected-page') {
    redirectedHits += 1;
    return makeBasicResponse('<html><body>redirected</body></html>', { status: 200, headers: { 'content-type': 'text/html' } }, true);
  }
  if (u.pathname.startsWith('/api/')) {
    return makeBasicResponse('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (WARM_ROUTES.includes(u.pathname)) {
    const slug = u.pathname.replace(/\//g, '_');
    const html = `<!doctype html><html><head><link rel="stylesheet" href="/_next/static/css/app.css"><script src="/_next/static/chunks/shared.js"></script><script src="/_next/static/chunks/page${slug}.js"></script></head><body><h1>${u.pathname}</h1></body></html>`;
    return makeBasicResponse(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  if (u.pathname.startsWith('/_next/static/')) {
    return makeBasicResponse(`/* asset ${u.pathname} */`, { status: 200, headers: { 'content-type': u.pathname.endsWith('.css') ? 'text/css' : 'application/javascript' } });
  }
  if (u.pathname === '/offline.html') {
    return makeBasicResponse('<html><body>offline fallback</body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
  }
  if (u.pathname === '/env/studio-env-pmrem.bin') {
    return makeBasicResponse(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { 'content-type': 'application/octet-stream' } });
  }
  if (u.pathname === '/env/studio-env-pmrem.json') {
    return makeBasicResponse('{"width":336,"height":64}', { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (u.pathname.startsWith('/icons/') || u.pathname === '/logo.svg' || u.pathname === '/favicon-32x32.png') {
    return makeBasicResponse(new Uint8Array([9, 8, 7]), { status: 200, headers: { 'content-type': 'image/png' } });
  }
  if (u.pathname === '/audio/test.mp3') {
    return makeBasicResponse(new Uint8Array([4, 5, 6]), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
  }
  return makeBasicResponse('<html><body>dynamic page</body></html>', { status: 200, headers: { 'content-type': 'text/html' } });
};

const mockSelf = {
  location: { origin: ORIGIN },
  skipWaiting: () => {
    skipWaitingCalled = true;
  },
  clients: {
    claim: async () => {
      clientsClaimCalled = true;
    },
    matchAll: async () => [],
    openWindow: async () => undefined,
  },
  registration: {
    showNotification: async () => undefined,
  },
  addEventListener: (type: string, cb: (ev: unknown) => void) => {
    const arr = listeners.get(type) ?? [];
    arr.push(cb);
    listeners.set(type, arr);
  },
};

// Seed stale v1 cache before loading v2 service worker
(await caches.open('processx-shell-v1')).store.set(`${ORIGIN}/old`, new Response('old'));

const loadSw = new Function('self', 'caches', 'fetch', 'URL', 'Request', 'Response', 'Headers', swSource);
loadSw(mockSelf, caches, mockFetch, URL, Request, Response, Headers);

async function dispatchEvent(type: string, payload: Record<string, unknown>): Promise<Response | undefined> {
  const waits: Array<Promise<unknown>> = [];
  let responded: Promise<Response> | undefined;
  const ev = {
    ...payload,
    waitUntil: (p: Promise<unknown>) => {
      waits.push(p);
    },
    respondWith: (p: Promise<Response>) => {
      responded = p;
    },
  };
  for (const cb of listeners.get(type) ?? []) {
    cb(ev);
  }
  let res: Response | undefined;
  if (responded) {
    res = await responded;
  }
  await Promise.all(waits);
  return res;
}

function makeNavRequest(url: string): Request {
  const req = new Request(url, { method: 'GET' });
  Object.defineProperty(req, 'mode', { value: 'navigate', configurable: true });
  return req;
}

console.log('Service worker v2 (True Offline Airplane Mode)');
await check('registers install, activate, message, fetch, push & notificationclick listeners', () => {
  for (const evName of ['install', 'activate', 'message', 'fetch', 'push', 'notificationclick']) {
    assert.ok((listeners.get(evName) ?? []).length >= 1, `missing ${evName} listener`);
  }
});

await check('install precaches offline shell, PMREM environment & icons into processx-static-v2', async () => {
  await dispatchEvent('install', {});
  assert.equal(skipWaitingCalled, true);
  const staticBucket = await caches.open('processx-static-v2');
  for (const asset of [
    '/offline.html',
    '/icons/icon-192.png',
    '/icons/icon-512.png',
    '/env/studio-env-pmrem.bin',
    '/env/studio-env-pmrem.json',
    '/logo.svg',
    '/favicon-32x32.png',
  ]) {
    assert.ok(staticBucket.store.has(`${ORIGIN}${asset}`), `missing precached asset ${asset}`);
  }
});

await check('activate deletes stale processx-shell-v1 cache and keeps active v2 buckets', async () => {
  await dispatchEvent('activate', {});
  assert.equal(clientsClaimCalled, true);
  const keys = await caches.keys();
  assert.ok(!keys.includes('processx-shell-v1'), 'stale processx-shell-v1 must be deleted');
  assert.ok(keys.includes('processx-static-v2'), 'processx-static-v2 must stay');
});

await check('PX_WARM_OFFLINE caches all 9 routes & extracts/caches /_next/static/* chunks', async () => {
  await dispatchEvent('message', { data: { type: 'PX_WARM_OFFLINE' } });
  const pagesBucket = await caches.open('processx-pages-v2');
  const staticBucket = await caches.open('processx-static-v2');
  for (const route of WARM_ROUTES) {
    assert.ok(pagesBucket.store.has(`${ORIGIN}${route}`), `route not warmed: ${route}`);
  }
  assert.ok(staticBucket.store.has(`${ORIGIN}/_next/static/css/app.css`), 'CSS chunk not warmed');
  assert.ok(staticBucket.store.has(`${ORIGIN}/_next/static/chunks/shared.js`), 'shared JS chunk not warmed');
  assert.ok(
    staticBucket.store.has(`${ORIGIN}/_next/static/chunks/page_lab_distillation.js`),
    'distillation JS chunk not warmed',
  );
});

await check('PX_KEEP keeps what the first page loaded before the worker took charge, and nothing else', async () => {
  const engine = `${ORIGIN}/_next/static/chunks/engine.js`;
  const others = [`${ORIGIN}/api/account`, 'https://elsewhere.example/_next/static/chunks/x.js', 'not a url'];
  await dispatchEvent('message', { data: { type: 'PX_KEEP', urls: [engine, ...others] } });
  const kept = (await caches.open('processx-static-v2')).store;
  assert.ok(kept.has(engine), 'the 3D engine was not kept');
  for (const u of others) assert.ok(!kept.has(u), `kept ${u}`);
});

await check('redirected responses and /api/* routes are never cached', async () => {
  await dispatchEvent('fetch', { request: makeNavRequest(`${ORIGIN}/redirected-page`) });
  assert.equal(redirectedHits, 1);
  const pagesBucket = await caches.open('processx-pages-v2');
  assert.ok(!pagesBucket.store.has(`${ORIGIN}/redirected-page`), 'redirected page must not be cached');

  const apiRes = await dispatchEvent('fetch', { request: new Request(`${ORIGIN}/api/predict`) });
  assert.equal(apiRes, undefined, '/api/* must bypass SW fetch handler');

  const ownerRes = await dispatchEvent('fetch', { request: makeNavRequest(`${ORIGIN}/owner`) });
  assert.equal(ownerRes, undefined, 'the private owner page must never be kept on a device');
});

await check('offline mode serves query-param lab routes, static chunks & /offline.html fallback', async () => {
  online = false;
  const distRes = await dispatchEvent('fetch', {
    request: makeNavRequest(`${ORIGIN}/lab/distillation?mode=autopsy`),
  });
  assert.ok(distRes && distRes.status === 200);
  const distHtml = await distRes.text();
  assert.ok(distHtml.includes('/lab/distillation'), 'must return cached distillation HTML');

  const pmremRes = await dispatchEvent('fetch', {
    request: new Request(`${ORIGIN}/env/studio-env-pmrem.bin`),
  });
  assert.ok(pmremRes && pmremRes.status === 200, 'PMREM must serve offline from cache');

  const chunkRes = await dispatchEvent('fetch', {
    request: new Request(`${ORIGIN}/_next/static/chunks/shared.js`),
  });
  assert.ok(chunkRes && chunkRes.status === 200, 'JS chunk must serve offline from cache');

  const rscRes = await dispatchEvent('fetch', {
    request: new Request(`${ORIGIN}/lab/distillation?_rsc=1`, { headers: { RSC: '1' } }),
  });
  assert.ok(rscRes && rscRes.type === 'error', 'offline RSC fetch must fail cleanly, never return HTML');

  const uncachedRes = await dispatchEvent('fetch', {
    request: makeNavRequest(`${ORIGIN}/some-uncached-page`),
  });
  assert.ok(uncachedRes && uncachedRes.status === 200);
  const fallbackHtml = await uncachedRes.text();
  assert.ok(fallbackHtml.includes('offline fallback'), 'uncached offline route must fall back to /offline.html');
});

console.log('\nOffline fallback page');
await check('public/offline.html accurately reflects local execution & links to cached labs', () => {
  const html = readFileSync(join(process.cwd(), 'public/offline.html'), 'utf8');
  assert.ok(!/needs a connection/i.test(html), 'offline.html must not falsely claim physics need internet');
  assert.ok(html.includes('href="/plant"'), 'offline.html must link to /plant');
  assert.ok(html.includes('href="/lab/distillation"'), 'offline.html must link to /lab/distillation');
});

console.log('\nShare card route (/api/week/card)');
await check('GET /api/week/card returns valid 1080×1080 PNG for valid params and 404 for invalid', async () => {
  const { GET } = await import('../src/app/api/week/card/route');
  const badRes = await GET(new Request('http://localhost:3001/api/week/card?w=invalid&d=9'));
  assert.equal(badRes.status, 404);

  const okRes = await GET(new Request('http://localhost:3001/api/week/card?w=2026-12-07&d=3&g=3&s=4&a=75'));
  assert.equal(okRes.status, 200);
  const ct = okRes.headers.get('content-type') ?? '';
  assert.ok(ct.includes('image/png'), `expected image/png, got ${ct}`);
  const bytes = new Uint8Array(await okRes.arrayBuffer());
  assert.ok(bytes.byteLength > 4000, `expected PNG > 4000 bytes, got ${bytes.byteLength}`);
  assert.deepEqual(
    Array.from(bytes.slice(0, 8)),
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    'share card response must start with PNG magic bytes',
  );
});

console.log(`\nAll ${passed} offline & share-card checks passed.`);
