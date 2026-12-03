import type { DocumentStatus, InvoiceIssueCode } from "@cuadre/contracts";
import {
  type CalendarDate,
  type Currency,
  compareCalendarDates,
  computeDocumentTotals,
  computeVesEquivalent,
  convert,
  type DocumentTotals,
  err,
  type FieldIssue,
  type IssuePreconditionFailure,
  invalid,
  isUuid,
  type Money,
  money,
  ok,
  parseCalendarDate,
  parseRate,
  type Quantity,
  type Rate,
  type Result,
  type TaxRate,
  type ValidationFailure,
  validateDocumentIssuePreconditions,
} from "@cuadre/shared-kernel";
import type {
  SalesOrderProductRef,
  StoredSalesOrder,
  StoredSalesOrderLine,
} from "./sales-order.ts";

export type DraftInvoiceInput = {
  readonly salesOrderId: string;
  readonly currency: string;
  readonly documentDate: string;
};

export type UpdateDraftInvoiceInput = {
  readonly currency: string;
  readonly documentDate: string;
};

export type ValidatedDraftInvoice = {
  readonly salesOrderId: string;
  readonly customerId: string;
  readonly currency: Currency;
  readonly documentDate: CalendarDate;
  readonly status: "DRAFT";
};

export type StoredInvoiceLine = {
  readonly id: string;
  readonly position: number;
  readonly productId: string;
  readonly quantity: Quantity;
  /** In the invoice's document currency, excluding IVA (ADR-005). */
  readonly unitPrice: Money;
  readonly taxRate: TaxRate;
};

export type StoredInvoice = {
  readonly id: string;
  readonly salesOrderId: string;
  readonly customerId: string;
  readonly currency: Currency;
  readonly documentDate: CalendarDate;
  readonly status: DocumentStatus;
  readonly invoiceNumber: number | null;
  readonly frozenRate: Rate | null;
  readonly customerLegalName: string | null;
  readonly customerRif: string | null;
  readonly outstandingBalance: Money | null;
  readonly lines: readonly StoredInvoiceLine[];
};

export type InvoiceValidationFailure = ValidationFailure<string, InvoiceIssueCode>;

export type DraftInvoiceFailure =
  | { readonly ok: false; readonly error: "SALES_ORDER_NOT_ISSUED" }
  | InvoiceValidationFailure;

export function formatInvoiceNumber(invoiceNumber: number): string {
  return String(invoiceNumber).padStart(8, "0");
}

function parseCurrency(raw: string): Currency | undefined {
  if (raw === "USD" || raw === "VES") return raw;
  return undefined;
}

function validateHeaderFields(
  input: { readonly currency: string; readonly documentDate: string },
  today: CalendarDate,
  issues: FieldIssue<string, InvoiceIssueCode>[],
): { readonly currency: Currency; readonly documentDate: CalendarDate } | undefined {
  const currency = parseCurrency(input.currency);
  if (currency === undefined) {
    issues.push({ field: "currency", code: input.currency.trim() === "" ? "REQUIRED" : "INVALID" });
  }

  let parsedDate: CalendarDate | undefined;
  const dateResult = parseCalendarDate(input.documentDate);
  if (!dateResult.ok) {
    issues.push({ field: "documentDate", code: dateResult.error });
  } else if (compareCalendarDates(dateResult.value, today) > 0) {
    issues.push({ field: "documentDate", code: "DOCUMENT_DATE_IN_FUTURE" });
  } else {
    parsedDate = dateResult.value;
  }

  if (currency === undefined || parsedDate === undefined) return undefined;
  return { currency, documentDate: parsedDate };
}

/**
 * Validates creating a draft invoice from a sales order (ADR-005, ADR-013). The sales order must
 * be `ISSUED` (`SALES_ORDER_NOT_ISSUED`).
 */
export function validateDraftInvoice(
  input: DraftInvoiceInput,
  context: {
    readonly order: StoredSalesOrder;
    readonly today: CalendarDate;
  },
): { readonly ok: true; readonly value: ValidatedDraftInvoice } | DraftInvoiceFailure {
  if (context.order.status !== "ISSUED") return err("SALES_ORDER_NOT_ISSUED");

  const issues: FieldIssue<string, InvoiceIssueCode>[] = [];
  const salesOrderId = input.salesOrderId.trim();
  if (salesOrderId === "") {
    issues.push({ field: "salesOrderId", code: "REQUIRED" });
  } else if (!isUuid(salesOrderId) || salesOrderId !== context.order.id) {
    issues.push({ field: "salesOrderId", code: "NOT_FOUND" });
  }

  const header = validateHeaderFields(input, context.today, issues);
  if (issues.length > 0 || header === undefined) return invalid(issues);

  return ok({
    salesOrderId: context.order.id,
    customerId: context.order.customerId,
    currency: header.currency,
    documentDate: header.documentDate,
    status: "DRAFT",
  });
}

/** Validates updating a draft invoice's currency and date (ADR-005, ADR-013). */
export function validateUpdateDraftInvoice(
  input: UpdateDraftInvoiceInput,
  context: {
    readonly order: StoredSalesOrder;
    readonly today: CalendarDate;
  },
): { readonly ok: true; readonly value: ValidatedDraftInvoice } | DraftInvoiceFailure {
  if (context.order.status !== "ISSUED") return err("SALES_ORDER_NOT_ISSUED");

  const issues: FieldIssue<string, InvoiceIssueCode>[] = [];
  const header = validateHeaderFields(input, context.today, issues);
  if (issues.length > 0 || header === undefined) return invalid(issues);

  return ok({
    salesOrderId: context.order.id,
    customerId: context.order.customerId,
    currency: header.currency,
    documentDate: header.documentDate,
    status: "DRAFT",
  });
}

/** Issuing needs a draft invoice with an issued sales order that has lines and `DocumentDate <= today`. */
export function validateIssueInvoice(
  invoice: StoredInvoice,
  order: StoredSalesOrder,
  today: CalendarDate,
):
  | { readonly ok: true; readonly value: StoredInvoice }
  | IssuePreconditionFailure
  | { readonly ok: false; readonly error: "SALES_ORDER_NOT_ISSUED" } {
  const check = validateDocumentIssuePreconditions({
    status: invoice.status,
    documentDate: invoice.documentDate,
    lineCount: order.lines.length,
    today,
  });
  if (!check.ok) return check;
  if (order.status !== "ISSUED") return err("SALES_ORDER_NOT_ISSUED");
  return ok(invoice);
}

export type IssuedInvoiceLine = {
  readonly position: number;
  readonly productId: string;
  readonly quantity: Quantity;
  readonly unitPrice: Money;
  readonly taxRate: TaxRate;
};

export type BuiltIssuedInvoice = {
  readonly lines: readonly IssuedInvoiceLine[];
  readonly totals: DocumentTotals;
  readonly vesTotalEquivalent: Money | null;
  readonly outstandingBalance: Money;
};

/**
 * Computes the frozen lines, totals, VES equivalent (for USD invoices) and opened
 * `OutstandingBalance` when issuing an invoice (ADR-005, ADR-006, ADR-013).
 * - USD invoice: keeps USD unit prices and computes `vesTotalEquivalent` on totals at `frozenRate`.
 * - VES invoice: converts each line's USD unit price at `frozenRate`, then multiplies by quantity.
 * - Never includes IGTF (ADR-006).
 */
export function buildIssuedInvoiceLines(
  orderLines: readonly StoredSalesOrderLine[],
  productsById: ReadonlyMap<string, SalesOrderProductRef>,
  currency: Currency,
  frozenRate: Rate,
): { readonly ok: true; readonly value: BuiltIssuedInvoice } | InvoiceValidationFailure {
  const lines: IssuedInvoiceLine[] = [];

  for (const orderLine of orderLines) {
    const product = productsById.get(orderLine.productId);
    if (product === undefined) {
      throw new Error(`Product ${orderLine.productId} referenced by sales order line not found`);
    }

    let unitPrice = orderLine.unitPrice;
    if (currency === "VES") {
      const converted = convert(orderLine.unitPrice, "VES", frozenRate);
      if (!converted.ok) {
        return invalid([{ field: "lines", code: "AMOUNT_OUT_OF_RANGE" }]);
      }
      unitPrice = converted.value;
    }

    lines.push({
      position: orderLine.position,
      productId: orderLine.productId,
      quantity: orderLine.quantity,
      unitPrice,
      taxRate: product.taxRate,
    });
  }

  const totals = computeDocumentTotals(lines, currency);
  if (!totals.ok) {
    return invalid([
      {
        field: "lines",
        code: totals.error === "AMOUNT_OUT_OF_RANGE" ? "AMOUNT_OUT_OF_RANGE" : "OUT_OF_RANGE",
      },
    ]);
  }

  let vesTotalEquivalent: Money | null = null;
  if (currency === "USD") {
    const ves = computeVesEquivalent(totals.value.total, frozenRate);
    if (!ves.ok) {
      return invalid([{ field: "lines", code: "AMOUNT_OUT_OF_RANGE" }]);
    }
    vesTotalEquivalent = ves.value;
  }

  return ok({
    lines,
    totals: totals.value,
    vesTotalEquivalent,
    outstandingBalance: totals.value.total,
  });
}

export function calculateIssuedInvoiceTotals(
  invoice: Pick<StoredInvoice, "currency" | "lines">,
): DocumentTotals {
  const result = computeDocumentTotals(invoice.lines, invoice.currency);
  if (!result.ok) {
    throw new Error(`Failed to compute invoice totals: ${result.error}`);
  }
  return result.value;
}

export function calculateInvoiceVesEquivalent(
  invoice: Pick<StoredInvoice, "currency" | "frozenRate">,
  total: Money,
): Money | null {
  if (invoice.currency !== "USD" || invoice.frozenRate === null) return null;
  const result = computeVesEquivalent(total, invoice.frozenRate);
  if (!result.ok) {
    throw new Error(`Failed to compute VES equivalent for invoice: ${result.error}`);
  }
  return result.value;
}

export function reconstituteInvoice(input: {
  readonly id: string;
  readonly salesOrderId: string;
  readonly customerId: string;
  readonly currency: Currency;
  readonly documentDate: string;
  readonly status: DocumentStatus;
  readonly invoiceNumber: number | null;
  readonly frozenRate: string | null;
  readonly customerLegalName: string | null;
  readonly customerRif: string | null;
  readonly outstandingBalanceMinor: number | null;
  readonly lines: readonly StoredInvoiceLine[];
}): Result<StoredInvoice, "INVALID_STORED_INVOICE"> {
  const documentDate = parseCalendarDate(input.documentDate);
  if (!documentDate.ok) return err("INVALID_STORED_INVOICE");

  let frozenRate: Rate | null = null;
  if (input.frozenRate !== null) {
    const parsed = parseRate(input.frozenRate);
    if (!parsed.ok) return err("INVALID_STORED_INVOICE");
    frozenRate = parsed.value;
  }

  let outstandingBalance: Money | null = null;
  if (input.outstandingBalanceMinor !== null) {
    const parsedBalance = money(input.outstandingBalanceMinor, input.currency);
    if (!parsedBalance.ok) return err("INVALID_STORED_INVOICE");
    outstandingBalance = parsedBalance.value;
  }

  if (input.status === "DRAFT") {
    if (
      input.invoiceNumber !== null ||
      frozenRate !== null ||
      input.customerLegalName !== null ||
      input.customerRif !== null ||
      outstandingBalance !== null
    ) {
      return err("INVALID_STORED_INVOICE");
    }
  } else {
    if (
      input.invoiceNumber === null ||
      input.invoiceNumber < 1 ||
      frozenRate === null ||
      input.customerLegalName === null ||
      input.customerRif === null ||
      outstandingBalance === null
    ) {
      return err("INVALID_STORED_INVOICE");
    }
  }

  return ok({
    id: input.id,
    salesOrderId: input.salesOrderId,
    customerId: input.customerId,
    currency: input.currency,
    documentDate: documentDate.value,
    status: input.status,
    invoiceNumber: input.invoiceNumber,
    frozenRate,
    customerLegalName: input.customerLegalName,
    customerRif: input.customerRif,
    outstandingBalance,
    lines: input.lines,
  });
}

export type NumberingOp =
  | { readonly type: "CREATE"; readonly id: string }
  | { readonly type: "DELETE"; readonly index: number }
  | { readonly type: "ISSUE"; readonly index: number };

/** Pure reference model of gapless sequential numbering across draft creation, deletion and issue (ADR-013). */
export function applyInvoiceNumberingOps(ops: readonly NumberingOp[]): number[] {
  const drafts: string[] = [];
  const issuedNumbers: number[] = [];
  let nextNumber = 1;

  for (const op of ops) {
    if (op.type === "CREATE") {
      drafts.push(op.id);
    } else if (op.type === "DELETE") {
      if (drafts.length === 0) continue;
      drafts.splice(op.index % drafts.length, 1);
    } else {
      if (drafts.length === 0) continue;
      drafts.splice(op.index % drafts.length, 1);
      issuedNumbers.push(nextNumber);
      nextNumber += 1;
    }
  }

  return issuedNumbers;
}
