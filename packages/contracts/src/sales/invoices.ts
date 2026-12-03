import { z } from "zod";
import type { Role } from "../auth/session.ts";
import { TAX_RATES, UNITS_OF_MEASURE } from "../catalog/products.ts";
import { DOCUMENT_STATUSES, DocumentTotals } from "../documents.ts";
import { CurrencySchema, MoneyDto } from "../money.ts";

export const INVOICES_PAGE_SIZE = 25;

/**
 * Who may call the invoice routes (PLAN → Roles): `admin` and `sales` read and write;
 * `purchasing` and `warehouse` have no access.
 */
export const INVOICE_ROLES: Readonly<Record<"read" | "write", readonly Role[]>> = {
  read: ["admin", "sales"],
  write: ["admin", "sales"],
};

export const INVOICE_ISSUE_CODES = [
  "REQUIRED",
  "INVALID",
  "INVALID_DATE",
  "DOCUMENT_DATE_IN_FUTURE",
  "NOT_FOUND",
  "OUT_OF_RANGE",
  "AMOUNT_OUT_OF_RANGE",
] as const;
export type InvoiceIssueCode = (typeof INVOICE_ISSUE_CODES)[number];

export const InvoiceIdParam = z.object({ id: z.string() });
export type InvoiceIdParam = z.infer<typeof InvoiceIdParam>;

export const CreateInvoiceRequest = z.object({
  salesOrderId: z.string(),
  currency: CurrencySchema,
  documentDate: z.string(),
});
export type CreateInvoiceRequest = z.infer<typeof CreateInvoiceRequest>;

export const UpdateInvoiceRequest = z.object({
  currency: CurrencySchema,
  documentDate: z.string(),
});
export type UpdateInvoiceRequest = z.infer<typeof UpdateInvoiceRequest>;

export const InvoiceLine = z.object({
  id: z.uuid(),
  productId: z.uuid(),
  productSku: z.string(),
  productName: z.string(),
  unitOfMeasure: z.enum(UNITS_OF_MEASURE),
  taxRate: z.enum(TAX_RATES),
  quantity: z.string(),
  unitPrice: MoneyDto,
  lineTotal: MoneyDto,
});
export type InvoiceLine = z.infer<typeof InvoiceLine>;

export const InvoiceTotals = DocumentTotals;
export type InvoiceTotals = DocumentTotals;

const InvoiceSalesOrderRef = z.object({
  id: z.uuid(),
  documentDate: z.string(),
});

const InvoiceCustomer = z.object({
  id: z.uuid(),
  rif: z.string(),
  name: z.string(),
});

export const BusinessInfo = z.object({
  name: z.string(),
  rif: z.string(),
  address: z.string(),
});
export type BusinessInfo = z.infer<typeof BusinessInfo>;

/** Invoices never carry IGTF (ADR-006). */
export const Invoice = z.object({
  id: z.uuid(),
  /** 8-digit zero-padded sequential number (`00000001`) once issued; `null` while Draft. */
  invoiceNumber: z.string().nullable(),
  business: BusinessInfo,
  salesOrder: InvoiceSalesOrderRef,
  customer: InvoiceCustomer,
  currency: CurrencySchema,
  documentDate: z.string(),
  status: z.enum(DOCUMENT_STATUSES),
  frozenRate: z.string().nullable(),
  lines: z.array(InvoiceLine),
  totals: InvoiceTotals,
  vesTotalEquivalent: MoneyDto.nullable(),
  /** Receivable balance in the document's currency once issued; `null` while Draft. */
  outstandingBalance: MoneyDto.nullable(),
});
export type Invoice = z.infer<typeof Invoice>;

export const InvoiceSummary = z.object({
  id: z.uuid(),
  invoiceNumber: z.string().nullable(),
  salesOrderId: z.uuid(),
  customer: InvoiceCustomer,
  currency: CurrencySchema,
  documentDate: z.string(),
  status: z.enum(DOCUMENT_STATUSES),
  lineCount: z.number().int().min(0),
  totals: InvoiceTotals,
  outstandingBalance: MoneyDto.nullable(),
});
export type InvoiceSummary = z.infer<typeof InvoiceSummary>;

export const ListInvoicesQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
});
export type ListInvoicesQuery = z.infer<typeof ListInvoicesQuery>;

export const ListInvoicesResponse = z.object({
  items: z.array(InvoiceSummary),
  total: z.number().int().min(0),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
});
export type ListInvoicesResponse = z.infer<typeof ListInvoicesResponse>;
