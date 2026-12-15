import { describe, expect, it, vi } from 'vitest';
import { provisionAppRolePassword } from './app-role-password';

describe('provisionAppRolePassword', () => {
  it('uses PostgreSQL literal quoting and parameter binding for the secret', async () => {
    const password = 'a'.repeat(64);
    const statement = `alter role crm_app with password '${password}'`;
    const client = {
      query: vi.fn()
        .mockResolvedValueOnce({ rows: [{ statement }] })
        .mockResolvedValueOnce({ rows: [] }),
    };

    await provisionAppRolePassword(client, password);

    expect(client.query).toHaveBeenNthCalledWith(
      1,
      "select format('alter role crm_app with password %L', $1::text) as statement",
      [password],
    );
    expect(client.query).toHaveBeenNthCalledWith(2, statement);
  });

  it('rejects weak or malformed passwords before issuing SQL', async () => {
    const client = { query: vi.fn() };

    await expect(provisionAppRolePassword(client, 'crm_app')).rejects.toThrow(
      'CRM_APP_PASSWORD must be 64 hexadecimal characters.',
    );
    expect(client.query).not.toHaveBeenCalled();
  });

  it('fails explicitly when PostgreSQL does not return the expected statement', async () => {
    const client = { query: vi.fn().mockResolvedValue({ rows: [] }) };

    await expect(provisionAppRolePassword(client, 'b'.repeat(64))).rejects.toThrow(
      'PostgreSQL did not return the app-role password statement.',
    );
    expect(client.query).toHaveBeenCalledTimes(1);
  });
});
