import { type CalendarDate, err, isUuid, ok, type Result } from "@cuadre/shared-kernel";
import {
  type DraftSalesOrderInput,
  type SalesOrderValidationFailure,
  validateDraftSalesOrder,
} from "../domain/sales-order.ts";
import {
  type EnrichedSalesOrder,
  enrichSalesOrder,
  type SalesLookups,
  type SalesOrderRepository,
} from "./sales-order-repository.ts";

export type UpdateSalesOrderResult =
  | Result<EnrichedSalesOrder, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">
  | SalesOrderValidationFailure;

export async function updateSalesOrderUseCase(
  repository: SalesOrderRepository,
  lookups: SalesLookups,
  id: string,
  input: DraftSalesOrderInput,
  today: CalendarDate,
): Promise<UpdateSalesOrderResult> {
  if (!isUuid(id)) return err("NOT_FOUND");

  const existing = await repository.findById(id);
  if (existing === null) return err("NOT_FOUND");
  if (existing.status !== "DRAFT") return err("DOCUMENT_NOT_DRAFT");

  const trimmedCustomerId = input.customerId.trim();
  const productIds = input.lines.map((line) => line.productId.trim()).filter(isUuid);

  const [customer, productsById] = await Promise.all([
    isUuid(trimmedCustomerId) ? lookups.findCustomerById(trimmedCustomerId) : Promise.resolve(null),
    lookups.findProductsByIds(productIds),
  ]);

  const validated = validateDraftSalesOrder(input, {
    customerExists: customer !== null,
    productsById,
    today,
  });
  if (!validated.ok) return validated;
  if (customer === null) {
    throw new Error("Customer lookup succeeded in validation but returned null");
  }

  const updated = await repository.updateDraft(id, validated.value);
  if (!updated.ok) return updated;

  return ok(enrichSalesOrder(updated.value, customer, productsById));
}
