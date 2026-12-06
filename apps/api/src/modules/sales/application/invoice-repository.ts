import type { DocumentTotals, Money, Rate, Result } from "@cuadre/shared-kernel";
import type { DbExecutor, DbTransaction } from "../../../db/client.ts";
import {
  calculateInvoiceVesEquivalent,
  calculateIssuedInvoiceTotals,
  formatInvoiceNumber,
  type IssuedInvoiceLine,
  type StoredInvoice,
  type ValidatedDraftInvoice,
} from "../domain/invoice.ts";
import {
  calculateSalesOrderTotals,
  type SalesOrderCustomerRef,
  type SalesOrderProductRef,
  type StoredSalesOrder,
} from "../domain/sales-order.ts";
import type { SalesLookups, SalesOrderRepository } from "./sales-order-repository.ts";

type InvoiceListParams = {
  readonly page: number;
  readonly pageSize: number;
};

export type EnrichedInvoice = {
  readonly invoice: StoredInvoice;
  readonly order: StoredSalesOrder;
  readonly customer: SalesOrderCustomerRef;
  readonly productsById: ReadonlyMap<string, SalesOrderProductRef>;
  readonly totals: DocumentTotals;
  readonly vesTotalEquivalent: Money | null;
  readonly formattedNumber: string | null;
};

export type EnrichedInvoiceSummary = {
  readonly invoice: StoredInvoice;
  readonly customer: SalesOrderCustomerRef;
  readonly lineCount: number;
  readonly totals: DocumentTotals;
  readonly formattedNumber: string | null;
};

/**
 * Enriches an invoice for HTTP responses.
 * - `DRAFT`: uses live customer data and derives lines/totals in USD from the originating sales order.
 * - `ISSUED`: uses the frozen customer snapshot (`customerLegalName`, `customerRif`) and frozen `invoice_lines`.
 */
export function enrichInvoice(
  invoice: StoredInvoice,
  order: StoredSalesOrder,
  liveCustomer: SalesOrderCustomerRef | null,
  productsById: ReadonlyMap<string, SalesOrderProductRef>,
): EnrichedInvoice {
  const customer: SalesOrderCustomerRef =
    invoice.status === "ISSUED" &&
    invoice.customerLegalName !== null &&
    invoice.customerRif !== null
      ? {
          id: invoice.customerId,
          name: invoice.customerLegalName,
          rif: invoice.customerRif,
        }
      : (() => {
          if (liveCustomer === null) {
            throw new Error(
              `Customer ${invoice.customerId} referenced by draft invoice ${invoice.id} not found`,
            );
          }
          return liveCustomer;
        })();

  const totals =
    invoice.status === "ISSUED"
      ? calculateIssuedInvoiceTotals(invoice)
      : calculateSalesOrderTotals(order, productsById);

  return {
    invoice,
    order,
    customer,
    productsById,
    totals,
    vesTotalEquivalent:
      invoice.status === "ISSUED" ? calculateInvoiceVesEquivalent(invoice, totals.total) : null,
    formattedNumber:
      invoice.invoiceNumber === null ? null : formatInvoiceNumber(invoice.invoiceNumber),
  };
}

export function enrichInvoiceSummary(
  invoice: StoredInvoice,
  order: StoredSalesOrder,
  liveCustomer: SalesOrderCustomerRef | null,
  productsById: ReadonlyMap<string, SalesOrderProductRef>,
): EnrichedInvoiceSummary {
  const enriched = enrichInvoice(invoice, order, liveCustomer, productsById);
  return {
    invoice,
    customer: enriched.customer,
    lineCount: invoice.status === "ISSUED" ? invoice.lines.length : order.lines.length,
    totals: enriched.totals,
    formattedNumber: enriched.formattedNumber,
  };
}

export type InvoiceForReceipt = {
  readonly id: string;
  readonly invoiceNumber: string | null;
  readonly status: StoredInvoice["status"];
  readonly currency: StoredInvoice["currency"];
  readonly customerId: string;
  readonly customerLegalName: string | null;
  readonly customerRif: string | null;
  readonly outstandingBalance: Money | null;
};

/** Read-only projection of an issued invoice with a positive balance, for billing balances (ADR-001). */
export type OutstandingInvoice = {
  readonly id: string;
  readonly invoiceNumber: string;
  readonly documentDate: StoredInvoice["documentDate"];
  readonly customerId: string;
  readonly customerLegalName: string;
  readonly customerRif: string;
  readonly currency: StoredInvoice["currency"];
  readonly total: Money;
  readonly outstandingBalance: Money;
};

export type InvoiceRepository = {
  insert(invoice: ValidatedDraftInvoice): Promise<Result<StoredInvoice, "INVOICE_ALREADY_EXISTS">>;
  updateDraft(
    id: string,
    invoice: ValidatedDraftInvoice,
  ): Promise<Result<StoredInvoice, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">>;
  deleteDraft(id: string): Promise<Result<true, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">>;
  lockForIssue(id: string, tx: DbTransaction): Promise<StoredInvoice | null>;
  nextInvoiceNumber(tx: DbTransaction): Promise<number>;
  markIssued(
    params: {
      readonly id: string;
      readonly invoiceNumber: number;
      readonly frozenRate: Rate;
      readonly customerLegalName: string;
      readonly customerRif: string;
      readonly outstandingBalanceMinor: number;
      readonly lines: readonly IssuedInvoiceLine[];
    },
    tx: DbTransaction,
  ): Promise<StoredInvoice>;
  findById(id: string): Promise<StoredInvoice | null>;
  findBySalesOrderIds(salesOrderIds: readonly string[]): Promise<
    Map<
      string,
      {
        readonly id: string;
        readonly status: StoredInvoice["status"];
        readonly invoiceNumber: string | null;
      }
    >
  >;
  findInvoiceNumbersByIds(ids: readonly string[]): Promise<Map<string, string>>;
  findInvoiceForReceipt(id: string, tx?: DbExecutor): Promise<InvoiceForReceipt | null>;
  findInvoicesForReceiptsByIds(ids: readonly string[]): Promise<Map<string, InvoiceForReceipt>>;
  listIssuedInvoicesForReceipts(): Promise<readonly InvoiceForReceipt[]>;
  listOutstandingInvoices(): Promise<readonly OutstandingInvoice[]>;
  lockInvoiceForReceipt(id: string, tx: DbTransaction): Promise<InvoiceForReceipt | null>;
  updateInvoiceOutstandingBalance(
    id: string,
    newBalanceMinor: number,
    tx: DbTransaction,
  ): Promise<void>;
  list(params: InvoiceListParams): Promise<{ items: StoredInvoice[]; total: number }>;
  count(): Promise<number>;
};

export type InvoiceDeps = {
  readonly repository: InvoiceRepository;
  readonly orders: Pick<SalesOrderRepository, "findById">;
  readonly lookups: SalesLookups;
};
