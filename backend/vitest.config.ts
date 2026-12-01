import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { testDatabaseUrl } from './test/testDatabaseUrl.ts';

export default defineConfig({
  resolve: {
    alias: { '@shared': fileURLToPath(new URL('../shared', import.meta.url)) },
  },
  test: {
    environment: 'node',
    globalSetup: './test/globalSetup.ts',
    // Tests must never touch the development database.
    env: { DATABASE_URL: testDatabaseUrl },
    // Test files share one database, so they must not run in parallel.
    fileParallelism: false,
  },
});
