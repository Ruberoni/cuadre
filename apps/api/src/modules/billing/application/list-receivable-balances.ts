import type { Result } from "@cuadre/shared-kernel";
import {
  type OutstandingBalanceEntry,
  type OutstandingBalancesSummary,
  summarizeOutstandingBalances,
} from "../domain/outstanding-balance.ts";
import type { ReceivableBalancesPort } from "./outstanding-balance-ports.ts";

export async function listReceivableBalancesUseCase(
  port: ReceivableBalancesPort,
): Promise<Result<OutstandingBalancesSummary, "AMOUNT_OUT_OF_RANGE">> {
  const invoices = await port.listOutstandingInvoices();
  const entries: OutstandingBalanceEntry[] = invoices.map((invoice) => ({
    id: invoice.id,
    documentNumber: invoice.invoiceNumber,
    documentDate: invoice.documentDate,
    partner: {
      id: invoice.customerId,
      rif: invoice.customerRif,
      name: invoice.customerLegalName,
    },
    currency: invoice.currency,
    total: invoice.total,
    outstandingBalance: invoice.outstandingBalance,
  }));
  return summarizeOutstandingBalances(entries);
}
