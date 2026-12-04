import {
  err,
  money,
  ok,
  parseCalendarDate,
  parseRate,
  type Rate,
  type Result,
  rateToString,
} from "@cuadre/shared-kernel";
import { and, count, desc, eq, type SQL } from "drizzle-orm";
import type { Db, DbTransaction } from "../../../db/client.ts";
import type { ReceiptListParams, ReceiptRepository } from "../application/receipt-repository.ts";
import type {
  StoredReceipt,
  ValidatedDraftReceipt,
  ValidatedReceiptUpdate,
} from "../domain/receipt.ts";
import { receiptsTable } from "./receipts.table.ts";

function toStoredReceipt(row: typeof receiptsTable.$inferSelect): StoredReceipt {
  const documentDate = parseCalendarDate(row.documentDate);
  const amount = money(row.amountMinor, row.currency);
  if (!documentDate.ok || !amount.ok) {
    throw new Error(`Corrupt receipt ${row.id} in database`);
  }

  let frozenRate: Rate | null = null;
  if (row.frozenRate !== null) {
    const parsedRate = parseRate(row.frozenRate);
    if (!parsedRate.ok) {
      throw new Error(`Corrupt frozenRate on receipt ${row.id}`);
    }
    frozenRate = parsedRate.value;
  }

  let igtf: StoredReceipt["igtf"] = null;
  if (row.igtfMinor !== null) {
    const parsed = money(row.igtfMinor, row.currency);
    if (!parsed.ok) throw new Error(`Corrupt igtfMinor on receipt ${row.id}`);
    igtf = parsed.value;
  }

  let totalPaid: StoredReceipt["totalPaid"] = null;
  if (row.totalPaidMinor !== null) {
    const parsed = money(row.totalPaidMinor, row.currency);
    if (!parsed.ok) throw new Error(`Corrupt totalPaidMinor on receipt ${row.id}`);
    totalPaid = parsed.value;
  }

  return {
    id: row.id,
    invoiceId: row.invoiceId,
    customerId: row.customerId,
    documentDate: documentDate.value,
    currency: row.currency,
    amount: amount.value,
    status: row.status,
    frozenRate,
    appliedAmountMinor: row.appliedAmountMinor,
    igtfRatePercent: row.igtfRatePercent,
    igtf,
    totalPaid,
  };
}

export function createDrizzleReceiptRepository(db: Db): ReceiptRepository {
  return {
    async insert(receipt: ValidatedDraftReceipt, customerId: string): Promise<StoredReceipt> {
      const [inserted] = await db
        .insert(receiptsTable)
        .values({
          invoiceId: receipt.invoiceId,
          customerId,
          documentDate: receipt.documentDate,
          currency: receipt.currency,
          amountMinor: receipt.amount.minorUnits,
          status: "DRAFT",
        })
        .returning();
      if (inserted === undefined) {
        throw new Error("Insert receipt returned no row");
      }
      return toStoredReceipt(inserted);
    },

    async updateDraft(
      id: string,
      receipt: ValidatedReceiptUpdate,
    ): Promise<Result<StoredReceipt, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">> {
      const updated = await db
        .update(receiptsTable)
        .set({
          documentDate: receipt.documentDate,
          currency: receipt.currency,
          amountMinor: receipt.amount.minorUnits,
          updatedAt: new Date(),
        })
        .where(and(eq(receiptsTable.id, id), eq(receiptsTable.status, "DRAFT")))
        .returning();
      const row = updated[0];
      if (row !== undefined) {
        return ok(toStoredReceipt(row));
      }
      const existing = await this.findById(id);
      if (existing === null) return err("NOT_FOUND");
      return err("DOCUMENT_NOT_DRAFT");
    },

    async deleteDraft(id: string): Promise<Result<true, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">> {
      const deleted = await db
        .delete(receiptsTable)
        .where(and(eq(receiptsTable.id, id), eq(receiptsTable.status, "DRAFT")))
        .returning({ id: receiptsTable.id });
      if (deleted.length > 0) return ok(true);
      const existing = await this.findById(id);
      if (existing === null) return err("NOT_FOUND");
      return err("DOCUMENT_NOT_DRAFT");
    },

    async lockForIssue(id: string, tx: DbTransaction): Promise<StoredReceipt | null> {
      const [row] = await tx
        .select()
        .from(receiptsTable)
        .where(eq(receiptsTable.id, id))
        .for("update");
      return row === undefined ? null : toStoredReceipt(row);
    },

    async markIssued(params, tx: DbTransaction): Promise<StoredReceipt> {
      const [updated] = await tx
        .update(receiptsTable)
        .set({
          status: "ISSUED",
          frozenRate: rateToString(params.frozenRate),
          appliedAmountMinor: params.appliedAmount.minorUnits,
          igtfRatePercent: params.igtfRatePercent,
          igtfMinor: params.igtf.minorUnits,
          totalPaidMinor: params.totalPaid.minorUnits,
          updatedAt: new Date(),
        })
        .where(eq(receiptsTable.id, params.id))
        .returning();
      if (updated === undefined) {
        throw new Error(`Receipt ${params.id} vanished during issue`);
      }
      return toStoredReceipt(updated);
    },

    async findById(id: string): Promise<StoredReceipt | null> {
      const [row] = await db.select().from(receiptsTable).where(eq(receiptsTable.id, id));
      return row === undefined ? null : toStoredReceipt(row);
    },

    async list(params: ReceiptListParams): Promise<{ items: StoredReceipt[]; total: number }> {
      const offset = (params.page - 1) * params.pageSize;
      const whereClause: SQL | undefined =
        params.invoiceId === undefined ? undefined : eq(receiptsTable.invoiceId, params.invoiceId);

      const [rows, totalRows] = await Promise.all([
        db
          .select()
          .from(receiptsTable)
          .where(whereClause)
          .orderBy(desc(receiptsTable.documentDate), desc(receiptsTable.createdAt))
          .limit(params.pageSize)
          .offset(offset),
        db.select({ total: count() }).from(receiptsTable).where(whereClause),
      ]);

      return {
        items: rows.map(toStoredReceipt),
        total: Number(totalRows[0]?.total ?? 0),
      };
    },

    async count(): Promise<number> {
      const [row] = await db.select({ total: count() }).from(receiptsTable);
      return Number(row?.total ?? 0);
    },
  };
}
