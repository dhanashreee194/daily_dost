import { config } from 'dotenv';
import { resolve, join } from 'path';
import { readdirSync, readFileSync } from 'fs';
import { Client } from 'pg';

export interface Migration {
  name: string;
  sql: string;
}

export interface MigrationClient {
  connect(): Promise<unknown>;
  query(
    text: string,
    values?: string[],
  ): Promise<{ rows: Array<{ name?: string }>; rowCount: number | null }>;
  end(): Promise<void>;
}

export function orderMigrations(migrations: readonly Migration[]): Migration[] {
  const numbered = migrations.map((migration) => {
    const match = /^(\d{4})_[a-z0-9][a-z0-9_-]*\.sql$/.exec(migration.name);
    if (!match) throw new Error(`Invalid migration filename: ${migration.name}`);
    return { migration, number: Number(match[1]) };
  }).sort((a, b) => a.number - b.number);

  let expected = 1;
  for (const { migration, number } of numbered) {
    if (number !== expected) {
      const expectedName = String(expected).padStart(4, '0');
      throw new Error(`Migration sequence gap: expected ${expectedName} before ${migration.name}.`);
    }
    expected += 1;
  }

  return numbered.map(({ migration }) => migration);
}

export function pendingMigrations(
  migrations: readonly Migration[],
  appliedNames: readonly string[],
): Migration[] {
  const available = new Set(migrations.map(({ name }) => name));
  const unknown = appliedNames.filter((name) => !available.has(name));
  if (unknown.length) {
    throw new Error(`Applied migration is missing from this checkout: ${unknown.join(', ')}.`);
  }

  const applied = new Set(appliedNames);
  const expectedApplied = migrations.slice(0, applied.size).map(({ name }) => name);
  if (expectedApplied.length !== applied.size || expectedApplied.some((name) => !applied.has(name))) {
    throw new Error('Applied migrations are not a contiguous prefix of the migration sequence.');
  }

  return migrations.filter(({ name }) => !applied.has(name));
}

export async function runMigrations(
  input: readonly Migration[],
  createClient: () => MigrationClient,
  log: (message: string) => void = console.log,
): Promise<void> {
  // Validate the complete file sequence before constructing or connecting a database client.
  const migrations = orderMigrations(input);
  const client = createClient();
  await client.connect();
  try {
    await client.query('create table if not exists _migrations (name text primary key, at timestamptz default now())');
    const result = await client.query('select name from _migrations order by name');
    const pending = pendingMigrations(migrations, result.rows.map(({ name }) => {
      if (!name) throw new Error('Migration ledger contains a row without a name.');
      return name;
    }));

    for (const migration of pending) {
      log(`applying ${migration.name}`);
      if (/^\s*--\s*migrate:no-transaction/.test(migration.sql)) {
        await client.query(migration.sql);
        await client.query('insert into _migrations(name) values($1)', [migration.name]);
        continue;
      }

      await client.query('begin');
      try {
        await client.query(migration.sql);
        await client.query('insert into _migrations(name) values($1)', [migration.name]);
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
        throw error;
      }
    }
    log('migrations up to date');
  } finally {
    await client.end();
  }
}

async function main() {
  config({ path: resolve(__dirname, '../../../../.env') });
  const dir = join(__dirname, 'migrations');
  const migrations = readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));

  await runMigrations(
    migrations,
    () => new Client({ connectionString: process.env.DATABASE_ADMIN_URL }),
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
