export const INTEGRATION_WORKERS = 4;

/** Base integration-test database: migrated once in `integration.setup.ts` and cloned per worker. */
export function baseTestDatabaseUrl(env: Record<string, string | undefined> = process.env): string {
  return env.DATABASE_URL_TEST ?? "postgres://cuadre:cuadre@localhost:5433/cuadre_test";
}

function workerDatabaseUrl(baseUrl: string, workerId: string): string {
  const url = new URL(baseUrl);
  const baseName = decodeURIComponent(url.pathname.slice(1));
  url.pathname = `/${baseName}_w${workerId}`;
  return url.toString();
}

/**
 * The integration-test database for the current Vitest worker (`cuadre_test_w1`..`w4` when
 * `VITEST_POOL_ID` is set, otherwise `cuadre_test`): separate from dev so `pnpm dev` data is never touched.
 */
export function testDatabaseUrl(env: Record<string, string | undefined> = process.env): string {
  const base = baseTestDatabaseUrl(env);
  const workerId = env.VITEST_POOL_ID;
  return workerId ? workerDatabaseUrl(base, workerId) : base;
}
