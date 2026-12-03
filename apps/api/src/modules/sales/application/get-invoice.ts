import { err, isUuid, ok, type Result } from "@cuadre/shared-kernel";
import { type EnrichedInvoice, enrichInvoice, type InvoiceDeps } from "./invoice-repository.ts";

export type GetInvoiceResult = Result<EnrichedInvoice, "NOT_FOUND">;

export async function getInvoiceUseCase(deps: InvoiceDeps, id: string): Promise<GetInvoiceResult> {
  if (!isUuid(id)) return err("NOT_FOUND");

  const invoice = await deps.repository.findById(id);
  if (invoice === null) return err("NOT_FOUND");

  const order = await deps.orders.findById(invoice.salesOrderId);
  if (order === null) {
    throw new Error(`Sales order ${invoice.salesOrderId} of invoice ${invoice.id} not found`);
  }

  const productIds =
    invoice.status === "ISSUED"
      ? invoice.lines.map((line) => line.productId)
      : order.lines.map((line) => line.productId);

  const [customer, productsById] = await Promise.all([
    invoice.status === "ISSUED"
      ? Promise.resolve(null)
      : deps.lookups.findCustomerById(invoice.customerId),
    deps.lookups.findProductsByIds(productIds),
  ]);

  return ok(enrichInvoice(invoice, order, customer, productsById));
}
