import { databaseUrl, loadEnvFile } from '../src/env.ts';

loadEnvFile();

// DATABASE_URL is deliberately not passed on: tests must never use the development database.
export const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ??
  databaseUrl({ POSTGRES_PASSWORD: process.env.POSTGRES_PASSWORD }, 'scheduler_test');
