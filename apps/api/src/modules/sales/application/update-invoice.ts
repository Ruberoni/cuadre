import { type CalendarDate, err, isUuid, ok } from "@cuadre/shared-kernel";
import {
  type InvoiceValidationFailure,
  type UpdateDraftInvoiceInput,
  validateUpdateDraftInvoice,
} from "../domain/invoice.ts";
import { type EnrichedInvoice, enrichInvoice, type InvoiceDeps } from "./invoice-repository.ts";

export type UpdateInvoiceResult =
  | { readonly ok: true; readonly value: EnrichedInvoice }
  | {
      readonly ok: false;
      readonly error: "NOT_FOUND" | "DOCUMENT_NOT_DRAFT" | "SALES_ORDER_NOT_ISSUED";
    }
  | InvoiceValidationFailure;

export async function updateInvoiceUseCase(
  deps: InvoiceDeps,
  id: string,
  input: UpdateDraftInvoiceInput,
  today: CalendarDate,
): Promise<UpdateInvoiceResult> {
  if (!isUuid(id)) return err("NOT_FOUND");

  const existing = await deps.repository.findById(id);
  if (existing === null) return err("NOT_FOUND");
  if (existing.status !== "DRAFT") return err("DOCUMENT_NOT_DRAFT");

  const order = await deps.orders.findById(existing.salesOrderId);
  if (order === null) {
    throw new Error(`Sales order ${existing.salesOrderId} of invoice ${id} not found`);
  }

  const validated = validateUpdateDraftInvoice(input, { order, today });
  if (!validated.ok) return validated;

  const updated = await deps.repository.updateDraft(id, validated.value);
  if (!updated.ok) return updated;

  const [customer, productsById] = await Promise.all([
    deps.lookups.findCustomerById(order.customerId),
    deps.lookups.findProductsByIds(order.lines.map((line) => line.productId)),
  ]);
  if (customer === null) {
    throw new Error(`Customer ${order.customerId} referenced by sales order ${order.id} not found`);
  }

  return ok(enrichInvoice(updated.value, order, customer, productsById));
}
