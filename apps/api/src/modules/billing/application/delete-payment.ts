import { err, isUuid, type Result } from "@cuadre/shared-kernel";
import type { PaymentRepository } from "./payment-repository.ts";

export type DeletePaymentResult = Result<true, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">;

export async function deletePaymentUseCase(
  repository: Pick<PaymentRepository, "deleteDraft">,
  id: string,
): Promise<DeletePaymentResult> {
  if (!isUuid(id)) return err("NOT_FOUND");
  return repository.deleteDraft(id);
}
