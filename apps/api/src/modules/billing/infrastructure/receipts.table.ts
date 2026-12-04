import { DOCUMENT_STATUSES, type DocumentStatus } from "@cuadre/contracts";
import type { Currency } from "@cuadre/shared-kernel";
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  index,
  integer,
  numeric,
  pgSchema,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const billingSchema = pgSchema("billing");

const inList = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(", "));

/** Customer receipts (`Cobros`) settling one issued invoice (ADR-006, ADR-013). */
export const receiptsTable = billingSchema.table(
  "receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Logical reference to `sales.invoices.id` (no cross-schema FK per ADR-001/004). */
    invoiceId: uuid("invoice_id").notNull(),
    /** Logical reference to `partners.partners.id` (no cross-schema FK per ADR-001/004). */
    customerId: uuid("customer_id").notNull(),
    documentDate: date("document_date", { mode: "string" }).notNull(),
    currency: text("currency").$type<Currency>().notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    status: text("status").$type<DocumentStatus>().notNull().default("DRAFT"),
    /** Exact BCV rate frozen at issue time (ADR-005); null while Draft. */
    frozenRate: numeric("frozen_rate", { precision: 20, scale: 8 }),
    /** Amount applied to the invoice's outstanding balance (in invoice currency); null while Draft. */
    appliedAmountMinor: bigint("applied_amount_minor", { mode: "number" }),
    /** IGTF percentage applied (0 for VES, configured rate for USD); null while Draft. */
    igtfRatePercent: integer("igtf_rate_percent"),
    /** IGTF charged on top (in receipt currency); null while Draft. */
    igtfMinor: bigint("igtf_minor", { mode: "number" }),
    /** Total paid by the customer (`amountMinor + igtfMinor`, in receipt currency); null while Draft. */
    totalPaidMinor: bigint("total_paid_minor", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("receipts_invoice_id_idx").on(table.invoiceId),
    check("receipts_currency", sql`${table.currency} in ('USD', 'VES')`),
    check("receipts_status", sql`${table.status} in (${inList(DOCUMENT_STATUSES)})`),
    check("receipts_amount_positive", sql`${table.amountMinor} > 0`),
    check(
      "receipts_frozen_rate_matches_status",
      sql`(${table.status} = 'DRAFT' and ${table.frozenRate} is null) or (${table.status} = 'ISSUED' and ${table.frozenRate} is not null and ${table.frozenRate} > 0)`,
    ),
    check(
      "receipts_settlement_matches_status",
      sql`(${table.status} = 'DRAFT' and ${table.appliedAmountMinor} is null and ${table.igtfRatePercent} is null and ${table.igtfMinor} is null and ${table.totalPaidMinor} is null) or (${table.status} = 'ISSUED' and ${table.appliedAmountMinor} is not null and ${table.appliedAmountMinor} > 0 and ${table.igtfRatePercent} is not null and ${table.igtfRatePercent} >= 0 and ${table.igtfMinor} is not null and ${table.igtfMinor} >= 0 and ${table.totalPaidMinor} is not null and ${table.totalPaidMinor} = ${table.amountMinor} + ${table.igtfMinor})`,
    ),
  ],
);
