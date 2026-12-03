import { sql } from "drizzle-orm";
import type { Db } from "../src/db/client.ts";

/** Schemas that are not module data: never truncated. */
const KEEP = ["pg_catalog", "information_schema", "drizzle", "public"];
const truncateSqlCache = new Map<boolean, string>();

/**
 * Empties module tables so tests do not depend on each other's rows.
 * Preserves `auth.*` by default so business-module tests can reuse seeded users and sessions;
 * pass `{ includeAuth: true }` in tests that mutate users or sessions directly.
 */
export async function resetDatabase(
  db: Db,
  options?: { readonly includeAuth?: boolean },
): Promise<void> {
  const includeAuth = options?.includeAuth ?? false;
  let statement = truncateSqlCache.get(includeAuth);
  if (statement === undefined) {
    const keepSchemas = includeAuth ? KEEP : [...KEEP, "auth"];
    const tables = await db.execute<{ schemaname: string; tablename: string }>(
      sql`select schemaname, tablename from pg_tables
          where schemaname not in (${sql.join(
            keepSchemas.map((schema) => sql`${schema}`),
            sql`, `,
          )}) and schemaname not like 'pg_%'`,
    );
    if (tables.length === 0) return;
    const names = tables.map((table) => `"${table.schemaname}"."${table.tablename}"`).join(", ");
    statement = `truncate table ${names} restart identity cascade`;
    truncateSqlCache.set(includeAuth, statement);
  }
  await db.execute(sql.raw(statement));
}
