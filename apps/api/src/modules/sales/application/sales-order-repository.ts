import type { DocumentTotals, Result } from "@cuadre/shared-kernel";
import type { DbExecutor } from "../../../db/client.ts";
import {
  calculateSalesOrderTotals,
  type SalesOrderCustomerRef,
  type SalesOrderProductRef,
  type StoredSalesOrder,
  type ValidatedDraftSalesOrder,
} from "../domain/sales-order.ts";

export type SalesOrderListParams = {
  readonly page: number;
  readonly pageSize: number;
};

export type EnrichedSalesOrder = {
  readonly order: StoredSalesOrder;
  readonly customer: SalesOrderCustomerRef;
  readonly productsById: ReadonlyMap<string, SalesOrderProductRef>;
  readonly totals: DocumentTotals;
};

export function enrichSalesOrder(
  order: StoredSalesOrder,
  customer: SalesOrderCustomerRef,
  productsById: ReadonlyMap<string, SalesOrderProductRef>,
): EnrichedSalesOrder {
  const totals = calculateSalesOrderTotals(order, productsById);
  return {
    order,
    customer,
    productsById,
    totals,
  };
}

export type SalesOrderRepository = {
  insert(order: ValidatedDraftSalesOrder): Promise<StoredSalesOrder>;
  updateDraft(
    id: string,
    order: ValidatedDraftSalesOrder,
  ): Promise<Result<StoredSalesOrder, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">>;
  deleteDraft(id: string): Promise<Result<true, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">>;
  findById(id: string): Promise<StoredSalesOrder | null>;
  list(params: SalesOrderListParams): Promise<{ items: StoredSalesOrder[]; total: number }>;
  count(): Promise<number>;
};

export type SalesLookups = {
  findCustomerById(id: string): Promise<SalesOrderCustomerRef | null>;
  findCustomersByIds(ids: readonly string[]): Promise<Map<string, SalesOrderCustomerRef>>;
  findProductsByIds(
    ids: readonly string[],
    tx?: DbExecutor,
  ): Promise<Map<string, SalesOrderProductRef>>;
};
