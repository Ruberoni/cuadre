import { z } from "zod";
import type { Role } from "../auth/session.ts";
import { TAX_RATES, UNITS_OF_MEASURE } from "../catalog/products.ts";
import { DOCUMENT_STATUSES, DocumentTotals } from "../documents.ts";
import { MoneyDto } from "../money.ts";

export const SALES_ORDERS_PAGE_SIZE = 25;

/**
 * Who may call the sales-order routes (PLAN → Roles):
 * `admin` and `sales` write; `warehouse` reads; `purchasing` has no access.
 */
export const SALES_ORDER_ROLES: Readonly<Record<"read" | "write", readonly Role[]>> = {
  read: ["admin", "sales", "warehouse"],
  write: ["admin", "sales"],
};

export const SALES_ORDER_ISSUE_CODES = [
  "REQUIRED",
  "INVALID",
  "INVALID_DATE",
  "DOCUMENT_DATE_IN_FUTURE",
  "INVALID_FORMAT",
  "NOT_POSITIVE",
  "OUT_OF_RANGE",
  "AMOUNT_OUT_OF_RANGE",
  "QUANTITY_NOT_WHOLE",
  "QUANTITY_TOO_PRECISE",
  "CURRENCY_MISMATCH",
  "NOT_FOUND",
] as const;
export type SalesOrderIssueCode = (typeof SALES_ORDER_ISSUE_CODES)[number];

export const SalesOrderIdParam = z.object({
  id: z.string(),
});
export type SalesOrderIdParam = z.infer<typeof SalesOrderIdParam>;

export const SalesOrderLineInput = z.object({
  productId: z.string(),
  /** Canonical dot-decimal string (e.g. `"20"`, `"12.345"`), never a float. */
  quantity: z.string(),
  unitPrice: MoneyDto,
});
export type SalesOrderLineInput = z.infer<typeof SalesOrderLineInput>;

/** Wire shape for creating or updating a draft sales order (always priced in USD). Empty `lines` is allowed in Draft. */
export const SaveSalesOrderRequest = z.object({
  customerId: z.string(),
  documentDate: z.string(),
  lines: z.array(SalesOrderLineInput),
});
export type SaveSalesOrderRequest = z.infer<typeof SaveSalesOrderRequest>;

export const SalesOrderCustomer = z.object({
  id: z.uuid(),
  rif: z.string(),
  name: z.string(),
});
export type SalesOrderCustomer = z.infer<typeof SalesOrderCustomer>;

export const SalesOrderLine = z.object({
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
export type SalesOrderLine = z.infer<typeof SalesOrderLine>;

export const SalesOrderTotals = DocumentTotals;
export type SalesOrderTotals = DocumentTotals;

export const SalesOrderInvoiceRef = z.object({
  id: z.uuid(),
  status: z.enum(DOCUMENT_STATUSES),
  invoiceNumber: z.string().nullable(),
});
export type SalesOrderInvoiceRef = z.infer<typeof SalesOrderInvoiceRef>;

export const SalesOrder = z.object({
  id: z.uuid(),
  customer: SalesOrderCustomer,
  documentDate: z.string(),
  status: z.enum(DOCUMENT_STATUSES),
  frozenRate: z.string().nullable(),
  lines: z.array(SalesOrderLine),
  totals: SalesOrderTotals,
  vesTotalEquivalent: MoneyDto.nullable(),
  invoice: SalesOrderInvoiceRef.nullable(),
});
export type SalesOrder = z.infer<typeof SalesOrder>;

export const SalesOrderSummary = z.object({
  id: z.uuid(),
  customer: SalesOrderCustomer,
  documentDate: z.string(),
  status: z.enum(DOCUMENT_STATUSES),
  frozenRate: z.string().nullable(),
  lineCount: z.number().int().min(0),
  totals: SalesOrderTotals,
  vesTotalEquivalent: MoneyDto.nullable(),
  invoice: SalesOrderInvoiceRef.nullable(),
});
export type SalesOrderSummary = z.infer<typeof SalesOrderSummary>;

export const ListSalesOrdersQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
});
export type ListSalesOrdersQuery = z.infer<typeof ListSalesOrdersQuery>;

export const ListSalesOrdersResponse = z.object({
  items: z.array(SalesOrderSummary),
  total: z.number().int().min(0),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
});
export type ListSalesOrdersResponse = z.infer<typeof ListSalesOrdersResponse>;
