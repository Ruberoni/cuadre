import type { Currency, Money } from "@cuadre/shared-kernel";
import type { InvoiceForReceipt } from "../../sales/index.ts";
import type { PaymentGoodsReceiptPort } from "./payment-repository.ts";

export type ReceivableBalanceRow = {
  readonly invoiceId: string;
  readonly invoiceNumber: string;
  readonly documentDate: string;
  readonly customerName: string;
  readonly customerRif: string;
  readonly currency: Currency;
  readonly total: Money;
  readonly outstandingBalance: Money;
};

export type PayableBalanceRow = {
  readonly goodsReceiptId: string;
  readonly supplierInvoiceNumber: string;
  readonly documentDate: string;
  readonly supplierName: string;
  readonly supplierRif: string;
  readonly currency: Currency;
  readonly total: Money;
  readonly outstandingBalance: Money;
};

/** Only `billing` tables; the document data arrives through the sales/purchasing public ports. */
export type OutstandingBalanceRepository = {
  /** Sum of `applied_amount_minor` of the issued receipts of each invoice, in the invoice currency. */
  sumIssuedAppliedAmountsByInvoiceIds(
    invoiceIds: readonly string[],
  ): Promise<ReadonlyMap<string, number>>;
  /** Sum of `applied_amount_minor` of the issued payments of each goods receipt, in its currency. */
  sumIssuedAppliedAmountsByGoodsReceiptIds(
    goodsReceiptIds: readonly string[],
  ): Promise<ReadonlyMap<string, number>>;
};

/** The issued invoices billing reads through the sales public API (ADR-001). */
type ReceivableInvoicePort = {
  listIssuedInvoicesForReceipts(): Promise<readonly InvoiceForReceipt[]>;
};

export type OutstandingBalanceDeps = {
  readonly repository: OutstandingBalanceRepository;
  readonly invoices: ReceivableInvoicePort;
  readonly goodsReceipts: Pick<PaymentGoodsReceiptPort, "listIssuedGoodsReceiptsForPayments">;
};

/** Oldest document first: the balance open the longest is the one to look at first. */
export function byDocumentDateThenNumber(
  a: { readonly documentDate: string; readonly number: string },
  b: { readonly documentDate: string; readonly number: string },
): number {
  const byDate = a.documentDate.localeCompare(b.documentDate);
  return byDate !== 0 ? byDate : a.number.localeCompare(b.number);
}
