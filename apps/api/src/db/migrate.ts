import { migrate } from 'drizzle-orm/node-postgres/migrator';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, pool } from './index';

const here = path.dirname(fileURLToPath(import.meta.url));
await migrate(db, { migrationsFolder: path.resolve(here, '../../drizzle') });
console.log('Migrations applied');
await pool.end();
