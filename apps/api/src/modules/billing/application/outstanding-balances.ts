import type { Currency, Money } from "@cuadre/shared-kernel";
import type { GoodsReceiptForPayment } from "../../purchasing/index.ts";
import type { InvoiceForReceipt } from "../../sales/index.ts";
import { documentTotal, sumByCurrency } from "../domain/outstanding-balances.ts";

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

export type OutstandingBalanceDeps = {
  readonly repository: OutstandingBalanceRepository;
  readonly invoices: Pick<InvoicePort, "listIssuedInvoicesForReceipts">;
  readonly goodsReceipts: Pick<GoodsReceiptPort, "listIssuedGoodsReceiptsForPayments">;
};

type InvoicePort = {
  listIssuedInvoicesForReceipts(): Promise<readonly InvoiceForReceipt[]>;
};
type GoodsReceiptPort = {
  listIssuedGoodsReceiptsForPayments(): Promise<readonly GoodsReceiptForPayment[]>;
};

type OpenInvoice = InvoiceForReceipt & {
  readonly invoiceNumber: string;
  readonly customerLegalName: string;
  readonly customerRif: string;
  readonly outstandingBalance: Money;
};

type OpenGoodsReceipt = GoodsReceiptForPayment & { readonly outstandingBalance: Money };

/**
 * `Issued` documents with something still to settle (PLAN → Billing: outstanding balances).
 * Draft documents never have a balance, so they can never appear.
 */
function isOpenInvoice(invoice: InvoiceForReceipt): invoice is OpenInvoice {
  return (
    invoice.status === "ISSUED" &&
    invoice.invoiceNumber !== null &&
    invoice.customerLegalName !== null &&
    invoice.customerRif !== null &&
    invoice.outstandingBalance !== null &&
    invoice.outstandingBalance.minorUnits > 0
  );
}

function isOpenGoodsReceipt(receipt: GoodsReceiptForPayment): receipt is OpenGoodsReceipt {
  return (
    receipt.status === "ISSUED" &&
    receipt.outstandingBalance !== null &&
    receipt.outstandingBalance.minorUnits > 0
  );
}

/** Oldest document first: the balance open the longest is the one to look at first. */
function byDocumentDateThenNumber(
  a: { readonly documentDate: string; readonly number: string },
  b: { readonly documentDate: string; readonly number: string },
): number {
  const byDate = a.documentDate.localeCompare(b.documentDate);
  return byDate !== 0 ? byDate : a.number.localeCompare(b.number);
}

export async function listReceivablesUseCase(deps: OutstandingBalanceDeps): Promise<{
  items: readonly ReceivableBalanceRow[];
  outstandingByCurrency: readonly Money[];
}> {
  const invoices = (await deps.invoices.listIssuedInvoicesForReceipts()).filter(isOpenInvoice);
  const settled = await deps.repository.sumIssuedAppliedAmountsByInvoiceIds(
    invoices.map((invoice) => invoice.id),
  );

  const items = invoices.map((invoice) => ({
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    documentDate: invoice.documentDate,
    customerName: invoice.customerLegalName,
    customerRif: invoice.customerRif,
    currency: invoice.currency,
    total: documentTotal(invoice.outstandingBalance, settled.get(invoice.id) ?? 0),
    outstandingBalance: invoice.outstandingBalance,
  }));
  items.sort((a, b) =>
    byDocumentDateThenNumber(
      { documentDate: a.documentDate, number: a.invoiceNumber },
      { documentDate: b.documentDate, number: b.invoiceNumber },
    ),
  );

  return {
    items,
    outstandingByCurrency: sumByCurrency(items.map((item) => item.outstandingBalance)),
  };
}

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
