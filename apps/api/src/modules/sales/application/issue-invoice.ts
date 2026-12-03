import {
  type CalendarDate,
  err,
  type IssuePreconditionFailure,
  isUuid,
  ok,
} from "@cuadre/shared-kernel";
import type { Db } from "../../../db/client.ts";
import { issueDocument } from "../../../shared/issue-document.ts";
import type { InventoryModule } from "../../inventory/index.ts";
import {
  buildIssuedInvoiceLines,
  type InvoiceValidationFailure,
  type StoredInvoice,
  validateIssueInvoice,
} from "../domain/invoice.ts";
import type {
  SalesOrderCustomerRef,
  SalesOrderProductRef,
  StoredSalesOrder,
} from "../domain/sales-order.ts";
import { type EnrichedInvoice, enrichInvoice, type InvoiceDeps } from "./invoice-repository.ts";
import type { IssueSalesOrderExchangeRates } from "./issue-sales-order.ts";

export type IssueInvoiceResult =
  | { readonly ok: true; readonly value: EnrichedInvoice }
  | {
      readonly ok: false;
      readonly error:
        | "NOT_FOUND"
        | "DOCUMENT_NOT_DRAFT"
        | "EMPTY_DOCUMENT"
        | "SALES_ORDER_NOT_ISSUED";
    }
  | {
      readonly ok: false;
      readonly error: "INSUFFICIENT_STOCK";
      readonly sku?: string;
    }
  | {
      readonly ok: false;
      readonly error: "MISSING_EXCHANGE_RATE";
      readonly date: CalendarDate;
    }
  | {
      readonly ok: false;
      readonly error: "VALIDATION_ERROR";
      readonly issues: readonly { field: string; code: string }[];
    };

/**
 * Issues an invoice in one transaction (ADR-008, ADR-013):
 * 1. Locks the invoice `FOR UPDATE` and validates preconditions.
 * 2. Freezes the BCV rate for `DocumentDate`.
 * 3. Computes frozen lines/totals (converting unit prices to VES when currency is `VES`).
 * 4. Records outbound stock movements through `inventory` (`INSUFFICIENT_STOCK` aborts the tx).
 * 5. Assigns the next gapless sequential invoice number and persists the customer snapshot +
 *    opened `OutstandingBalance`.
 */
export async function issueInvoiceUseCase(
  deps: InvoiceDeps & {
    readonly db: Db;
    readonly exchangeRates: IssueSalesOrderExchangeRates;
    readonly inventory: Pick<InventoryModule, "recordOutboundMovements">;
  },
  id: string,
  today: CalendarDate,
): Promise<IssueInvoiceResult> {
  if (!isUuid(id)) return err("NOT_FOUND");

  const issued = await issueDocument<
    {
      readonly documentDate: CalendarDate;
      readonly invoice: StoredInvoice;
      readonly order: StoredSalesOrder;
    },
    {
      readonly invoice: StoredInvoice;
      readonly order: StoredSalesOrder;
      readonly customer: SalesOrderCustomerRef;
      readonly productsById: ReadonlyMap<string, SalesOrderProductRef>;
    },
    | { readonly ok: false; readonly error: "NOT_FOUND" | "SALES_ORDER_NOT_ISSUED" }
    | IssuePreconditionFailure,
    | InvoiceValidationFailure
    | { readonly ok: false; readonly error: "INSUFFICIENT_STOCK"; readonly sku?: string }
  >({
    db: deps.db,
    today,
    lookupAndFreezeForDate: deps.exchangeRates.lookupAndFreezeForDate,
    lockAndValidate: async (tx, currentToday) => {
      const invoice = await deps.repository.lockForIssue(id, tx);
      if (invoice === null) return err("NOT_FOUND");
      const order = await deps.orders.findById(invoice.salesOrderId);
      if (order === null) {
        throw new Error(`Sales order ${invoice.salesOrderId} of invoice ${id} not found`);
      }
      const valid = validateIssueInvoice(invoice, order, currentToday);
      if (!valid.ok) return valid;
      return ok({ documentDate: invoice.documentDate, invoice, order });
    },
    persistIssued: async ({ invoice, order }, frozenRate, tx) => {
      const [productsById, customer] = await Promise.all([
        deps.lookups.findProductsByIds(
          order.lines.map((line) => line.productId),
          tx,
        ),
        deps.lookups.findCustomerById(invoice.customerId),
      ]);
      if (customer === null) {
        throw new Error(`Customer ${invoice.customerId} of invoice ${invoice.id} not found`);
      }

      const built = buildIssuedInvoiceLines(
        order.lines,
        productsById,
        invoice.currency,
        frozenRate,
      );
      if (!built.ok) return built;

      const stock = await deps.inventory.recordOutboundMovements(
        order.lines.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          referenceType: "INVOICE",
          referenceId: invoice.id,
          documentDate: invoice.documentDate,
        })),
        tx,
      );
      if (!stock.ok) {
        const sku = productsById.get(stock.productId)?.sku;
        return {
          ok: false,
          error: "INSUFFICIENT_STOCK",
          ...(sku === undefined ? {} : { sku }),
        };
      }

      const invoiceNumber = await deps.repository.nextInvoiceNumber(tx);
      const updated = await deps.repository.markIssued(
        {
          id: invoice.id,
          invoiceNumber,
          frozenRate,
          customerLegalName: customer.name,
          customerRif: customer.rif,
          outstandingBalanceMinor: built.value.outstandingBalance.minorUnits,
          lines: built.value.lines,
        },
        tx,
      );

      return ok({ invoice: updated, order, customer, productsById });
    },
  });

  if (!issued.ok) return issued;

  return ok(
    enrichInvoice(
      issued.value.invoice,
      issued.value.order,
      issued.value.customer,
      issued.value.productsById,
    ),
  );
}
