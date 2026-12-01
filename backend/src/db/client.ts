import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { config } from '../config';
import * as schema from './schema';

export const pool = new pg.Pool({ connectionString: config.databaseUrl });

export const db = drizzle(pool, { schema });

/** The database itself or an open transaction, for queries that can run in either. */
export type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
