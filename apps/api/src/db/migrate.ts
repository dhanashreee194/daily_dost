import { config } from 'dotenv';
import { resolve, join } from 'path';
import { readdirSync, readFileSync } from 'fs';
import { Client } from 'pg';

config({ path: resolve(__dirname, '../../../../.env') });

async function main() {
  const c = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
  await c.connect();
  await c.query('create table if not exists _migrations (name text primary key, at timestamptz default now())');
  const dir = join(__dirname, 'migrations');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    const done = await c.query('select 1 from _migrations where name=$1', [f]);
    if (done.rowCount) continue;
    console.log('applying', f);
    const sql = readFileSync(join(dir, f), 'utf8');
    // `create index concurrently` cannot run inside a transaction, and an index built the ordinary
    // way holds a lock that blocks writes to the table for as long as it takes. A migration that
    // says so on its first line runs unwrapped; it must be written so that re-running it is safe,
    // because a failure leaves the statements before it applied.
    if (/^\s*--\s*migrate:no-transaction/.test(sql)) {
      await c.query(sql);
      await c.query('insert into _migrations(name) values($1)', [f]);
      continue;
    }
    await c.query('begin');
    try {
      await c.query(sql);
      await c.query('insert into _migrations(name) values($1)', [f]);
      await c.query('commit');
    } catch (e) { await c.query('rollback'); throw e; }
  }
  await c.end();
  console.log('migrations up to date');
}
main().catch((e) => { console.error(e); process.exit(1); });
