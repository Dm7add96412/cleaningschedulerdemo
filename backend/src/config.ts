import { databaseUrl, loadEnvFile, requireEnv } from './env';
import type { TravelSettings } from './lib/travel';

loadEnvFile();

export const config = {
  databaseUrl: databaseUrl(process.env, 'scheduler'),
  jwtSecret: requireEnv(process.env, 'JWT_SECRET'),
  /** Given to the manager account when the demo data is created. */
  managerPassword: requireEnv(process.env, 'MANAGER_PASSWORD'),
  port: Number(process.env.PORT ?? 3000),
  /** For the bike-time estimate between back-to-back shifts. */
  travel: {
    bikeSpeedKmh: Number(process.env.BIKE_SPEED_KMH ?? 15),
    detourFactor: Number(process.env.DETOUR_FACTOR ?? 1.3),
    bufferMinutes: Number(process.env.BUFFER_MINUTES ?? 5),
  } satisfies TravelSettings,
};
