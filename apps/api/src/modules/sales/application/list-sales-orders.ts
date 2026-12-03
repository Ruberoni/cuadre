import { SALES_ORDERS_PAGE_SIZE } from "@cuadre/contracts";
import type { InvoiceRepository } from "./invoice-repository.ts";
import {
  type EnrichedSalesOrder,
  enrichSalesOrder,
  type SalesLookups,
  type SalesOrderRepository,
} from "./sales-order-repository.ts";

export type ListSalesOrdersResult = {
  readonly items: readonly EnrichedSalesOrder[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
};

export async function listSalesOrdersUseCase(
  repository: SalesOrderRepository,
  lookups: SalesLookups,
  params: { readonly page: number },
  invoices?: Pick<InvoiceRepository, "findBySalesOrderIds">,
): Promise<ListSalesOrdersResult> {
  const pageSize = SALES_ORDERS_PAGE_SIZE;
  const { items, total } = await repository.list({ page: params.page, pageSize });

  const customerIds = [...new Set(items.map((order) => order.customerId))];
  const productIds = [
    ...new Set(items.flatMap((order) => order.lines.map((line) => line.productId))),
  ];

  const [customersById, productsById, invoicesByOrderId] = await Promise.all([
    lookups.findCustomersByIds(customerIds),
    lookups.findProductsByIds(productIds),
    invoices
      ? invoices.findBySalesOrderIds(items.map((order) => order.id))
      : Promise.resolve(new Map()),
  ]);

  const enriched = items.map((order) => {
    const customer = customersById.get(order.customerId);
    if (customer === undefined) {
      throw new Error(
        `Customer ${order.customerId} referenced by sales order ${order.id} not found`,
      );
    }
    return enrichSalesOrder(order, customer, productsById, invoicesByOrderId.get(order.id) ?? null);
  });

  return {
    items: enriched,
    total,
    page: params.page,
    pageSize,
  };
}
