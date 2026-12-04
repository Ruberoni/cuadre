import { z } from "zod";
import type { Role } from "../auth/session.ts";
import { DOCUMENT_STATUSES } from "../documents.ts";
import { CurrencySchema, MoneyDto } from "../money.ts";

export const PAYMENTS_PAGE_SIZE = 25;

/**
 * Who may call the payment routes (PLAN → Roles): `admin` and `purchasing` read and write;
 * `sales` and `warehouse` have no access.
 */
export const PAYMENT_ROLES: Readonly<Record<"read" | "write", readonly Role[]>> = {
  read: ["admin", "purchasing"],
  write: ["admin", "purchasing"],
};

export const PAYMENT_ISSUE_CODES = [
  "REQUIRED",
  "INVALID",
  "INVALID_DATE",
  "DOCUMENT_DATE_IN_FUTURE",
  "NOT_FOUND",
  "NOT_POSITIVE",
  "OUT_OF_RANGE",
  "AMOUNT_OUT_OF_RANGE",
] as const;
export type PaymentIssueCode = (typeof PAYMENT_ISSUE_CODES)[number];

export const PaymentIdParam = z.object({ id: z.string() });
export type PaymentIdParam = z.infer<typeof PaymentIdParam>;

export const CreatePaymentRequest = z.object({
  goodsReceiptId: z.string(),
  documentDate: z.string(),
  currency: CurrencySchema,
  amountMinor: z.number().int(),
});
export type CreatePaymentRequest = z.infer<typeof CreatePaymentRequest>;

export const UpdatePaymentRequest = z.object({
  documentDate: z.string(),
  currency: CurrencySchema,
  amountMinor: z.number().int(),
});
export type UpdatePaymentRequest = z.infer<typeof UpdatePaymentRequest>;

const PaymentGoodsReceiptRef = z.object({
  id: z.uuid(),
  documentDate: z.string(),
  supplierInvoiceNumber: z.string(),
  controlNumber: z.string(),
  currency: CurrencySchema,
  /** Payable balance in the goods receipt's currency; `null` while the receipt is a draft. */
  outstandingBalance: MoneyDto.nullable(),
});

const PaymentSupplier = z.object({
  id: z.uuid(),
  rif: z.string(),
  name: z.string(),
});

/** A payment settles exactly one issued goods receipt (ADR-005, ADR-013). Payments never carry IGTF (ADR-006). */
export const Payment = z.object({
  id: z.uuid(),
  goodsReceipt: PaymentGoodsReceiptRef,
  supplier: PaymentSupplier,
  documentDate: z.string(),
  currency: CurrencySchema,
  amount: MoneyDto,
  status: z.enum(DOCUMENT_STATUSES),
  frozenRate: z.string().nullable(),
  /** Amount applied to the goods receipt's outstanding balance (in the receipt's currency) once issued. */
  appliedAmount: MoneyDto.nullable(),
});
export type Payment = z.infer<typeof Payment>;

export const PaymentSummary = z.object({
  id: z.uuid(),
  goodsReceiptId: z.uuid(),
  supplierInvoiceNumber: z.string(),
  supplier: PaymentSupplier,
  documentDate: z.string(),
  currency: CurrencySchema,
  amount: MoneyDto,
  status: z.enum(DOCUMENT_STATUSES),
  appliedAmount: MoneyDto.nullable(),
});
export type PaymentSummary = z.infer<typeof PaymentSummary>;

export const ListPaymentsQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  goodsReceiptId: z.uuid().optional(),
});
export type ListPaymentsQuery = z.infer<typeof ListPaymentsQuery>;

export const ListPaymentsResponse = z.object({
  items: z.array(PaymentSummary),
  total: z.number().int().min(0),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
});
export type ListPaymentsResponse = z.infer<typeof ListPaymentsResponse>;
