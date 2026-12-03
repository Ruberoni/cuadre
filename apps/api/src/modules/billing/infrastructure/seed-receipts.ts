import type { CalendarDate } from "@cuadre/shared-kernel";
import type { Db } from "../../../db/client.ts";
import { createReceiptUseCase } from "../application/create-receipt.ts";
import { issueReceiptUseCase } from "../application/issue-receipt.ts";
import type {
  ReceiptDeps,
  ReceiptExchangeRatesPort,
  ReceiptInvoicePort,
  ReceiptRepository,
} from "../application/receipt-repository.ts";

/**
 * Seeds a realistic partial receipt against the first issued invoice with an outstanding balance.
 * Idempotent: skips if any receipts already exist.
 */
export async function seedReceipts(
  deps: {
    readonly db: Db;
    readonly repository: ReceiptRepository;
    readonly invoices: ReceiptInvoicePort & {
      listIssuedInvoicesForReceipts(): Promise<
        readonly {
          readonly id: string;
          readonly currency: "USD" | "VES";
          readonly outstandingBalance: { readonly minorUnits: number } | null;
        }[]
      >;
    };
    readonly exchangeRates: ReceiptExchangeRatesPort;
    readonly igtfRatePercent: number;
  },
  today: CalendarDate,
): Promise<number> {
  if ((await deps.repository.count()) > 0) return 0;

  const issuedInvoices = await deps.invoices.listIssuedInvoicesForReceipts();
  const target = issuedInvoices.find(
    (inv) => inv.outstandingBalance !== null && inv.outstandingBalance.minorUnits >= 200,
  );
  if (target === undefined || target.outstandingBalance === null) return 0;

  const receiptDeps: ReceiptDeps = {
    repository: deps.repository,
    invoices: deps.invoices,
  };

  // Record a partial receipt for half of the invoice's balance in its currency.
  const partialMinor = Math.floor(target.outstandingBalance.minorUnits / 2);
  const created = await createReceiptUseCase(
    receiptDeps,
    {
      invoiceId: target.id,
      documentDate: today,
      currency: target.currency,
      amountMinor: partialMinor,
    },
    today,
  );
  if (!created.ok) return 0;

  const issued = await issueReceiptUseCase(
    {
      ...receiptDeps,
      db: deps.db,
      exchangeRates: deps.exchangeRates,
      igtfRatePercent: deps.igtfRatePercent,
    },
    created.value.receipt.id,
    today,
  );
  return issued.ok ? 1 : 0;
}
