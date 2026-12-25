interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): { allowed: boolean; retryAfterSeconds: number } {
  const current = buckets.get(key);
  const bucket = !current || current.resetAt <= now ? { count: 0, resetAt: now + windowMs } : current;
  bucket.count += 1;
  buckets.set(key, bucket);

  if (buckets.size > 2000) {
    for (const [candidate, value] of buckets) {
      if (value.resetAt <= now) buckets.delete(candidate);
    }
  }

  return {
    allowed: bucket.count <= limit,
    retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
  };
}

function durableStore(): { url: string; token: string } | null {
  const url = (process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL ?? '').trim();
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN ?? '').trim();
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

/**
 * Fixed-window limit shared by every server instance when an Upstash Redis (or Vercel KV) REST
 * endpoint is configured; otherwise, or if the store cannot be reached, the in-memory limit.
 */
export async function checkRateLimitDurable(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const store = durableStore();
  if (!store) return checkRateLimit(key, limit, windowMs, now);
  try {
    const res = await fetch(`${store.url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${store.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify([
        ['INCR', `px:rl:${key}`],
        ['PEXPIRE', `px:rl:${key}`, String(windowMs), 'NX'],
        ['PTTL', `px:rl:${key}`],
      ]),
      signal: AbortSignal.timeout(1500),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`rate store HTTP ${res.status}`);
    const out = (await res.json()) as Array<{ result?: number; error?: string }>;
    const count = Number(out[0]?.result);
    const ttl = Number(out[2]?.result);
    if (!Number.isFinite(count)) throw new Error('rate store returned no count');
    return {
      allowed: count <= limit,
      retryAfterSeconds: Math.max(1, Math.ceil((ttl > 0 ? ttl : windowMs) / 1000)),
    };
  } catch {
    return checkRateLimit(key, limit, windowMs, now);
  }
}

/** Gives one count back: the thing it was counted for never happened. */
export async function giveBackRateLimit(key: string): Promise<void> {
  const bucket = buckets.get(key);
  if (bucket && bucket.count > 0) bucket.count -= 1;
  const store = durableStore();
  if (!store) return;
  await fetch(`${store.url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${store.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([['DECR', `px:rl:${key}`]]),
    signal: AbortSignal.timeout(1500),
    cache: 'no-store',
  }).catch(() => {});
}

export async function deleteRateLimitKey(key: string): Promise<void> {
  buckets.delete(key);
}

export function requestClientKey(req: Request): string {
  const vercelIp = req.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
  if (vercelIp) return vercelIp.slice(0, 64);

  const trustProxy = process.env.TRUST_PROXY === '1' || process.env.VERCEL === '1';
  if (trustProxy) {
    const cfIp = req.headers.get('cf-connecting-ip')?.trim();
    if (cfIp) return cfIp.slice(0, 64);
    const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    if (forwarded) return forwarded.slice(0, 64);
    const realIp = req.headers.get('x-real-ip')?.trim();
    if (realIp) return realIp.slice(0, 64);
  }

  const directRealIp = req.headers.get('x-real-ip')?.trim();
  return (directRealIp || 'local').slice(0, 64);
}

export function resetRateLimits(): void {
  buckets.clear();
}
