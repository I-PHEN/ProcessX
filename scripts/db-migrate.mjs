/**
 * Applies db/migrations/*.sql in order, once each. Runs before every build: a deployment with no
 * database (DATABASE_URL / POSTGRES_URL unset) skips it, so the app still builds and accounts stay
 * off. Parallel builds wait on an advisory lock, and each file applies in its own transaction.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const url = (process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? '').trim();
if (!url) {
  console.log('[db-migrate] no database configured, skipping (accounts stay off)');
  process.exit(0);
}

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'db', 'migrations');
const files = (await readdir(dir)).filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort();

const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 15_000 });
await client.connect();
try {
  await client.query('select pg_advisory_lock(727001)');
  await client.query(
    'create table if not exists px_migrations (name text primary key, applied_at timestamptz not null default now())',
  );
  const done = new Set((await client.query('select name from px_migrations')).rows.map((r) => r.name));
  let applied = 0;
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = await readFile(path.join(dir, file), 'utf8');
    await client.query('begin');
    try {
      await client.query(sql);
      await client.query('insert into px_migrations (name) values ($1)', [file]);
      await client.query('commit');
      applied += 1;
      console.log(`[db-migrate] applied ${file}`);
    } catch (err) {
      await client.query('rollback');
      throw new Error(`${file}: ${err.message}`);
    }
  }
  console.log(`[db-migrate] up to date (${applied} applied, ${files.length} total)`);
} finally {
  await client.query('select pg_advisory_unlock(727001)').catch(() => {});
  await client.end();
}
