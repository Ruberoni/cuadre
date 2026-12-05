import { err, isUuid, ok, type Result } from "@cuadre/shared-kernel";
import type { EnrichedPayment, PaymentDeps } from "./payment-repository.ts";

export type GetPaymentResult = Result<EnrichedPayment, "NOT_FOUND">;

export async function getPaymentUseCase(deps: PaymentDeps, id: string): Promise<GetPaymentResult> {
  if (!isUuid(id)) return err("NOT_FOUND");
  const payment = await deps.repository.findById(id);
  if (payment === null) return err("NOT_FOUND");

  const goodsReceipt = await deps.goodsReceipts.findGoodsReceiptForPayment(payment.goodsReceiptId);
  if (goodsReceipt === null) {
    throw new Error(
      `Goods receipt ${payment.goodsReceiptId} referenced by payment ${id} not found`,
    );
  }
  return ok({ payment, goodsReceipt });
}
