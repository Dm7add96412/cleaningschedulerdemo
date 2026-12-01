export const config = {
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://scheduler:REMOVED@127.0.0.1:5432/scheduler',
  // The fallback is for local development of this demo only.
  jwtSecret: process.env.JWT_SECRET ?? 'REMOVED',
  port: Number(process.env.PORT ?? 3000),
};
