import { migrate } from 'drizzle-orm/node-postgres/migrator';
import path from 'node:path';
import { db, pool } from './index';

// Run from apps/api (pnpm scripts, tests) or /app in the Docker image; both hold ./drizzle
await migrate(db, { migrationsFolder: path.resolve(process.env.MIGRATIONS_DIR ?? 'drizzle') });
console.log('Migrations applied');
await pool.end();
