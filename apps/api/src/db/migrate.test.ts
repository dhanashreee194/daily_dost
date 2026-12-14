import { describe, expect, it, vi } from 'vitest';
import { orderMigrations, runMigrations, type Migration, type MigrationClient } from './migrate';

function recordingClient(applied: string[] = []) {
  const calls: string[] = [];
  const client: MigrationClient = {
    connect: async () => undefined,
    end: async () => undefined,
    query: async (text, values = []) => {
      calls.push(text);
      if (text === 'select name from _migrations order by name') {
        return { rows: applied.map((name) => ({ name })), rowCount: applied.length };
      }
      if (text === 'insert into _migrations(name) values($1)') {
        applied.push(values[0]);
      }
      return { rows: [], rowCount: 1 };
    },
  };
  return { client, calls };
}

const migration = (name: string, sql = `select '${name}';`): Migration => ({ name, sql });

describe('migration runner', () => {
  it('rejects gaps in migration filenames before creating a database client', async () => {
    const createClient = vi.fn<() => MigrationClient>();

    await expect(runMigrations([
      migration('0001_init.sql'),
      migration('0002_second.sql'),
      migration('0004_later.sql'),
    ], createClient, vi.fn())).rejects.toThrow('Migration sequence gap: expected 0003');

    expect(createClient).not.toHaveBeenCalled();
  });

  it('orders migrations numerically and wraps transactional migrations in order', async () => {
    const { client, calls } = recordingClient();
    const migrations = [
      migration('0002_second.sql'),
      migration('0001_init.sql'),
    ];

    await runMigrations(migrations, () => client, vi.fn());

    expect(calls.filter((call) => call.startsWith("select '000"))).toEqual([
      "select '0001_init.sql';",
      "select '0002_second.sql';",
    ]);
    expect(calls.filter((call) => call === 'begin')).toHaveLength(2);
    expect(calls.filter((call) => call === 'commit')).toHaveLength(2);
  });

  it('rejects an applied ledger that is not a contiguous prefix', async () => {
    const { client, calls } = recordingClient(['0001_init.sql', '0003_third.sql']);

    await expect(runMigrations([
      migration('0001_init.sql'),
      migration('0002_second.sql'),
      migration('0003_third.sql'),
    ], () => client, vi.fn())).rejects.toThrow('not a contiguous prefix');

    expect(calls.some((call) => call.startsWith("select '"))).toBe(false);
    expect(calls.some((call) => call.startsWith('insert into _migrations'))).toBe(false);
  });

  it('preserves no-transaction migrations', async () => {
    const { client, calls } = recordingClient();

    await runMigrations([
      migration('0001_init.sql'),
      migration('0002_concurrent_index.sql', '-- migrate:no-transaction\ncreate index concurrently x on t(id);'),
    ], () => client, vi.fn());

    expect(calls.filter((call) => call === 'begin')).toHaveLength(1);
    expect(calls).toContain('-- migrate:no-transaction\ncreate index concurrently x on t(id);');
  });

  it('sorts valid migration names by their numeric prefixes', () => {
    expect(orderMigrations([
      migration('0002_second.sql'),
      migration('0001_init.sql'),
    ]).map(({ name }) => name)).toEqual(['0001_init.sql', '0002_second.sql']);
  });
});
