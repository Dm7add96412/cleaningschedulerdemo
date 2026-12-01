import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db } from './client';

// Resolved from this file, so migrations are found from any working directory.
const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url));

export function runMigrations(): Promise<void> {
  return migrate(db, { migrationsFolder });
}
