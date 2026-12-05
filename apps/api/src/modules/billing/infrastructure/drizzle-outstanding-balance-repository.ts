import { and, eq, inArray, sum } from "drizzle-orm";
import type { Db } from "../../../db/client.ts";
import type { OutstandingBalanceRepository } from "../application/outstanding-balances.ts";
import { paymentsTable } from "./payments.table.ts";
import { receiptsTable } from "./receipts.table.ts";

/** Reads this module's own settlement rows to rebuild each document's settled amount. */
export function createDrizzleOutstandingBalanceRepository(db: Db): OutstandingBalanceRepository {
  return {
    async sumIssuedAppliedAmountsByInvoiceIds(invoiceIds: readonly string[]) {
      if (invoiceIds.length === 0) return new Map<string, number>();
      const rows = await db
        .select({
          documentId: receiptsTable.invoiceId,
          applied: sum(receiptsTable.appliedAmountMinor),
        })
        .from(receiptsTable)
        .where(
          and(
            eq(receiptsTable.status, "ISSUED"),
            inArray(receiptsTable.invoiceId, [...invoiceIds]),
          ),
        )
        .groupBy(receiptsTable.invoiceId);
      return new Map(rows.map((row) => [row.documentId, Number(row.applied ?? 0)]));
    },

    async sumIssuedAppliedAmountsByGoodsReceiptIds(goodsReceiptIds: readonly string[]) {
      if (goodsReceiptIds.length === 0) return new Map<string, number>();
      const rows = await db
        .select({
          documentId: paymentsTable.goodsReceiptId,
          applied: sum(paymentsTable.appliedAmountMinor),
        })
        .from(paymentsTable)
        .where(
          and(
            eq(paymentsTable.status, "ISSUED"),
            inArray(paymentsTable.goodsReceiptId, [...goodsReceiptIds]),
          ),
        )
        .groupBy(paymentsTable.goodsReceiptId);
      return new Map(rows.map((row) => [row.documentId, Number(row.applied ?? 0)]));
    },
  };
}
