import type { CreateSalesOrderResult } from "../application/create-sales-order.ts";
import type { DeleteSalesOrderResult } from "../application/delete-sales-order.ts";
import type { GetSalesOrderResult } from "../application/get-sales-order.ts";
import type { IssueSalesOrderResult } from "../application/issue-sales-order.ts";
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
