import type { Money } from "@cuadre/shared-kernel";
import type { InvoiceForReceipt } from "../../sales/index.ts";
import { documentTotal, sumByCurrency } from "../domain/outstanding-balances.ts";
import {
  byDocumentDateThenNumber,
  type OutstandingBalanceDeps,
  type ReceivableBalanceRow,
} from "./outstanding-balances.ts";

type OpenInvoice = InvoiceForReceipt & {
  readonly invoiceNumber: string;
  readonly customerLegalName: string;
  readonly customerRif: string;
  readonly outstandingBalance: Money;
};

/**
 * `Issued` invoices with something still to collect (PLAN → Billing: outstanding balances).
 * Draft invoices never have a balance, so they can never appear.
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

/**
 * The invoice list and the applied sums are two separate reads, so a receipt issued between them
 * can make the derived total briefly larger than the invoice's own total (older balance, newer
 * settled sum). It is a read-only report and the next load corrects it; removing the window needs a
 * cross-module read model or a snapshot transaction.
 */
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
