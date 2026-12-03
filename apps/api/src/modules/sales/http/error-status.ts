import type { CreateInvoiceResult } from "../application/create-invoice.ts";
import type { CreateSalesOrderResult } from "../application/create-sales-order.ts";
import type { DeleteInvoiceResult } from "../application/delete-invoice.ts";
import type { DeleteSalesOrderResult } from "../application/delete-sales-order.ts";
import type { GetInvoiceResult } from "../application/get-invoice.ts";
import type { GetSalesOrderResult } from "../application/get-sales-order.ts";
import type { IssueInvoiceResult } from "../application/issue-invoice.ts";
import type { IssueSalesOrderResult } from "../application/issue-sales-order.ts";
import type { UpdateInvoiceResult } from "../application/update-invoice.ts";
import type { UpdateSalesOrderResult } from "../application/update-sales-order.ts";

type CreateFailureCode = Extract<CreateSalesOrderResult, { ok: false }>["error"];
type UpdateFailureCode = Extract<UpdateSalesOrderResult, { ok: false }>["error"];
type DeleteFailureCode = Extract<DeleteSalesOrderResult, { ok: false }>["error"];
type GetFailureCode = Extract<GetSalesOrderResult, { ok: false }>["error"];
type IssueFailureCode = Extract<IssueSalesOrderResult, { ok: false }>["error"];

export const CREATE_SALES_ORDER_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
} as const satisfies Record<CreateFailureCode, 400>;

export const UPDATE_SALES_ORDER_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  DOCUMENT_NOT_DRAFT: 409,
} as const satisfies Record<UpdateFailureCode, 400 | 404 | 409>;

export const DELETE_SALES_ORDER_ERROR_STATUS = {
  NOT_FOUND: 404,
  DOCUMENT_NOT_DRAFT: 409,
} as const satisfies Record<DeleteFailureCode, 404 | 409>;

export const GET_SALES_ORDER_ERROR_STATUS = {
  NOT_FOUND: 404,
} as const satisfies Record<GetFailureCode, 404>;

export const ISSUE_SALES_ORDER_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  DOCUMENT_NOT_DRAFT: 409,
  EMPTY_DOCUMENT: 409,
  MISSING_EXCHANGE_RATE: 409,
} as const satisfies Record<IssueFailureCode, 400 | 404 | 409>;

type CreateInvoiceFailureCode = Extract<CreateInvoiceResult, { ok: false }>["error"];
type UpdateInvoiceFailureCode = Extract<UpdateInvoiceResult, { ok: false }>["error"];
type DeleteInvoiceFailureCode = Extract<DeleteInvoiceResult, { ok: false }>["error"];
type GetInvoiceFailureCode = Extract<GetInvoiceResult, { ok: false }>["error"];
type IssueInvoiceFailureCode = Extract<IssueInvoiceResult, { ok: false }>["error"];

export const CREATE_INVOICE_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  INVOICE_ALREADY_EXISTS: 409,
  SALES_ORDER_NOT_ISSUED: 409,
} as const satisfies Record<CreateInvoiceFailureCode, 400 | 409>;

export const UPDATE_INVOICE_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  DOCUMENT_NOT_DRAFT: 409,
  SALES_ORDER_NOT_ISSUED: 409,
} as const satisfies Record<UpdateInvoiceFailureCode, 400 | 404 | 409>;

export const DELETE_INVOICE_ERROR_STATUS = {
  NOT_FOUND: 404,
  DOCUMENT_NOT_DRAFT: 409,
} as const satisfies Record<DeleteInvoiceFailureCode, 404 | 409>;

export const GET_INVOICE_ERROR_STATUS = {
  NOT_FOUND: 404,
} as const satisfies Record<GetInvoiceFailureCode, 404>;

export const ISSUE_INVOICE_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  DOCUMENT_NOT_DRAFT: 409,
  EMPTY_DOCUMENT: 409,
  SALES_ORDER_NOT_ISSUED: 409,
  MISSING_EXCHANGE_RATE: 409,
  INSUFFICIENT_STOCK: 409,
} as const satisfies Record<IssueInvoiceFailureCode, 400 | 404 | 409>;
