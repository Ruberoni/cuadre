import {
  err,
  money,
  ok,
  parseQuantity,
  quantityToString,
  type Rate,
  type Result,
  rateToString,
} from "@cuadre/shared-kernel";
import { and, asc, count, desc, eq, gt, inArray, sql } from "drizzle-orm";
import type { Db, DbExecutor, DbTransaction } from "../../../db/client.ts";
import { postgresError, UNIQUE_VIOLATION } from "../../../db/postgres-error.ts";
import type {
  InvoiceForReceipt,
  InvoiceRepository,
  OutstandingInvoice,
} from "../application/invoice-repository.ts";
import {
  calculateIssuedInvoiceTotals,
  formatInvoiceNumber,
  type IssuedInvoiceLine,
  reconstituteInvoice,
  type StoredInvoice,
  type StoredInvoiceLine,
  type ValidatedDraftInvoice,
} from "../domain/invoice.ts";
import { invoiceLinesTable, invoiceNumberSequenceTable, invoicesTable } from "./invoices.table.ts";

function toStoredLines(
  rows: (typeof invoiceLinesTable.$inferSelect)[],
  currency: StoredInvoice["currency"],
): StoredInvoiceLine[] {
  return rows.map((row) => {
    const qty = parseQuantity(row.quantity, { allowDecimals: true });
    const unitPrice = money(row.unitPriceMinor, currency);
    if (!qty.ok || !unitPrice.ok) {
      throw new Error(`Corrupt invoice line ${row.id} in database`);
    }
    return {
      id: row.id,
      position: row.position,
      productId: row.productId,
      quantity: qty.value,
      unitPrice: unitPrice.value,
      taxRate: row.taxRate,
    };
  });
}

function toStoredInvoice(
  row: typeof invoicesTable.$inferSelect,
  lineRows: (typeof invoiceLinesTable.$inferSelect)[],
): StoredInvoice {
  const result = reconstituteInvoice({
    id: row.id,
    salesOrderId: row.salesOrderId,
    customerId: row.customerId,
    currency: row.currency,
    documentDate: row.documentDate,
    status: row.status,
    invoiceNumber: row.invoiceNumber,
    frozenRate: row.frozenRate,
    customerLegalName: row.customerLegalName,
    customerRif: row.customerRif,
    outstandingBalanceMinor: row.outstandingBalanceMinor,
    lines: toStoredLines(lineRows, row.currency),
  });
  if (!result.ok) {
    throw new Error(`Corrupt invoice ${row.id} in database: ${result.error}`);
  }
  return result.value;
}

async function loadLinesForInvoices(
  executor: DbExecutor,
  invoiceIds: readonly string[],
): Promise<Map<string, (typeof invoiceLinesTable.$inferSelect)[]>> {
  const byInvoiceId = new Map<string, (typeof invoiceLinesTable.$inferSelect)[]>();
  if (invoiceIds.length === 0) return byInvoiceId;
  const rows = await executor
    .select()
    .from(invoiceLinesTable)
    .where(inArray(invoiceLinesTable.invoiceId, [...invoiceIds]))
    .orderBy(asc(invoiceLinesTable.position));
  for (const row of rows) {
    const list = byInvoiceId.get(row.invoiceId) ?? [];
    list.push(row);
    byInvoiceId.set(row.invoiceId, list);
  }
  return byInvoiceId;
}

function toInvoiceForReceipt(row: {
  id: string;
  invoiceNumber: number | null;
  status: StoredInvoice["status"];
  currency: StoredInvoice["currency"];
  customerId: string;
  customerLegalName: string | null;
  customerRif: string | null;
  outstandingBalanceMinor: number | null;
}): InvoiceForReceipt {
  let outstandingBalance: InvoiceForReceipt["outstandingBalance"] = null;
  if (row.outstandingBalanceMinor !== null) {
    const parsed = money(row.outstandingBalanceMinor, row.currency);
    if (!parsed.ok) {
      throw new Error(`Corrupt outstandingBalanceMinor on invoice ${row.id}`);
    }
    outstandingBalance = parsed.value;
  }
  return {
    id: row.id,
    invoiceNumber: row.invoiceNumber === null ? null : formatInvoiceNumber(row.invoiceNumber),
    status: row.status,
    currency: row.currency,
    customerId: row.customerId,
    customerLegalName: row.customerLegalName,
    customerRif: row.customerRif,
    outstandingBalance,
  };
}

export function createDrizzleInvoiceRepository(db: Db): InvoiceRepository {
  return {
    async insert(
      invoice: ValidatedDraftInvoice,
    ): Promise<Result<StoredInvoice, "INVOICE_ALREADY_EXISTS">> {
      try {
        const [inserted] = await db
          .insert(invoicesTable)
          .values({
            salesOrderId: invoice.salesOrderId,
            customerId: invoice.customerId,
            currency: invoice.currency,
            documentDate: invoice.documentDate,
            status: "DRAFT",
          })
          .returning();
        if (inserted === undefined) throw new Error("Invoice insert returned no row");
        return ok(toStoredInvoice(inserted, []));
      } catch (error) {
        const pg = postgresError(error);
        if (pg.code === UNIQUE_VIOLATION && pg.constraint === "invoices_sales_order_unique") {
          return err("INVOICE_ALREADY_EXISTS");
        }
        throw error;
      }
    },

    async updateDraft(
      id: string,
      invoice: ValidatedDraftInvoice,
    ): Promise<Result<StoredInvoice, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">> {
      return db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ status: invoicesTable.status })
          .from(invoicesTable)
          .where(eq(invoicesTable.id, id))
          .for("update");
        if (existing === undefined) return err("NOT_FOUND");
        if (existing.status !== "DRAFT") return err("DOCUMENT_NOT_DRAFT");

        const [updated] = await tx
          .update(invoicesTable)
          .set({
            currency: invoice.currency,
            documentDate: invoice.documentDate,
            updatedAt: new Date(),
          })
          .where(eq(invoicesTable.id, id))
          .returning();
        if (updated === undefined) return err("NOT_FOUND");

        return ok(toStoredInvoice(updated, []));
      });
    },

    async deleteDraft(id: string): Promise<Result<true, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">> {
      return db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ status: invoicesTable.status })
          .from(invoicesTable)
          .where(eq(invoicesTable.id, id))
          .for("update");
        if (existing === undefined) return err("NOT_FOUND");
        if (existing.status !== "DRAFT") return err("DOCUMENT_NOT_DRAFT");

        await tx.delete(invoicesTable).where(eq(invoicesTable.id, id));
        return ok(true);
      });
    },

    async lockForIssue(id: string, tx: DbTransaction): Promise<StoredInvoice | null> {
      const [row] = await tx
        .select()
        .from(invoicesTable)
        .where(eq(invoicesTable.id, id))
        .for("update");
      if (row === undefined) return null;
      const lines = await loadLinesForInvoices(tx, [row.id]);
      return toStoredInvoice(row, lines.get(row.id) ?? []);
    },

    async nextInvoiceNumber(tx: DbTransaction): Promise<number> {
      const [row] = await tx
        .insert(invoiceNumberSequenceTable)
        .values({ id: 1, lastNumber: 1 })
        .onConflictDoUpdate({
          target: invoiceNumberSequenceTable.id,
          set: { lastNumber: sql`${invoiceNumberSequenceTable.lastNumber} + 1` },
        })
        .returning({ lastNumber: invoiceNumberSequenceTable.lastNumber });
      if (row === undefined) {
        throw new Error("Invoice number sequence increment returned no row");
      }
      return row.lastNumber;
    },

    async markIssued(
      params: {
        readonly id: string;
        readonly invoiceNumber: number;
        readonly frozenRate: Rate;
        readonly customerLegalName: string;
        readonly customerRif: string;
        readonly outstandingBalanceMinor: number;
        readonly lines: readonly IssuedInvoiceLine[];
      },
      tx: DbTransaction,
    ): Promise<StoredInvoice> {
      const [updated] = await tx
        .update(invoicesTable)
        .set({
          status: "ISSUED",
          invoiceNumber: params.invoiceNumber,
          frozenRate: rateToString(params.frozenRate),
          customerLegalName: params.customerLegalName,
          customerRif: params.customerRif,
          outstandingBalanceMinor: params.outstandingBalanceMinor,
          updatedAt: new Date(),
        })
        .where(eq(invoicesTable.id, params.id))
        .returning();
      if (updated === undefined) {
        throw new Error(`Invoice ${params.id} vanished during issue`);
      }

      const insertedLines =
        params.lines.length === 0
          ? []
          : await tx
              .insert(invoiceLinesTable)
              .values(
                params.lines.map((line) => ({
                  invoiceId: params.id,
                  position: line.position,
                  productId: line.productId,
                  quantity: quantityToString(line.quantity),
                  unitPriceMinor: line.unitPrice.minorUnits,
                  taxRate: line.taxRate,
                })),
              )
              .returning();

      return toStoredInvoice(updated, insertedLines);
    },

    async findById(id: string): Promise<StoredInvoice | null> {
      const [row] = await db.select().from(invoicesTable).where(eq(invoicesTable.id, id));
      if (row === undefined) return null;
      const lines = await loadLinesForInvoices(db, [row.id]);
      return toStoredInvoice(row, lines.get(row.id) ?? []);
    },

    async findBySalesOrderIds(salesOrderIds: readonly string[]): Promise<
      Map<
        string,
        {
          readonly id: string;
          readonly status: StoredInvoice["status"];
          readonly invoiceNumber: string | null;
        }
      >
    > {
      const result = new Map<
        string,
        {
          readonly id: string;
          readonly status: StoredInvoice["status"];
          readonly invoiceNumber: string | null;
        }
      >();
      if (salesOrderIds.length === 0) return result;
      const rows = await db
        .select({
          id: invoicesTable.id,
          salesOrderId: invoicesTable.salesOrderId,
          status: invoicesTable.status,
          invoiceNumber: invoicesTable.invoiceNumber,
        })
        .from(invoicesTable)
        .where(inArray(invoicesTable.salesOrderId, [...salesOrderIds]));
      for (const row of rows) {
        result.set(row.salesOrderId, {
          id: row.id,
          status: row.status,
          invoiceNumber: row.invoiceNumber === null ? null : formatInvoiceNumber(row.invoiceNumber),
        });
      }
      return result;
    },

    async findInvoiceNumbersByIds(ids: readonly string[]): Promise<Map<string, string>> {
      const result = new Map<string, string>();
      if (ids.length === 0) return result;
      const rows = await db
        .select({ id: invoicesTable.id, invoiceNumber: invoicesTable.invoiceNumber })
        .from(invoicesTable)
        .where(inArray(invoicesTable.id, [...ids]));
      for (const row of rows) {
        if (row.invoiceNumber !== null) {
          result.set(row.id, formatInvoiceNumber(row.invoiceNumber));
        }
      }
      return result;
    },

    async findInvoiceForReceipt(id: string, tx?: DbExecutor): Promise<InvoiceForReceipt | null> {
      const executor = tx ?? db;
      const [row] = await executor
        .select({
          id: invoicesTable.id,
          invoiceNumber: invoicesTable.invoiceNumber,
          status: invoicesTable.status,
          currency: invoicesTable.currency,
          customerId: invoicesTable.customerId,
          customerLegalName: invoicesTable.customerLegalName,
          customerRif: invoicesTable.customerRif,
          outstandingBalanceMinor: invoicesTable.outstandingBalanceMinor,
        })
        .from(invoicesTable)
        .where(eq(invoicesTable.id, id));
      return row === undefined ? null : toInvoiceForReceipt(row);
    },

    async findInvoicesForReceiptsByIds(
      ids: readonly string[],
    ): Promise<Map<string, InvoiceForReceipt>> {
      const result = new Map<string, InvoiceForReceipt>();
      if (ids.length === 0) return result;
      const rows = await db
        .select({
          id: invoicesTable.id,
          invoiceNumber: invoicesTable.invoiceNumber,
          status: invoicesTable.status,
          currency: invoicesTable.currency,
          customerId: invoicesTable.customerId,
          customerLegalName: invoicesTable.customerLegalName,
          customerRif: invoicesTable.customerRif,
          outstandingBalanceMinor: invoicesTable.outstandingBalanceMinor,
        })
        .from(invoicesTable)
        .where(inArray(invoicesTable.id, [...ids]));
      for (const row of rows) {
        result.set(row.id, toInvoiceForReceipt(row));
      }
      return result;
    },

    async listIssuedInvoicesForReceipts(): Promise<readonly InvoiceForReceipt[]> {
      const rows = await db
        .select({
          id: invoicesTable.id,
          invoiceNumber: invoicesTable.invoiceNumber,
          status: invoicesTable.status,
          currency: invoicesTable.currency,
          customerId: invoicesTable.customerId,
          customerLegalName: invoicesTable.customerLegalName,
          customerRif: invoicesTable.customerRif,
          outstandingBalanceMinor: invoicesTable.outstandingBalanceMinor,
        })
        .from(invoicesTable)
        .where(eq(invoicesTable.status, "ISSUED"))
        .orderBy(asc(invoicesTable.invoiceNumber));
      return rows.map(toInvoiceForReceipt);
    },

    async listOutstandingInvoices(): Promise<readonly OutstandingInvoice[]> {
      const rows = await db
        .select()
        .from(invoicesTable)
        .where(
          and(eq(invoicesTable.status, "ISSUED"), gt(invoicesTable.outstandingBalanceMinor, 0)),
        )
        .orderBy(desc(invoicesTable.documentDate), desc(invoicesTable.invoiceNumber));
      if (rows.length === 0) return [];

      const linesByInvoiceId = await loadLinesForInvoices(
        db,
        rows.map((row) => row.id),
      );
      return rows.map((row) => {
        const stored = toStoredInvoice(row, linesByInvoiceId.get(row.id) ?? []);
        if (
          stored.invoiceNumber === null ||
          stored.customerLegalName === null ||
          stored.customerRif === null ||
          stored.outstandingBalance === null
        ) {
          throw new Error(`Issued invoice ${stored.id} is missing required snapshot fields`);
        }
        const totals = calculateIssuedInvoiceTotals(stored);
        return {
          id: stored.id,
          invoiceNumber: formatInvoiceNumber(stored.invoiceNumber),
          documentDate: stored.documentDate,
          customerId: stored.customerId,
          customerLegalName: stored.customerLegalName,
          customerRif: stored.customerRif,
          currency: stored.currency,
          total: totals.total,
          outstandingBalance: stored.outstandingBalance,
        };
      });
    },

    async lockInvoiceForReceipt(id: string, tx: DbTransaction): Promise<InvoiceForReceipt | null> {
      const [row] = await tx
        .select({
          id: invoicesTable.id,
          invoiceNumber: invoicesTable.invoiceNumber,
          status: invoicesTable.status,
          currency: invoicesTable.currency,
          customerId: invoicesTable.customerId,
          customerLegalName: invoicesTable.customerLegalName,
          customerRif: invoicesTable.customerRif,
          outstandingBalanceMinor: invoicesTable.outstandingBalanceMinor,
        })
        .from(invoicesTable)
        .where(eq(invoicesTable.id, id))
        .for("update");
      return row === undefined ? null : toInvoiceForReceipt(row);
    },

    async updateInvoiceOutstandingBalance(
      id: string,
      newBalanceMinor: number,
      tx: DbTransaction,
    ): Promise<void> {
      const [updated] = await tx
        .update(invoicesTable)
        .set({ outstandingBalanceMinor: newBalanceMinor, updatedAt: new Date() })
        .where(eq(invoicesTable.id, id))
        .returning({ id: invoicesTable.id });
      if (updated === undefined) {
        throw new Error(`Invoice ${id} vanished while updating outstanding balance`);
      }
    },

    async list(
      params: Parameters<InvoiceRepository["list"]>[0],
    ): Promise<{ items: StoredInvoice[]; total: number }> {
      const offset = (params.page - 1) * params.pageSize;
      const [rows, totalRows] = await Promise.all([
        db
          .select()
          .from(invoicesTable)
          .orderBy(desc(invoicesTable.documentDate), desc(invoicesTable.createdAt))
          .limit(params.pageSize)
          .offset(offset),
        db.select({ total: count() }).from(invoicesTable),
      ]);

      const linesByInvoiceId = await loadLinesForInvoices(
        db,
        rows.map((row) => row.id),
      );
      return {
        items: rows.map((row) => toStoredInvoice(row, linesByInvoiceId.get(row.id) ?? [])),
        total: Number(totalRows[0]?.total ?? 0),
      };
    },

    async count(): Promise<number> {
      const [row] = await db.select({ total: count() }).from(invoicesTable);
      return Number(row?.total ?? 0);
    },
  };
}
