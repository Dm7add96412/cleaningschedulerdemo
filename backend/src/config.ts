import { databaseUrl, loadEnvFile, requireEnv } from './env';

loadEnvFile();

export const config = {
  databaseUrl: databaseUrl(process.env, 'scheduler'),
  jwtSecret: requireEnv(process.env, 'JWT_SECRET'),
  /** Given to the manager account when the demo data is created. */
  managerPassword: requireEnv(process.env, 'MANAGER_PASSWORD'),
  port: Number(process.env.PORT ?? 3000),
};
