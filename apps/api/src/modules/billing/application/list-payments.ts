import type { EnrichedPayment, PaymentDeps, PaymentListParams } from "./payment-repository.ts";

export type ListPaymentsResult = {
  readonly items: readonly EnrichedPayment[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
};

export async function listPaymentsUseCase(
  deps: PaymentDeps,
  params: PaymentListParams,
): Promise<ListPaymentsResult> {
  const { items, total } = await deps.repository.list(params);
  const goodsReceiptIds = [...new Set(items.map((item) => item.goodsReceiptId))];
  const goodsReceiptsById =
    await deps.goodsReceipts.findGoodsReceiptsForPaymentsByIds(goodsReceiptIds);

  const enriched = items.map((payment): EnrichedPayment => {
    const goodsReceipt = goodsReceiptsById.get(payment.goodsReceiptId);
    if (goodsReceipt === undefined) {
      throw new Error(
        `Goods receipt ${payment.goodsReceiptId} referenced by payment ${payment.id} not found`,
      );
    }
    return { payment, goodsReceipt };
  });

  return {
    items: enriched,
    total,
    page: params.page,
    pageSize: params.pageSize,
  };
}
