import { createApp } from './app';
import { config } from './config';
import { runMigrations } from './db/migrate';
import { todayInHelsinki } from './lib/today';
import { runSeed } from './seed/seed';

await runMigrations();
console.log((await runSeed(todayInHelsinki())) ? 'Seeded the demo data' : 'Database has data, seed skipped (old location names updated)');

createApp().listen(config.port, () => {
  console.log(`API listening on port ${config.port}`);
});
