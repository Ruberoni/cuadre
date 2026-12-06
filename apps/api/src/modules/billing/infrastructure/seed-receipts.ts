import { addDays, type CalendarDate } from "@cuadre/shared-kernel";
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
 * Seeds a realistic partial USD receipt (charging 3% IGTF on top) against the first issued USD
 * invoice with an outstanding balance. Dated in the past so today's BCV rate stays unfrozen.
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
    (inv) =>
      inv.currency === "USD" &&
      inv.outstandingBalance !== null &&
      inv.outstandingBalance.minorUnits >= 200,
  );
  if (target === undefined || target.outstandingBalance === null) return 0;

  const receiptDeps: ReceiptDeps = {
    repository: deps.repository,
    invoices: deps.invoices,
  };

  // Record a partial USD receipt dated 5 days ago for half of the invoice's balance.
  const partialMinor = Math.floor(target.outstandingBalance.minorUnits / 2);
  const created = await createReceiptUseCase(
    receiptDeps,
    {
      invoiceId: target.id,
      documentDate: addDays(today, -5),
      currency: "USD",
      amountMinor: partialMinor,
    },
    today,
  );
  if (!created.ok) {
    throw new Error(`Demo receipt failed validation: ${JSON.stringify(created)}`);
  }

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
  if (!issued.ok) {
    await deps.repository.deleteDraft(created.value.receipt.id);
    throw new Error(`Demo receipt failed issue: ${JSON.stringify(issued)}`);
  }
  return 1;
}
