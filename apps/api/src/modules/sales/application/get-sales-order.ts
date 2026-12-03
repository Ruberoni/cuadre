import { err, isUuid, ok, type Result } from "@cuadre/shared-kernel";
import type { InvoiceRepository } from "./invoice-repository.ts";
import {
  type EnrichedSalesOrder,
  enrichSalesOrder,
  type SalesLookups,
  type SalesOrderRepository,
} from "./sales-order-repository.ts";

export type GetSalesOrderResult = Result<EnrichedSalesOrder, "NOT_FOUND">;

export async function getSalesOrderUseCase(
  repository: SalesOrderRepository,
  lookups: SalesLookups,
  id: string,
  invoices?: Pick<InvoiceRepository, "findBySalesOrderIds">,
): Promise<GetSalesOrderResult> {
  if (!isUuid(id)) return err("NOT_FOUND");

  const order = await repository.findById(id);
  if (order === null) return err("NOT_FOUND");

  const [customer, productsById, invoicesByOrderId] = await Promise.all([
    lookups.findCustomerById(order.customerId),
    lookups.findProductsByIds(order.lines.map((line) => line.productId)),
    invoices ? invoices.findBySalesOrderIds([order.id]) : Promise.resolve(new Map()),
  ]);
  if (customer === null) {
    throw new Error(`Customer ${order.customerId} referenced by sales order ${order.id} not found`);
  }

  return ok(
    enrichSalesOrder(order, customer, productsById, invoicesByOrderId.get(order.id) ?? null),
  );
}
