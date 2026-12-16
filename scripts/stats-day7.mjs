/**
 * Day-7 return rate by first-visit week: of the visitors whose first open fell in a week, how many
 * came back on a later day within 7 days. Reads DATABASE_URL (or POSTGRES_URL).
 *
 *   DATABASE_URL=... npm run stats:day7
 */
import pg from 'pg';

const url = (process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? '').trim();
if (!url) {
  console.error('Set DATABASE_URL to read the numbers.');
  process.exit(1);
}
const client = new pg.Client({ connectionString: url });
await client.connect();
const { rows } = await client.query(`
  with firsts as (
    select vid, min(at) as first_at from px_event where name = 'first_open' group by vid
  ), returned as (
    select f.vid from firsts f
    where exists (
      select 1 from px_event e
      where e.vid = f.vid and e.at::date > f.first_at::date and e.at < f.first_at + interval '7 days'
    )
  )
  select date_trunc('week', f.first_at)::date as week,
         count(*) as new_visitors,
         count(r.vid) as returned_within_7_days
  from firsts f left join returned r on r.vid = f.vid
  group by 1 order by 1`);
await client.end();
console.log('week        new  back  day-7 return');
for (const r of rows) {
  const pct = r.new_visitors > 0 ? ((100 * r.returned_within_7_days) / r.new_visitors).toFixed(1) : '0.0';
  console.log(`${r.week.toISOString().slice(0, 10)}  ${String(r.new_visitors).padStart(4)}  ${String(r.returned_within_7_days).padStart(4)}  ${pct} %`);
}
