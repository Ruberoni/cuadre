import { type CalendarDate, isUuid, ok } from "@cuadre/shared-kernel";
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

export type CreateSalesOrderResult =
  | { readonly ok: true; readonly value: EnrichedSalesOrder }
  | SalesOrderValidationFailure;

export async function createSalesOrderUseCase(
  repository: SalesOrderRepository,
  lookups: SalesLookups,
  input: DraftSalesOrderInput,
  today: CalendarDate,
): Promise<CreateSalesOrderResult> {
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

  const stored = await repository.insert(validated.value);
  return ok(enrichSalesOrder(stored, customer, productsById));
}
