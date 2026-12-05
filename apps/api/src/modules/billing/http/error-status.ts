import type { CreatePaymentResult } from "../application/create-payment.ts";
import type { CreateReceiptResult } from "../application/create-receipt.ts";
import type { DeletePaymentResult } from "../application/delete-payment.ts";
import type { DeleteReceiptResult } from "../application/delete-receipt.ts";
import type { GetPaymentResult } from "../application/get-payment.ts";
import type { GetReceiptResult } from "../application/get-receipt.ts";
import type { IssuePaymentResult } from "../application/issue-payment.ts";
import type { IssueReceiptResult } from "../application/issue-receipt.ts";
import type { UpdatePaymentResult } from "../application/update-payment.ts";
import type { UpdateReceiptResult } from "../application/update-receipt.ts";

type CreateFailureCode = Extract<CreateReceiptResult, { ok: false }>["error"];
type UpdateFailureCode = Extract<UpdateReceiptResult, { ok: false }>["error"];
type DeleteFailureCode = Extract<DeleteReceiptResult, { ok: false }>["error"];
type GetFailureCode = Extract<GetReceiptResult, { ok: false }>["error"];
type IssueFailureCode = Extract<IssueReceiptResult, { ok: false }>["error"];

type CreatePaymentFailureCode = Extract<CreatePaymentResult, { ok: false }>["error"];
type UpdatePaymentFailureCode = Extract<UpdatePaymentResult, { ok: false }>["error"];
type DeletePaymentFailureCode = Extract<DeletePaymentResult, { ok: false }>["error"];
type GetPaymentFailureCode = Extract<GetPaymentResult, { ok: false }>["error"];
type IssuePaymentFailureCode = Extract<IssuePaymentResult, { ok: false }>["error"];

export const CREATE_RECEIPT_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  INVOICE_NOT_ISSUED: 409,
} as const satisfies Record<CreateFailureCode, 400 | 409>;

export const UPDATE_RECEIPT_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  DOCUMENT_NOT_DRAFT: 409,
} as const satisfies Record<UpdateFailureCode, 400 | 404 | 409>;

export const DELETE_RECEIPT_ERROR_STATUS = {
  NOT_FOUND: 404,
  DOCUMENT_NOT_DRAFT: 409,
} as const satisfies Record<DeleteFailureCode, 404 | 409>;

export const GET_RECEIPT_ERROR_STATUS = {
  NOT_FOUND: 404,
} as const satisfies Record<GetFailureCode, 404>;

export const ISSUE_RECEIPT_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  DOCUMENT_NOT_DRAFT: 409,
  EMPTY_DOCUMENT: 409,
  INVOICE_NOT_ISSUED: 409,
  MISSING_EXCHANGE_RATE: 409,
  RECEIPT_EXCEEDS_BALANCE: 409,
} as const satisfies Record<IssueFailureCode, 400 | 404 | 409>;

export const CREATE_PAYMENT_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  GOODS_RECEIPT_NOT_ISSUED: 409,
} as const satisfies Record<CreatePaymentFailureCode, 400 | 409>;

export const UPDATE_PAYMENT_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  DOCUMENT_NOT_DRAFT: 409,
} as const satisfies Record<UpdatePaymentFailureCode, 400 | 404 | 409>;

export const DELETE_PAYMENT_ERROR_STATUS = {
  NOT_FOUND: 404,
  DOCUMENT_NOT_DRAFT: 409,
} as const satisfies Record<DeletePaymentFailureCode, 404 | 409>;

export const GET_PAYMENT_ERROR_STATUS = {
  NOT_FOUND: 404,
} as const satisfies Record<GetPaymentFailureCode, 404>;

export const ISSUE_PAYMENT_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  DOCUMENT_NOT_DRAFT: 409,
  EMPTY_DOCUMENT: 409,
  GOODS_RECEIPT_NOT_ISSUED: 409,
  MISSING_EXCHANGE_RATE: 409,
  PAYMENT_EXCEEDS_BALANCE: 409,
} as const satisfies Record<IssuePaymentFailureCode, 400 | 404 | 409>;
