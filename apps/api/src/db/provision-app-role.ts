import { config } from 'dotenv';
import { resolve } from 'path';
import { Client } from 'pg';
import { provisionAppRolePassword } from './app-role-password';

config({ path: resolve(__dirname, '../../../../.env') });

async function main() {
  const connectionString = process.env.DATABASE_ADMIN_URL;
  const password = process.env.CRM_APP_PASSWORD;
  if (!connectionString) throw new Error('DATABASE_ADMIN_URL must be configured.');
  if (!password) throw new Error('CRM_APP_PASSWORD must be configured.');

  const client = new Client({ connectionString });
  await client.connect();
  try {
    await provisionAppRolePassword(client, password);
    console.info('Provisioned crm_app database credentials.');
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
