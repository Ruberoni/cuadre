import { type CalendarDate, err, ok } from "@cuadre/shared-kernel";
import {
  type DraftReceiptInput,
  type ReceiptValidationFailure,
  validateDraftReceipt,
} from "../domain/receipt.ts";
import type { EnrichedReceipt, ReceiptDeps } from "./receipt-repository.ts";

export type CreateReceiptResult =
  | { readonly ok: true; readonly value: EnrichedReceipt }
  | { readonly ok: false; readonly error: "INVOICE_NOT_ISSUED" }
  | ReceiptValidationFailure;

export async function createReceiptUseCase(
  deps: ReceiptDeps,
  input: DraftReceiptInput,
  today: CalendarDate,
): Promise<CreateReceiptResult> {
  const validated = validateDraftReceipt(input, today);
  if (!validated.ok) return validated;

  const invoice = await deps.invoices.findInvoiceForReceipt(validated.value.invoiceId);
  if (invoice === null) {
    return {
      ok: false,
      error: "VALIDATION_ERROR",
      issues: [{ field: "invoiceId", code: "NOT_FOUND" }],
    };
  }
  if (invoice.status !== "ISSUED") {
    return err("INVOICE_NOT_ISSUED");
  }

  const stored = await deps.repository.insert(validated.value, invoice.customerId);
  return ok({ receipt: stored, invoice });
}
