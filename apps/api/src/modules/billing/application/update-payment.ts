import { type CalendarDate, err, isUuid, ok } from "@cuadre/shared-kernel";
import {
  type PaymentValidationFailure,
  type UpdateDraftPaymentInput,
  validatePaymentUpdate,
} from "../domain/payment.ts";
import type { EnrichedPayment, PaymentDeps } from "./payment-repository.ts";

export type UpdatePaymentResult =
  | { readonly ok: true; readonly value: EnrichedPayment }
  | { readonly ok: false; readonly error: "NOT_FOUND" | "DOCUMENT_NOT_DRAFT" }
  | PaymentValidationFailure;

export async function updatePaymentUseCase(
  deps: PaymentDeps,
  id: string,
  input: UpdateDraftPaymentInput,
  today: CalendarDate,
): Promise<UpdatePaymentResult> {
  if (!isUuid(id)) return err("NOT_FOUND");

  const validated = validatePaymentUpdate(input, today);
  if (!validated.ok) return validated;

  const updated = await deps.repository.updateDraft(id, validated.value);
  if (!updated.ok) return updated;

  const goodsReceipt = await deps.goodsReceipts.findGoodsReceiptForPayment(
    updated.value.goodsReceiptId,
  );
  if (goodsReceipt === null) {
    throw new Error(`Goods receipt ${updated.value.goodsReceiptId} of payment ${id} not found`);
  }
  return ok({ payment: updated.value, goodsReceipt });
}
