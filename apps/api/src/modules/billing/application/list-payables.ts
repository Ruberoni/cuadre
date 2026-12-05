import type { Money } from "@cuadre/shared-kernel";
import type { GoodsReceiptForPayment } from "../../purchasing/index.ts";
import { documentTotal, sumByCurrency } from "../domain/outstanding-balances.ts";
import {
  byDocumentDateThenNumber,
  type OutstandingBalanceDeps,
  type PayableBalanceRow,
} from "./outstanding-balances.ts";

type OpenGoodsReceipt = GoodsReceiptForPayment & { readonly outstandingBalance: Money };

/**
 * `Issued` goods receipts with something still to pay (PLAN → Billing: outstanding balances).
 * Draft receipts never have a balance, so they can never appear.
 */
function isOpenGoodsReceipt(receipt: GoodsReceiptForPayment): receipt is OpenGoodsReceipt {
  return (
    receipt.status === "ISSUED" &&
    receipt.outstandingBalance !== null &&
    receipt.outstandingBalance.minorUnits > 0
  );
}

/**
 * The goods-receipt list and the applied sums are two separate reads, so a payment issued between
 * them can make the derived total briefly larger than the receipt's own total (older balance, newer
 * settled sum). It is a read-only report and the next load corrects it; removing the window needs a
 * cross-module read model or a snapshot transaction.
 */
export async function listPayablesUseCase(deps: OutstandingBalanceDeps): Promise<{
  items: readonly PayableBalanceRow[];
  outstandingByCurrency: readonly Money[];
}> {
  const receipts = (await deps.goodsReceipts.listIssuedGoodsReceiptsForPayments()).filter(
    isOpenGoodsReceipt,
  );
  const settled = await deps.repository.sumIssuedAppliedAmountsByGoodsReceiptIds(
    receipts.map((receipt) => receipt.id),
  );

  const items = receipts.map((receipt) => ({
    goodsReceiptId: receipt.id,
    supplierInvoiceNumber: receipt.supplierInvoiceNumber,
    documentDate: receipt.documentDate,
    supplierName: receipt.supplierName,
    supplierRif: receipt.supplierRif,
    currency: receipt.currency,
    total: documentTotal(receipt.outstandingBalance, settled.get(receipt.id) ?? 0),
    outstandingBalance: receipt.outstandingBalance,
  }));
  items.sort((a, b) =>
    byDocumentDateThenNumber(
      { documentDate: a.documentDate, number: a.supplierInvoiceNumber },
      { documentDate: b.documentDate, number: b.supplierInvoiceNumber },
    ),
  );

  return {
    items,
    outstandingByCurrency: sumByCurrency(items.map((item) => item.outstandingBalance)),
  };
}
