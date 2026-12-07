import type { CreateCustomerResult } from "../application/create-customer.ts";
import type { CreateSupplierResult } from "../application/create-supplier.ts";
import type { GetCustomerResult } from "../application/get-customer.ts";
import type { GetSupplierResult } from "../application/get-supplier.ts";
import type { UpdateCustomerResult } from "../application/update-customer.ts";
import type { UpdateSupplierResult } from "../application/update-supplier.ts";

type CreateSupplierError = Extract<CreateSupplierResult, { ok: false }>["error"];
type GetSupplierError = Extract<GetSupplierResult, { ok: false }>["error"];
type UpdateSupplierError = Extract<UpdateSupplierResult, { ok: false }>["error"];
type CreateCustomerError = Extract<CreateCustomerResult, { ok: false }>["error"];
type GetCustomerError = Extract<GetCustomerResult, { ok: false }>["error"];
type UpdateCustomerError = Extract<UpdateCustomerResult, { ok: false }>["error"];

/**
 * Exhaustive maps from use-case failure code to HTTP status (ADR-009). Adding a failure to a use
 * case without mapping it here fails to compile.
 */
export const CREATE_SUPPLIER_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  RIF_ALREADY_EXISTS: 409,
  PARTNER_ALREADY_EXISTS: 409,
} as const satisfies Record<CreateSupplierError, 400 | 409>;

export const GET_SUPPLIER_ERROR_STATUS = {
  NOT_FOUND: 404,
} as const satisfies Record<GetSupplierError, 404>;

export const UPDATE_SUPPLIER_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  RIF_ALREADY_EXISTS: 409,
} as const satisfies Record<UpdateSupplierError, 400 | 404 | 409>;

export const CREATE_CUSTOMER_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  RIF_ALREADY_EXISTS: 409,
  PARTNER_ALREADY_EXISTS: 409,
} as const satisfies Record<CreateCustomerError, 400 | 409>;

export const GET_CUSTOMER_ERROR_STATUS = {
  NOT_FOUND: 404,
} as const satisfies Record<GetCustomerError, 404>;

export const UPDATE_CUSTOMER_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  RIF_ALREADY_EXISTS: 409,
} as const satisfies Record<UpdateCustomerError, 400 | 404 | 409>;
