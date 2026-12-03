import {
  type CalendarDate,
  err,
  type IssuePreconditionFailure,
  ok,
  type Rate,
  type Result,
  type ValidationFailure,
} from "@cuadre/shared-kernel";
import type { Db, DbTransaction } from "../../../db/client.ts";
import { issueDocument } from "../../../shared/issue-document.ts";
import {
  calculateSalesOrderTotals,
  isUuid,
  type SalesOrderProductRef,
  type SalesOrderValidationFailure,
  type StoredSalesOrder,
  validateIssueSalesOrder,
  validateSalesOrderVesEquivalent,
} from "../domain/sales-order.ts";
import {
  type EnrichedSalesOrder,
  enrichSalesOrder,
  type SalesLookups,
  type SalesOrderRepository,
} from "./sales-order-repository.ts";

export type IssueSalesOrderExchangeRates = {
  lookupAndFreezeForDate(
    date: string,
    tx: DbTransaction,
  ): Promise<
    Result<{ readonly rate: Rate }, "MISSING_EXCHANGE_RATE"> | ValidationFailure<string, string>
  >;
};

export type IssueSalesOrderResult =
  | { readonly ok: true; readonly value: EnrichedSalesOrder }
  | { readonly ok: false; readonly error: "NOT_FOUND" | "DOCUMENT_NOT_DRAFT" | "EMPTY_DOCUMENT" }
  | {
      readonly ok: false;
      readonly error: "MISSING_EXCHANGE_RATE";
      readonly date: CalendarDate;
    }
  | ValidationFailure<string, string>;

export async function issueSalesOrderUseCase(
  deps: {
    readonly db: Db;
    readonly repository: SalesOrderRepository;
    readonly lookups: SalesLookups;
    readonly exchangeRates: IssueSalesOrderExchangeRates;
  },
  id: string,
  today: CalendarDate,
): Promise<IssueSalesOrderResult> {
  if (!isUuid(id)) return err("NOT_FOUND");

  const issued = await issueDocument<
    StoredSalesOrder,
    {
      readonly order: StoredSalesOrder;
      readonly productsById: ReadonlyMap<string, SalesOrderProductRef>;
    },
    { readonly ok: false; readonly error: "NOT_FOUND" } | IssuePreconditionFailure,
    SalesOrderValidationFailure
  >({
    db: deps.db,
    today,
    lookupAndFreezeForDate: deps.exchangeRates.lookupAndFreezeForDate,
    lockAndValidate: async (tx, currentToday) => {
      const order = await deps.repository.lockForIssue(id, tx);
      if (order === null) return err("NOT_FOUND");
      const valid = validateIssueSalesOrder(order, currentToday);
      if (!valid.ok) return valid;
      return ok(valid.value);
    },
    persistIssued: async (order, frozenRate, tx) => {
      const productsById = await deps.lookups.findProductsByIds(
        order.lines.map((line) => line.productId),
        tx,
      );
      const totals = calculateSalesOrderTotals(order, productsById);
      const vesValidation = validateSalesOrderVesEquivalent(totals.total, frozenRate);
      if (!vesValidation.ok) return vesValidation;

      const updated = await deps.repository.markIssued(order.id, frozenRate, tx);
      return ok({ order: updated, productsById });
    },
  });

  if (!issued.ok) return issued;

  const customer = await deps.lookups.findCustomerById(issued.value.order.customerId);
  if (customer === null) {
    throw new Error(
      `Customer ${issued.value.order.customerId} referenced by sales order ${issued.value.order.id} not found`,
    );
  }

  return ok(enrichSalesOrder(issued.value.order, customer, issued.value.productsById));
}
