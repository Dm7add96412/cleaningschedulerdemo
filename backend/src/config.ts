import { databaseUrl, loadEnvFile, requireEnv } from './env';

loadEnvFile();

export const config = {
  databaseUrl: databaseUrl(process.env, 'scheduler'),
  jwtSecret: requireEnv(process.env, 'JWT_SECRET'),
  port: Number(process.env.PORT ?? 3000),
};
