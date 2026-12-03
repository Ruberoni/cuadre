import { err, isUuid, type Result } from "@cuadre/shared-kernel";
import type { InvoiceRepository } from "./invoice-repository.ts";

export type DeleteInvoiceResult = Result<true, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">;

export async function deleteInvoiceUseCase(
  repository: Pick<InvoiceRepository, "deleteDraft">,
  id: string,
): Promise<DeleteInvoiceResult> {
  if (!isUuid(id)) return err("NOT_FOUND");
  return repository.deleteDraft(id);
}
