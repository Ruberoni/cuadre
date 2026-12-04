import { type CalendarDate, err, isUuid, ok } from "@cuadre/shared-kernel";
import {
  type ReceiptValidationFailure,
  type UpdateDraftReceiptInput,
  validateReceiptUpdate,
} from "../domain/receipt.ts";
import type { EnrichedReceipt, ReceiptDeps } from "./receipt-repository.ts";

export type UpdateReceiptResult =
  | { readonly ok: true; readonly value: EnrichedReceipt }
  | { readonly ok: false; readonly error: "NOT_FOUND" | "DOCUMENT_NOT_DRAFT" }
  | ReceiptValidationFailure;

export async function updateReceiptUseCase(
  deps: ReceiptDeps,
  id: string,
  input: UpdateDraftReceiptInput,
  today: CalendarDate,
): Promise<UpdateReceiptResult> {
  if (!isUuid(id)) return err("NOT_FOUND");

  const validated = validateReceiptUpdate(input, today);
  if (!validated.ok) return validated;

  const updated = await deps.repository.updateDraft(id, validated.value);
  if (!updated.ok) return updated;

  const invoice = await deps.invoices.findInvoiceForReceipt(updated.value.invoiceId);
  if (invoice === null) {
    throw new Error(`Invoice ${updated.value.invoiceId} referenced by receipt ${id} not found`);
  }
  return ok({ receipt: updated.value, invoice });
}
