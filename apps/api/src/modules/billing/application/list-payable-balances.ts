import type { Result } from "@cuadre/shared-kernel";
import {
  type OutstandingBalanceEntry,
  type OutstandingBalancesSummary,
  summarizeOutstandingBalances,
} from "../domain/outstanding-balance.ts";
import type { PayableBalancesPort } from "./outstanding-balance-ports.ts";

export async function listPayableBalancesUseCase(
  port: PayableBalancesPort,
): Promise<Result<OutstandingBalancesSummary, "AMOUNT_OUT_OF_RANGE">> {
  const goodsReceipts = await port.listOutstandingGoodsReceipts();
  const entries: OutstandingBalanceEntry[] = goodsReceipts.map((receipt) => ({
    id: receipt.id,
    documentNumber: receipt.supplierInvoiceNumber,
    documentDate: receipt.documentDate,
    partner: {
      id: receipt.supplierId,
      rif: receipt.supplierRif,
      name: receipt.supplierName,
    },
    currency: receipt.currency,
    total: receipt.total,
    outstandingBalance: receipt.outstandingBalance,
  }));
  return summarizeOutstandingBalances(entries);
}
