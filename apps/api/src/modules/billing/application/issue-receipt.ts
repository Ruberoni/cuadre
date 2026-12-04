import {
  type CalendarDate,
  err,
  type IssuePreconditionFailure,
  isUuid,
  ok,
} from "@cuadre/shared-kernel";
import type { Db } from "../../../db/client.ts";
import { issueDocument } from "../../../shared/issue-document.ts";
import type { InvoiceForReceipt } from "../../sales/index.ts";
import {
  applyReceiptToBalance,
  calculateReceiptSettlement,
  type ReceiptValidationFailure,
  type StoredReceipt,
  validateReceiptIssuePreconditions,
} from "../domain/receipt.ts";
import type {
  EnrichedReceipt,
  ReceiptDeps,
  ReceiptExchangeRatesPort,
} from "./receipt-repository.ts";

export type IssueReceiptResult =
  | { readonly ok: true; readonly value: EnrichedReceipt }
  | {
      readonly ok: false;
      readonly error:
        | "NOT_FOUND"
        | "DOCUMENT_NOT_DRAFT"
        | "EMPTY_DOCUMENT"
        | "INVOICE_NOT_ISSUED"
        | "RECEIPT_EXCEEDS_BALANCE";
    }
  | {
      readonly ok: false;
      readonly error: "MISSING_EXCHANGE_RATE";
      readonly date: CalendarDate;
    }
  | {
      readonly ok: false;
      readonly error: "VALIDATION_ERROR";
      readonly issues: readonly { field: string; code: string }[];
    };

/**
 * Issues a receipt in one transaction (ADR-006, ADR-008, ADR-013):
 * 1. Locks the receipt `FOR UPDATE`, validates preconditions, and locks the invoice `FOR UPDATE`.
 * 2. Freezes the BCV rate for `DocumentDate`.
 * 3. Computes applied amount and IGTF (on top, USD only).
 * 4. Checks `appliedAmount <= outstandingBalance` (`RECEIPT_EXCEEDS_BALANCE` aborts tx and rolls back rate freeze).
 * 5. Updates the invoice's `outstandingBalanceMinor` and marks the receipt `ISSUED`.
 */
export async function issueReceiptUseCase(
  deps: ReceiptDeps & {
    readonly db: Db;
    readonly exchangeRates: ReceiptExchangeRatesPort;
    readonly igtfRatePercent: number;
  },
  id: string,
  today: CalendarDate,
): Promise<IssueReceiptResult> {
  if (!isUuid(id)) return err("NOT_FOUND");

  const issued = await issueDocument<
    {
      readonly documentDate: CalendarDate;
      readonly receipt: StoredReceipt;
      readonly invoice: InvoiceForReceipt & {
        readonly outstandingBalance: NonNullable<InvoiceForReceipt["outstandingBalance"]>;
      };
    },
    EnrichedReceipt,
    | { readonly ok: false; readonly error: "NOT_FOUND" | "INVOICE_NOT_ISSUED" }
    | IssuePreconditionFailure,
    { readonly ok: false; readonly error: "RECEIPT_EXCEEDS_BALANCE" } | ReceiptValidationFailure
  >({
    db: deps.db,
    today,
    lookupAndFreezeForDate: deps.exchangeRates.lookupAndFreezeForDate,
    lockAndValidate: async (tx, currentToday) => {
      const receipt = await deps.repository.lockForIssue(id, tx);
      if (receipt === null) return err("NOT_FOUND");

      const preconditions = validateReceiptIssuePreconditions(receipt, currentToday);
      if (!preconditions.ok) return preconditions;

      const invoice = await deps.invoices.lockInvoiceForReceipt(receipt.invoiceId, tx);
      if (invoice === null) return err("NOT_FOUND");
      if (invoice.status !== "ISSUED" || invoice.outstandingBalance === null) {
        return err("INVOICE_NOT_ISSUED");
      }

      return ok({
        documentDate: receipt.documentDate,
        receipt,
        invoice: {
          ...invoice,
          outstandingBalance: invoice.outstandingBalance,
        },
      });
    },
    persistIssued: async (locked, frozenRate, tx) => {
      const settlement = calculateReceiptSettlement({
        amount: locked.receipt.amount,
        invoiceCurrency: locked.invoice.currency,
        frozenRate,
        igtfRatePercent: deps.igtfRatePercent,
      });
      if (!settlement.ok) {
        return {
          ok: false,
          error: "VALIDATION_ERROR",
          issues: [{ field: "amountMinor", code: "OUT_OF_RANGE" }],
        };
      }

      const nextBalance = applyReceiptToBalance({
        outstandingBalance: locked.invoice.outstandingBalance,
        appliedAmount: settlement.value.appliedAmount,
      });
      if (!nextBalance.ok) {
        if (nextBalance.error === "RECEIPT_EXCEEDS_BALANCE") {
          return err("RECEIPT_EXCEEDS_BALANCE");
        }
        return {
          ok: false,
          error: "VALIDATION_ERROR",
          issues: [{ field: "amountMinor", code: "OUT_OF_RANGE" }],
        };
      }

      await deps.invoices.updateInvoiceOutstandingBalance(
        locked.invoice.id,
        nextBalance.value.minorUnits,
        tx,
      );

      const stored = await deps.repository.markIssued(
        {
          id: locked.receipt.id,
          frozenRate,
          appliedAmount: settlement.value.appliedAmount,
          igtfRatePercent: settlement.value.igtfRatePercent,
          igtf: settlement.value.igtf,
          totalPaid: settlement.value.totalPaid,
        },
        tx,
      );

      return ok({
        receipt: stored,
        invoice: {
          ...locked.invoice,
          outstandingBalance: nextBalance.value,
        },
      });
    },
  });

  if (!issued.ok) {
    return issued as IssueReceiptResult;
  }
  return ok(issued.value);
}
