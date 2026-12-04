import { err, isUuid, ok, type Result } from "@cuadre/shared-kernel";
import type { EnrichedReceipt, ReceiptDeps } from "./receipt-repository.ts";

export type GetReceiptResult = Result<EnrichedReceipt, "NOT_FOUND">;

export async function getReceiptUseCase(deps: ReceiptDeps, id: string): Promise<GetReceiptResult> {
  if (!isUuid(id)) return err("NOT_FOUND");
  const receipt = await deps.repository.findById(id);
  if (receipt === null) return err("NOT_FOUND");

  const invoice = await deps.invoices.findInvoiceForReceipt(receipt.invoiceId);
  if (invoice === null) {
    throw new Error(`Invoice ${receipt.invoiceId} referenced by receipt ${id} not found`);
  }
  return ok({ receipt, invoice });
}
