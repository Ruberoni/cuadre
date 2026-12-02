import { DOCUMENT_STATUSES, type DocumentStatus } from "@cuadre/contracts";
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  integer,
  numeric,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/** Each module owns a Postgres schema of its own (ADR-004): `sales.*` in raw SQL. */
export const salesSchema = pgSchema("sales");

const inList = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(", "));

export const salesOrdersTable = salesSchema.table(
  "sales_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Logical reference to `partners.partners.id` (no cross-schema FK per ADR-001/004). */
    customerId: uuid("customer_id").notNull(),
    documentDate: date("document_date", { mode: "string" }).notNull(),
    status: text("status").$type<DocumentStatus>().notNull().default("DRAFT"),
    /** Exact BCV rate frozen at issue time (ADR-005); null while Draft. */
    frozenRate: numeric("frozen_rate", { precision: 20, scale: 8 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("sales_orders_status", sql`${table.status} in (${inList(DOCUMENT_STATUSES)})`),
    check(
      "sales_orders_frozen_rate_matches_status",
      sql`(${table.status} = 'DRAFT' and ${table.frozenRate} is null) or (${table.status} = 'ISSUED' and ${table.frozenRate} is not null and ${table.frozenRate} > 0)`,
    ),
  ],
);

export const salesOrderLinesTable = salesSchema.table(
  "sales_order_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    salesOrderId: uuid("sales_order_id")
      .notNull()
      .references(() => salesOrdersTable.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    /** Logical reference to `catalog.products.id` (no cross-schema FK per ADR-001/004). */
    productId: uuid("product_id").notNull(),
    /** Exact quantity with up to 3 decimal places, never floating point (ADR-005). */
    quantity: numeric("quantity", { precision: 15, scale: 3 }).notNull(),
    /** Integer USD minor units, excluding IVA (ADR-005 as amended 2026-11-17). */
    unitPriceMinor: bigint("unit_price_minor", { mode: "number" }).notNull(),
  },
  (table) => [
    uniqueIndex("sales_order_lines_order_position_unique").on(table.salesOrderId, table.position),
    check("sales_order_lines_position_non_negative", sql`${table.position} >= 0`),
    check("sales_order_lines_quantity_positive", sql`${table.quantity} > 0`),
    check("sales_order_lines_unit_price_positive", sql`${table.unitPriceMinor} > 0`),
  ],
);
