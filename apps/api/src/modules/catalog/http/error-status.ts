import type { CreateProductResult } from "../application/create-product.ts";
import type { GetProductResult } from "../application/get-product.ts";
import type { UpdateProductResult } from "../application/update-product.ts";

type CreateFailureCode = Extract<CreateProductResult, { ok: false }>["error"];
type GetFailureCode = Extract<GetProductResult, { ok: false }>["error"];
type UpdateFailureCode = Extract<UpdateProductResult, { ok: false }>["error"];

/** Exhaustive: a new failure code of the use case does not compile until it has a status. */
export const CREATE_PRODUCT_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  SKU_ALREADY_EXISTS: 409,
} as const satisfies Record<CreateFailureCode, 400 | 409>;

export const GET_PRODUCT_ERROR_STATUS = {
  NOT_FOUND: 404,
} as const satisfies Record<GetFailureCode, 404>;

export const UPDATE_PRODUCT_ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  SKU_ALREADY_EXISTS: 409,
} as const satisfies Record<UpdateFailureCode, 400 | 404 | 409>;
