import { DOCUMENT_STATUSES, type DocumentStatus } from "@cuadre/contracts";
import type { Currency } from "@cuadre/shared-kernel";
import { sql } from "drizzle-orm";
import { bigint, check, date, index, numeric, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { billingSchema } from "./receipts.table.ts";

const inList = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(", "));

/** Supplier payments (`Pagos`) settling one issued goods receipt (ADR-005, ADR-006, ADR-013). */
export const paymentsTable = billingSchema.table(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Logical reference to `purchasing.goods_receipts.id` (no cross-schema FK per ADR-001/004). */
    goodsReceiptId: uuid("goods_receipt_id").notNull(),
    documentDate: date("document_date", { mode: "string" }).notNull(),
    currency: text("currency").$type<Currency>().notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    status: text("status").$type<DocumentStatus>().notNull().default("DRAFT"),
    /** Exact BCV rate frozen at issue time (ADR-005); null while Draft. */
    frozenRate: numeric("frozen_rate", { precision: 20, scale: 8 }),
    /** Amount applied to the goods receipt's outstanding balance (in its currency); null while Draft. */
    appliedAmountMinor: bigint("applied_amount_minor", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("payments_goods_receipt_id_idx").on(table.goodsReceiptId),
    check("payments_currency", sql`${table.currency} in ('USD', 'VES')`),
    check("payments_status", sql`${table.status} in (${inList(DOCUMENT_STATUSES)})`),
    check("payments_amount_positive", sql`${table.amountMinor} > 0`),
    check(
      "payments_frozen_rate_matches_status",
      sql`(${table.status} = 'DRAFT' and ${table.frozenRate} is null) or (${table.status} = 'ISSUED' and ${table.frozenRate} is not null and ${table.frozenRate} > 0)`,
    ),
    check(
      "payments_settlement_matches_status",
      sql`(${table.status} = 'DRAFT' and ${table.appliedAmountMinor} is null) or (${table.status} = 'ISSUED' and ${table.appliedAmountMinor} is not null and ${table.appliedAmountMinor} > 0)`,
    ),
  ],
);
