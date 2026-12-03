import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { runMigrations } from "../src/db/migrate.ts";
import { baseTestDatabaseUrl, INTEGRATION_WORKERS } from "./test-database.ts";

// Vitest does not load `.env` into process.env; mirror what `tsx --env-file-if-exists` does.
const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const TEST_DATABASE_NAME = /^[a-z][a-z0-9_]*_test$/;
const WORKER_DATABASE_NAME = /^[a-z][a-z0-9_]*_test_w\d+$/;

export async function setup() {
  const baseUrl = baseTestDatabaseUrl();
  const baseName = decodeURIComponent(new URL(baseUrl).pathname.slice(1));
  if (!TEST_DATABASE_NAME.test(baseName)) {
    throw new Error(
      `Refusing to manage database "${baseName}": test database names end in "_test".`,
    );
  }

  await runMigrations(baseUrl);

  const adminUrl = new URL(baseUrl);
  adminUrl.pathname = "/postgres";
  const sql = postgres(adminUrl.toString(), { max: 1, connect_timeout: 5, onnotice: () => {} });
  try {
    await sql`
      select pg_terminate_backend(pid)
      from pg_stat_activity
      where datname = ${baseName} and pid <> pg_backend_pid()
    `;
    for (let i = 1; i <= INTEGRATION_WORKERS; i++) {
      const workerName = `${baseName}_w${i}`;
      if (!WORKER_DATABASE_NAME.test(workerName)) {
        throw new Error(`Invalid worker database name "${workerName}".`);
      }
      await sql.unsafe(`DROP DATABASE IF EXISTS ${workerName} WITH (FORCE)`);
      await sql.unsafe(`CREATE DATABASE ${workerName} TEMPLATE ${baseName}`);
    }
  } finally {
    await sql.end({ timeout: 1 });
  }
}
