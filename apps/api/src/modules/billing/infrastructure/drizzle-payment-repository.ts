import {
  err,
  money,
  ok,
  parseCalendarDate,
  parseRate,
  type Result,
  rateToString,
} from "@cuadre/shared-kernel";
import { and, count, desc, eq, type SQL } from "drizzle-orm";
import type { Db, DbTransaction } from "../../../db/client.ts";
import type { PaymentListParams, PaymentRepository } from "../application/payment-repository.ts";
import type {
  StoredPayment,
  ValidatedDraftPayment,
  ValidatedPaymentUpdate,
} from "../domain/payment.ts";
import { paymentsTable } from "./payments.table.ts";

function toStoredPayment(row: typeof paymentsTable.$inferSelect): StoredPayment {
  const documentDate = parseCalendarDate(row.documentDate);
  const amount = money(row.amountMinor, row.currency);
  if (!documentDate.ok || !amount.ok) {
    throw new Error(`Corrupt payment ${row.id} in database`);
  }

  let frozenRate: StoredPayment["frozenRate"] = null;
  if (row.frozenRate !== null) {
    const parsedRate = parseRate(row.frozenRate);
    if (!parsedRate.ok) {
      throw new Error(`Corrupt frozenRate on payment ${row.id}`);
    }
    frozenRate = parsedRate.value;
  }

  if (row.status === "DRAFT" && row.appliedAmountMinor !== null) {
    throw new Error(`Draft payment ${row.id} has an applied amount`);
  }
  if (row.status === "ISSUED" && (row.appliedAmountMinor === null || row.appliedAmountMinor <= 0)) {
    throw new Error(`Issued payment ${row.id} has no applied amount`);
  }

  return {
    id: row.id,
    goodsReceiptId: row.goodsReceiptId,
    documentDate: documentDate.value,
    currency: row.currency,
    amount: amount.value,
    status: row.status,
    frozenRate,
    appliedAmountMinor: row.appliedAmountMinor,
  };
}

export function createDrizzlePaymentRepository(db: Db): PaymentRepository {
  return {
    async insert(payment: ValidatedDraftPayment): Promise<StoredPayment> {
      const [inserted] = await db
        .insert(paymentsTable)
        .values({
          goodsReceiptId: payment.goodsReceiptId,
          documentDate: payment.documentDate,
          currency: payment.currency,
          amountMinor: payment.amount.minorUnits,
          status: "DRAFT",
        })
        .returning();
      if (inserted === undefined) {
        throw new Error("Insert payment returned no row");
      }
      return toStoredPayment(inserted);
    },

    async updateDraft(
      id: string,
      payment: ValidatedPaymentUpdate,
    ): Promise<Result<StoredPayment, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">> {
      const updated = await db
        .update(paymentsTable)
        .set({
          documentDate: payment.documentDate,
          currency: payment.currency,
          amountMinor: payment.amount.minorUnits,
          updatedAt: new Date(),
        })
        .where(and(eq(paymentsTable.id, id), eq(paymentsTable.status, "DRAFT")))
        .returning();
      const row = updated[0];
      if (row !== undefined) {
        return ok(toStoredPayment(row));
      }
      const existing = await this.findById(id);
      if (existing === null) return err("NOT_FOUND");
      return err("DOCUMENT_NOT_DRAFT");
    },

    async deleteDraft(id: string): Promise<Result<true, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">> {
      const deleted = await db
        .delete(paymentsTable)
        .where(and(eq(paymentsTable.id, id), eq(paymentsTable.status, "DRAFT")))
        .returning({ id: paymentsTable.id });
      if (deleted.length > 0) return ok(true);
      const existing = await this.findById(id);
      if (existing === null) return err("NOT_FOUND");
      return err("DOCUMENT_NOT_DRAFT");
    },

    async lockForIssue(id: string, tx: DbTransaction): Promise<StoredPayment | null> {
      const [row] = await tx
        .select()
        .from(paymentsTable)
        .where(eq(paymentsTable.id, id))
        .for("update");
      return row === undefined ? null : toStoredPayment(row);
    },

    async markIssued(params, tx: DbTransaction): Promise<StoredPayment> {
      const [updated] = await tx
        .update(paymentsTable)
        .set({
          status: "ISSUED",
          frozenRate: rateToString(params.frozenRate),
          appliedAmountMinor: params.appliedAmount.minorUnits,
          updatedAt: new Date(),
        })
        .where(eq(paymentsTable.id, params.id))
        .returning();
      if (updated === undefined) {
        throw new Error(`Payment ${params.id} vanished during issue`);
      }
      return toStoredPayment(updated);
    },

    async findById(id: string): Promise<StoredPayment | null> {
      const [row] = await db.select().from(paymentsTable).where(eq(paymentsTable.id, id));
      return row === undefined ? null : toStoredPayment(row);
    },

    async list(params: PaymentListParams): Promise<{ items: StoredPayment[]; total: number }> {
      const offset = (params.page - 1) * params.pageSize;
      const whereClause: SQL | undefined =
        params.goodsReceiptId === undefined
          ? undefined
          : eq(paymentsTable.goodsReceiptId, params.goodsReceiptId);

      const [rows, totalRows] = await Promise.all([
        db
          .select()
          .from(paymentsTable)
          .where(whereClause)
          .orderBy(desc(paymentsTable.documentDate), desc(paymentsTable.createdAt))
          .limit(params.pageSize)
          .offset(offset),
        db.select({ total: count() }).from(paymentsTable).where(whereClause),
      ]);

      return {
        items: rows.map(toStoredPayment),
        total: Number(totalRows[0]?.total ?? 0),
      };
    },

    async count(): Promise<number> {
      const [row] = await db.select({ total: count() }).from(paymentsTable);
      return Number(row?.total ?? 0);
    },
  };
}
