/*
 * ProcessX service worker (v2 — True Offline Airplane Mode).
 *
 * Strategy:
 * - Static immutable assets (/_next/static/*, /env/*, /icons/*, logos): Cache-First in STATIC_CACHE.
 * - On-demand media (/audio/*, /hero/*.webp): Network-First with MEDIA_CACHE fallback.
 * - HTML navigations: Network-First (never serves stale deploys while online), stored in PAGES_CACHE
 *   keyed by origin + pathname so query params (?mode=autopsy) hit offline cleanly.
 * - App Router RSC requests (RSC: 1 / _rsc): never served HTML; fail cleanly offline so Next.js
 *   falls back to a full navigation served from PAGES_CACHE.
 * - /api/*, non-GET, cross-origin, Range requests, and redirected responses are never cached.
 * - Push & notificationclick listeners remain intact.
 */
const STATIC_CACHE = 'processx-static-v2';
const PAGES_CACHE = 'processx-pages-v2';
const MEDIA_CACHE = 'processx-media-v2';
const ACTIVE_CACHES = [STATIC_CACHE, PAGES_CACHE, MEDIA_CACHE];

const OFFLINE_URL = '/offline.html';
const CORE_ASSETS = [
  OFFLINE_URL,
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/env/studio-env-pmrem.bin',
  '/env/studio-env-pmrem.json',
  '/logo.svg',
  '/favicon-32x32.png',
];

const WARM_ROUTES = [
  '/labs',
  '/plant',
  '/power',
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
];

const STATIC_URL_RE = /\/_next\/static\/(?:chunks|css|media)\/[^"'\s<>\\)]+/g;

function isCacheableBasicResponse(res) {
  return Boolean(res && res.ok && res.type === 'basic' && !res.redirected);
}

function isImmutableStaticPath(pathname) {
  return (
    pathname.startsWith('/_next/static/') ||
    pathname.startsWith('/env/') ||
    pathname.startsWith('/icons/') ||
    pathname === '/logo.svg' ||
    pathname === '/favicon-32x32.png' ||
    pathname === '/apple-touch-icon.png' ||
    pathname === OFFLINE_URL
  );
}

function isMediaPath(pathname) {
  return pathname.startsWith('/audio/') || (pathname.startsWith('/hero/') && pathname.endsWith('.webp'));
}

function extractStaticAssetUrls(html, origin) {
  const seen = new Set();
  if (typeof html !== 'string' || !html) return [];
  const matches = html.match(STATIC_URL_RE) || [];
  for (const m of matches) {
    try {
      const u = new URL(m, origin);
      if (u.origin === origin) seen.add(u.href);
    } catch {
      // ignore malformed URL fragments
    }
  }
  return Array.from(seen);
}

async function runWithConcurrency(items, limit, worker) {
  const list = Array.from(items);
  let cursor = 0;
  const count = Math.min(limit, list.length);
  const runners = Array.from({ length: count }, async () => {
    while (cursor < list.length) {
      const item = list[cursor++];
      await worker(item);
    }
  });
  await Promise.all(runners);
}

async function warmStaticAssets(urls) {
  if (!urls || urls.length === 0) return;
  const cache = await caches.open(STATIC_CACHE);
  const missing = [];
  for (const url of urls) {
    const existing = await cache.match(url);
    if (!existing) missing.push(url);
  }
  await runWithConcurrency(missing, 2, async (url) => {
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      if (isCacheableBasicResponse(res)) {
        await cache.put(url, res.clone());
      }
    } catch {
      // best-effort background warming
    }
  });
}

async function warmOfflineRoutes() {
  const origin = self.location.origin;
  const pagesCache = await caches.open(PAGES_CACHE);
  const staticUrls = new Set();

  await runWithConcurrency(WARM_ROUTES, 2, async (route) => {
    const pageUrl = `${origin}${route}`;
    try {
      const res = await fetch(pageUrl, { credentials: 'same-origin', cache: 'no-cache' });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!isCacheableBasicResponse(res) || !ct.includes('text/html')) return;
      const html = await res.clone().text();
      await pagesCache.put(new Request(pageUrl), res);
      for (const assetUrl of extractStaticAssetUrls(html, origin)) {
        staticUrls.add(assetUrl);
      }
    } catch {
      // best-effort background warming
    }
  });

  if (staticUrls.size > 0) {
    await warmStaticAssets(Array.from(staticUrls));
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then(async (cache) => {
      await Promise.allSettled(
        CORE_ASSETS.map(async (asset) => {
          const res = await fetch(asset, { credentials: 'same-origin', cache: 'no-cache' });
          if (isCacheableBasicResponse(res)) {
            await cache.put(asset, res);
          }
        }),
      );
    }),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith('processx-') && !ACTIVE_CACHES.includes(k))
          .map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'PX_WARM_OFFLINE') {
    event.waitUntil(warmOfflineRoutes());
  }
  // What the page loaded before this worker took charge of it: on a first visit that includes the 3D engine, which no
  // page names. Only our own hashed files are kept, whatever is asked.
  if (event.data && event.data.type === 'PX_KEEP' && Array.isArray(event.data.urls)) {
    const mine = event.data.urls.slice(0, 200).filter((u) => {
      try {
        const url = new URL(u);
        return url.origin === self.location.origin && url.pathname.startsWith('/_next/static/');
      } catch {
        return false;
      }
    });
    event.waitUntil(warmStaticAssets(mine));
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  // The owner's page is private: never keep a copy on the device.
  if (/^\/owner(\/|$)/.test(url.pathname)) return;

  // App Router RSC fetches: never return cached HTML; fail cleanly so Next.js falls back to document nav
  if (req.headers.get('RSC') === '1' || url.searchParams.has('_rsc')) {
    event.respondWith(fetch(req).catch(() => Response.error()));
    return;
  }

  // Immutable hashed assets, baked PMREM environment, icons & logos: Cache-First
  if (isImmutableStaticPath(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (isCacheableBasicResponse(res)) {
          await cache.put(req, res.clone());
        }
        return res;
      }),
    );
    return;
  }

  // On-demand audio & WebP hero posters: Network-First with MEDIA_CACHE fallback
  if (isMediaPath(url.pathname)) {
    event.respondWith(
      caches.open(MEDIA_CACHE).then(async (cache) => {
        try {
          const res = await fetch(req);
          if (isCacheableBasicResponse(res)) {
            await cache.put(req, res.clone());
          }
          return res;
        } catch {
          return (await cache.match(req)) ?? Response.error();
        }
      }),
    );
    return;
  }

  // Document navigations: Network-First, stored under origin + pathname for offline Airplane Mode
  if (req.mode === 'navigate') {
    const pageKey = `${url.origin}${url.pathname}`;
    event.respondWith(
      (async () => {
        const pagesCache = await caches.open(PAGES_CACHE);
        try {
          const res = await fetch(req);
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (isCacheableBasicResponse(res) && ct.includes('text/html')) {
            const cloneForCache = res.clone();
            const cloneForParse = res.clone();
            await pagesCache.put(new Request(pageKey), cloneForCache);
            event.waitUntil(
              cloneForParse
                .text()
                .then((html) => warmStaticAssets(extractStaticAssetUrls(html, url.origin)))
                .catch(() => undefined),
            );
          }
          return res;
        } catch {
          const byPath = await pagesCache.match(pageKey);
          if (byPath) return byPath;
          const byReq = await caches.match(req);
          if (byReq) return byReq;
          const staticCache = await caches.open(STATIC_CACHE);
          return (await staticCache.match(OFFLINE_URL)) ?? Response.error();
        }
      })(),
    );
  }
});

// Notifications (sent by the daily job): only "streak at risk" and "alarm on your plant".
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' ? data.title.slice(0, 80) : 'ProcessX';
  const body = typeof data.body === 'string' ? data.body.slice(0, 240) : '';
  // Only a path on this site may be opened.
  const url = typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//') ? data.url : '/home';
  const tag = typeof data.tag === 'string' ? data.tag.slice(0, 20) : 'processx';
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? '/home', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const w of windows) {
        if (new URL(w.url).origin === self.location.origin && 'focus' in w) {
          await w.focus();
          if ('navigate' in w) await w.navigate(url).catch(() => undefined);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
