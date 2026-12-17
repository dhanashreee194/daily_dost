export interface AppRolePasswordClient {
  query(text: string, values?: string[]): Promise<{ rows: Array<{ statement?: string }> }>;
}

export async function provisionAppRolePassword(
  client: AppRolePasswordClient,
  password: string,
): Promise<void> {
  if (!/^[a-f0-9]{64}$/i.test(password)) {
    throw new Error('CRM_APP_PASSWORD must be 64 hexadecimal characters.');
  }

  const result = await client.query(
    "select format('alter role crm_app with password %L', $1::text) as statement",
    [password],
  );
  const statement = result.rows[0]?.statement;
  if (!statement?.startsWith('alter role crm_app with password ')) {
    throw new Error('PostgreSQL did not return the app-role password statement.');
  }

  await client.query(statement);
}
