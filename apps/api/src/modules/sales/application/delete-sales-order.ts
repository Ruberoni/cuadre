import { err, isUuid, type Result } from "@cuadre/shared-kernel";
import type { SalesOrderRepository } from "./sales-order-repository.ts";

export type DeleteSalesOrderResult = Result<true, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">;

export async function deleteSalesOrderUseCase(
  repository: SalesOrderRepository,
  id: string,
): Promise<DeleteSalesOrderResult> {
  if (!isUuid(id)) return err("NOT_FOUND");
  return repository.deleteDraft(id);
}
