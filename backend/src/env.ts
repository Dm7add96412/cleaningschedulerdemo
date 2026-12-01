/**
 * Settings that must stay out of the code. They live in the `.env` file at the repository root.
 * In Docker, compose reads that file and passes the values on as environment variables.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type Env = Record<string, string | undefined>;

const envFile = fileURLToPath(new URL('../../.env', import.meta.url));

/** Loads the `.env` file if there is one. Variables that are already set are left as they are. */
export function loadEnvFile(): void {
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}

/** There are no fallback values: a forgotten setting must stop the app, not weaken it. */
export function requireEnv(env: Env, name: string): string {
  const value = env[name];
  if (!value?.trim()) {
    throw new Error(`${name} is not set. Add it to the .env file in the project root; see .env.example.`);
  }
  return value;
}

export function databaseUrl(env: Env, database: string): string {
  if (env.DATABASE_URL) return env.DATABASE_URL;
  const password = encodeURIComponent(requireEnv(env, 'POSTGRES_PASSWORD'));
  return `postgres://scheduler:${password}@${env.DATABASE_HOST ?? '127.0.0.1'}:5432/${database}`;
}
