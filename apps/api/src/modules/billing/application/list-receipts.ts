import type { EnrichedReceipt, ReceiptDeps, ReceiptListParams } from "./receipt-repository.ts";

export type ListReceiptsResult = {
  readonly items: readonly EnrichedReceipt[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
};

export async function listReceiptsUseCase(
  deps: ReceiptDeps,
  params: ReceiptListParams,
): Promise<ListReceiptsResult> {
  const { items, total } = await deps.repository.list(params);
  const invoiceIds = [...new Set(items.map((item) => item.invoiceId))];
  const invoicesById = await deps.invoices.findInvoicesForReceiptsByIds(invoiceIds);

  const enriched = items.map((receipt): EnrichedReceipt => {
    const invoice = invoicesById.get(receipt.invoiceId);
    if (invoice === undefined) {
      throw new Error(`Invoice ${receipt.invoiceId} referenced by receipt ${receipt.id} not found`);
    }
    return { receipt, invoice };
  });

  return {
    items: enriched,
    total,
    page: params.page,
    pageSize: params.pageSize,
  };
}
