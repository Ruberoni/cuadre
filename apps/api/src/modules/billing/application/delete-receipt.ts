import { err, isUuid, type Result } from "@cuadre/shared-kernel";
import type { ReceiptRepository } from "./receipt-repository.ts";

export type DeleteReceiptResult = Result<true, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">;

export async function deleteReceiptUseCase(
  repository: Pick<ReceiptRepository, "deleteDraft">,
  id: string,
): Promise<DeleteReceiptResult> {
  if (!isUuid(id)) return err("NOT_FOUND");
  return repository.deleteDraft(id);
}
