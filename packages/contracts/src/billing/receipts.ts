import { z } from "zod";
import type { Role } from "../auth/session.ts";
import { DOCUMENT_STATUSES } from "../documents.ts";
import { CurrencySchema, MoneyDto } from "../money.ts";

export const RECEIPTS_PAGE_SIZE = 25;

/**
 * Who may call the receipt routes (PLAN → Roles): `admin` and `sales` read and write;
 * `purchasing` and `warehouse` have no access.
 */
export const RECEIPT_ROLES: Readonly<Record<"read" | "write", readonly Role[]>> = {
  read: ["admin", "sales"],
  write: ["admin", "sales"],
};

export const RECEIPT_ISSUE_CODES = [
  "REQUIRED",
  "INVALID",
  "INVALID_DATE",
  "DOCUMENT_DATE_IN_FUTURE",
  "NOT_FOUND",
  "NOT_POSITIVE",
  "OUT_OF_RANGE",
  "AMOUNT_OUT_OF_RANGE",
] as const;
export type ReceiptIssueCode = (typeof RECEIPT_ISSUE_CODES)[number];

export const ReceiptIdParam = z.object({ id: z.string() });
export type ReceiptIdParam = z.infer<typeof ReceiptIdParam>;

export const CreateReceiptRequest = z.object({
  invoiceId: z.string(),
  documentDate: z.string(),
  currency: CurrencySchema,
  amountMinor: z.number().int(),
});
export type CreateReceiptRequest = z.infer<typeof CreateReceiptRequest>;

export const UpdateReceiptRequest = z.object({
  documentDate: z.string(),
  currency: CurrencySchema,
  amountMinor: z.number().int(),
});
export type UpdateReceiptRequest = z.infer<typeof UpdateReceiptRequest>;

const ReceiptInvoiceRef = z.object({
  id: z.uuid(),
  invoiceNumber: z.string().nullable(),
  currency: CurrencySchema,
  outstandingBalance: MoneyDto.nullable(),
});

const ReceiptCustomer = z.object({
  id: z.uuid(),
  rif: z.string(),
  name: z.string(),
});

export const Receipt = z.object({
  id: z.uuid(),
  invoice: ReceiptInvoiceRef,
  customer: ReceiptCustomer,
  documentDate: z.string(),
  currency: CurrencySchema,
  amount: MoneyDto,
  status: z.enum(DOCUMENT_STATUSES),
  frozenRate: z.string().nullable(),
  /** Amount applied to the invoice's outstanding balance (in invoice currency) once issued. */
  appliedAmount: MoneyDto.nullable(),
  /** Applied IGTF percentage (0 for VES, configured rate for USD) once issued. */
  igtfRatePercent: z.number().int().min(0).max(100).nullable(),
  /** IGTF charged on top of the receipt (in receipt currency) once issued; 0 for VES. */
  igtf: MoneyDto.nullable(),
  /** Total paid by the customer (`amount + igtf`, in receipt currency) once issued. */
  totalPaid: MoneyDto.nullable(),
});
export type Receipt = z.infer<typeof Receipt>;

export const ReceiptSummary = z.object({
  id: z.uuid(),
  invoiceId: z.uuid(),
  invoiceNumber: z.string().nullable(),
  invoiceCurrency: CurrencySchema,
  customer: ReceiptCustomer,
  documentDate: z.string(),
  currency: CurrencySchema,
  amount: MoneyDto,
  status: z.enum(DOCUMENT_STATUSES),
  appliedAmount: MoneyDto.nullable(),
  igtf: MoneyDto.nullable(),
  totalPaid: MoneyDto.nullable(),
});
export type ReceiptSummary = z.infer<typeof ReceiptSummary>;

export const ListReceiptsQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  invoiceId: z.uuid().optional(),
});
export type ListReceiptsQuery = z.infer<typeof ListReceiptsQuery>;

export const ListReceiptsResponse = z.object({
  items: z.array(ReceiptSummary),
  total: z.number().int().min(0),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
});
export type ListReceiptsResponse = z.infer<typeof ListReceiptsResponse>;
