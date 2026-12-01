import { testDatabaseUrl } from './testDatabaseUrl';

export default async function setup(): Promise<void> {
  // The database client reads the URL when it is imported, so set it first.
  process.env.DATABASE_URL = testDatabaseUrl;
  const { pool } = await import('../src/db/client');
  const { runMigrations } = await import('../src/db/migrate');
  try {
    await runMigrations();
  } finally {
    await pool.end();
  }
}
