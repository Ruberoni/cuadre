import { INVOICES_PAGE_SIZE } from "@cuadre/contracts";
import type { StoredSalesOrder } from "../domain/sales-order.ts";
import {
  type EnrichedInvoiceSummary,
  enrichInvoiceSummary,
  type InvoiceDeps,
} from "./invoice-repository.ts";

export type ListInvoicesResult = {
  readonly items: readonly EnrichedInvoiceSummary[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
};

export async function listInvoicesUseCase(
  deps: InvoiceDeps,
  params: { readonly page: number },
): Promise<ListInvoicesResult> {
  const pageSize = INVOICES_PAGE_SIZE;
  const { items, total } = await deps.repository.list({ page: params.page, pageSize });

  const orders = await Promise.all(
    items.map(async (invoice) => {
      const order = await deps.orders.findById(invoice.salesOrderId);
      if (order === null) {
        throw new Error(`Sales order ${invoice.salesOrderId} of invoice ${invoice.id} not found`);
      }
      return order;
    }),
  );
  const orderById = new Map<string, StoredSalesOrder>(orders.map((order) => [order.id, order]));

  const draftCustomerIds = [
    ...new Set(
      items.filter((invoice) => invoice.status === "DRAFT").map((invoice) => invoice.customerId),
    ),
  ];
  const productIds = [
    ...new Set(
      items.flatMap((invoice) => {
        if (invoice.status === "ISSUED") {
          return invoice.lines.map((line) => line.productId);
        }
        const order = orderById.get(invoice.salesOrderId);
        return order === undefined ? [] : order.lines.map((line) => line.productId);
      }),
    ),
  ];

  const [customersById, productsById] = await Promise.all([
    draftCustomerIds.length > 0
      ? deps.lookups.findCustomersByIds(draftCustomerIds)
      : Promise.resolve(new Map()),
    deps.lookups.findProductsByIds(productIds),
  ]);

  const enriched = items.map((invoice) => {
    const order = orderById.get(invoice.salesOrderId);
    if (order === undefined) {
      throw new Error(`Sales order ${invoice.salesOrderId} of invoice ${invoice.id} not found`);
    }
    const customer =
      invoice.status === "DRAFT" ? (customersById.get(invoice.customerId) ?? null) : null;
    return enrichInvoiceSummary(invoice, order, customer, productsById);
  });

  return {
    items: enriched,
    total,
    page: params.page,
    pageSize,
  };
}
