/** Creates a fresh test database, applies migrations and loads the demo seed once per run. */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));

export default async function setup() {
  const url = new URL(process.env.TEST_DATABASE_URL ?? 'postgres://erp:erp@localhost:5432/school_erp_test');
  const dbName = url.pathname.slice(1);
  const admin = new pg.Client({ connectionString: Object.assign(new URL(url), { pathname: '/postgres' }).toString() });
  await admin.connect();
  await admin.query(`drop database if exists "${dbName}" with (force)`);
  await admin.query(`create database "${dbName}"`);
  await admin.end();
  const env = { ...process.env, DATABASE_URL: url.toString(), NODE_ENV: 'test' };
  // Run through Node itself with tsx loaded, so it works on Windows, Mac and Linux alike
  // (the node_modules/.bin/tsx shortcut is a different file on Windows).
  const run = (file: string, stdio: 'inherit' | 'ignore') =>
    execFileSync(process.execPath, ['--import', 'tsx', file], { cwd: path.resolve(here, '..'), env, stdio });
  run('src/db/migrate.ts', 'inherit');
  run('src/db/seed.ts', 'ignore');
}
