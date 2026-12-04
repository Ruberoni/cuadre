import { type CalendarDate, err, ok } from "@cuadre/shared-kernel";
import {
  type DraftPaymentInput,
  type PaymentValidationFailure,
  validateDraftPayment,
} from "../domain/payment.ts";
import type { EnrichedPayment, PaymentDeps } from "./payment-repository.ts";

export type CreatePaymentResult =
  | { readonly ok: true; readonly value: EnrichedPayment }
  | { readonly ok: false; readonly error: "GOODS_RECEIPT_NOT_ISSUED" }
  | PaymentValidationFailure;

export async function createPaymentUseCase(
  deps: PaymentDeps,
  input: DraftPaymentInput,
  today: CalendarDate,
): Promise<CreatePaymentResult> {
  const validated = validateDraftPayment(input, today);
  if (!validated.ok) return validated;

  const goodsReceipt = await deps.goodsReceipts.findGoodsReceiptForPayment(
    validated.value.goodsReceiptId,
  );
  if (goodsReceipt === null) {
    return {
      ok: false,
      error: "VALIDATION_ERROR",
      issues: [{ field: "goodsReceiptId", code: "NOT_FOUND" }],
    };
  }
  if (goodsReceipt.status !== "ISSUED") {
    return err("GOODS_RECEIPT_NOT_ISSUED");
  }

  const stored = await deps.repository.insert(validated.value);
  return ok({ payment: stored, goodsReceipt });
}
