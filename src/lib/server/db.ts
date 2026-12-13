/**
 * The one Postgres pool for this server instance. Created on first use, so pages that never touch
 * accounts never open a connection. Returns null when no database is configured: every account
 * feature then answers "not set up yet" instead of failing.
 */
import { Pool, type PoolClient } from 'pg';

let pool: Pool | null | undefined;

/** Vercel's Neon integration sets DATABASE_URL; older Vercel Postgres setups set POSTGRES_URL. */
export function databaseUrl(): string | null {
  const url = (process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? '').trim();
  return url || null;
}

export function getPool(): Pool | null {
  if (pool !== undefined) return pool;
  const url = databaseUrl();
  if (!url) {
    pool = null;
    return pool;
  }
  pool = new Pool({
    connectionString: url,
    // Serverless functions are short-lived and many: keep each instance's share of connections small.
    max: Number(process.env.DATABASE_POOL_MAX ?? 3),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    allowExitOnIdle: true,
  });
  pool.on('error', (err) => {
    console.error('[db] idle client error', err.message);
  });
  return pool;
}

/** Runs `fn` inside one transaction on one connection. */
export async function withTransaction<T>(db: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** For tests: closes the pool so the process can exit, and lets the next call make a fresh one. */
export async function closePool(): Promise<void> {
  const p = pool;
  pool = undefined;
  if (p) await p.end();
}
