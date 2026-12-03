import { DOCUMENT_STATUSES, type DocumentStatus, TAX_RATES } from "@cuadre/contracts";
import type { Currency, TaxRate } from "@cuadre/shared-kernel";
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  integer,
  numeric,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { salesOrdersTable, salesSchema } from "./sales-orders.table.ts";

const inList = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(", "));

/**
 * Single-row counter for gapless sequential invoice numbers (ADR-013).
 * Incremented inside the issuing transaction so failed transactions roll it back.
 */
export const invoiceNumberSequenceTable = salesSchema.table(
  "invoice_number_sequence",
  {
    id: integer("id").primaryKey(),
    lastNumber: integer("last_number").notNull().default(0),
  },
  (table) => [
    check("invoice_number_sequence_singleton", sql`${table.id} = 1`),
    check("invoice_number_sequence_non_negative", sql`${table.lastNumber} >= 0`),
  ],
);

/** One invoice per sales order (1:1), enforced by the unique index on `sales_order_id`. */
export const invoicesTable = salesSchema.table(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    salesOrderId: uuid("sales_order_id")
      .notNull()
      .references(() => salesOrdersTable.id),
    /** Logical reference to `partners.partners.id` (no cross-schema FK per ADR-001/004). */
    customerId: uuid("customer_id").notNull(),
    currency: text("currency").$type<Currency>().notNull(),
    documentDate: date("document_date", { mode: "string" }).notNull(),
    status: text("status").$type<DocumentStatus>().notNull().default("DRAFT"),
    /** Gapless sequential integer assigned on issue; null while Draft. */
    invoiceNumber: integer("invoice_number"),
    /** Exact BCV rate frozen at issue time (ADR-005); null while Draft. */
    frozenRate: numeric("frozen_rate", { precision: 20, scale: 8 }),
    /** Customer legal name snapshot frozen on issue; null while Draft. */
    customerLegalName: text("customer_legal_name"),
    /** Customer RIF snapshot frozen on issue; null while Draft. */
    customerRif: text("customer_rif"),
    /** Receivable balance in document currency minor units opened on issue; null while Draft. */
    outstandingBalanceMinor: bigint("outstanding_balance_minor", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("invoices_sales_order_unique").on(table.salesOrderId),
    uniqueIndex("invoices_invoice_number_unique").on(table.invoiceNumber),
    check("invoices_currency", sql`${table.currency} in ('USD', 'VES')`),
    check("invoices_status", sql`${table.status} in (${inList(DOCUMENT_STATUSES)})`),
    check(
      "invoices_frozen_rate_matches_status",
      sql`(${table.status} = 'DRAFT' and ${table.frozenRate} is null) or (${table.status} = 'ISSUED' and ${table.frozenRate} is not null and ${table.frozenRate} > 0)`,
    ),
    check(
      "invoices_number_matches_status",
      sql`(${table.status} = 'DRAFT' and ${table.invoiceNumber} is null) or (${table.status} = 'ISSUED' and ${table.invoiceNumber} is not null and ${table.invoiceNumber} >= 1)`,
    ),
    check(
      "invoices_customer_snapshot_matches_status",
      sql`(${table.status} = 'DRAFT' and ${table.customerLegalName} is null and ${table.customerRif} is null) or (${table.status} = 'ISSUED' and ${table.customerLegalName} is not null and length(trim(${table.customerLegalName})) > 0 and ${table.customerRif} is not null and length(trim(${table.customerRif})) > 0)`,
    ),
    check(
      "invoices_outstanding_balance_matches_status",
      sql`(${table.status} = 'DRAFT' and ${table.outstandingBalanceMinor} is null) or (${table.status} = 'ISSUED' and ${table.outstandingBalanceMinor} is not null and ${table.outstandingBalanceMinor} >= 0)`,
    ),
  ],
);

/** Frozen invoice lines persisted on issue (immutable). */
export const invoiceLinesTable = salesSchema.table(
  "invoice_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoicesTable.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    /** Logical reference to `catalog.products.id` (no cross-schema FK per ADR-001/004). */
    productId: uuid("product_id").notNull(),
    quantity: numeric("quantity", { precision: 15, scale: 3 }).notNull(),
    /** Integer minor units in the invoice's document currency, excluding IVA (ADR-005). */
    unitPriceMinor: bigint("unit_price_minor", { mode: "number" }).notNull(),
    taxRate: text("tax_rate").$type<TaxRate>().notNull(),
  },
  (table) => [
    uniqueIndex("invoice_lines_invoice_position_unique").on(table.invoiceId, table.position),
    check("invoice_lines_position_non_negative", sql`${table.position} >= 0`),
    check("invoice_lines_quantity_positive", sql`${table.quantity} > 0`),
    check("invoice_lines_unit_price_positive", sql`${table.unitPriceMinor} > 0`),
    check("invoice_lines_tax_rate", sql`${table.taxRate} in (${inList(TAX_RATES)})`),
  ],
);
