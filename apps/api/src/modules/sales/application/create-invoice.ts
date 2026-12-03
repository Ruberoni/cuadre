import { type CalendarDate, err, invalid, isUuid, ok } from "@cuadre/shared-kernel";
import {
  type DraftInvoiceInput,
  type InvoiceValidationFailure,
  validateDraftInvoice,
} from "../domain/invoice.ts";
import { type EnrichedInvoice, enrichInvoice, type InvoiceDeps } from "./invoice-repository.ts";

export type CreateInvoiceResult =
  | { readonly ok: true; readonly value: EnrichedInvoice }
  | { readonly ok: false; readonly error: "SALES_ORDER_NOT_ISSUED" | "INVOICE_ALREADY_EXISTS" }
  | InvoiceValidationFailure;

export async function createInvoiceUseCase(
  deps: InvoiceDeps,
  input: DraftInvoiceInput,
  today: CalendarDate,
): Promise<CreateInvoiceResult> {
  const salesOrderId = input.salesOrderId.trim();
  if (salesOrderId === "") {
    return invalid([{ field: "salesOrderId", code: "REQUIRED" }]);
  }
  if (!isUuid(salesOrderId)) {
    return invalid([{ field: "salesOrderId", code: "NOT_FOUND" }]);
  }

  const order = await deps.orders.findById(salesOrderId);
  if (order === null) {
    return invalid([{ field: "salesOrderId", code: "NOT_FOUND" }]);
  }

  const validated = validateDraftInvoice(input, { order, today });
  if (!validated.ok) return validated;

  const inserted = await deps.repository.insert(validated.value);
  if (!inserted.ok) return err(inserted.error);

  const [customer, productsById] = await Promise.all([
    deps.lookups.findCustomerById(order.customerId),
    deps.lookups.findProductsByIds(order.lines.map((line) => line.productId)),
  ]);
  if (customer === null) {
    throw new Error(`Customer ${order.customerId} referenced by sales order ${order.id} not found`);
  }

  return ok(enrichInvoice(inserted.value, order, customer, productsById));
}
