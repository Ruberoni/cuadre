import { err, isUuid } from "@cuadre/shared-kernel";
import {
  createProduct,
  type Product,
  type ProductInput,
  type ProductValidationFailure,
} from "../domain/product.ts";
import type { ProductRepository } from "./product-repository.ts";

/** A failed result of the same shape as `Result` (ADR-009); a duplicate SKU names the code. */
export type UpdateProductResult =
  | { ok: true; value: Product }
  | { ok: false; error: "NOT_FOUND" }
  | { ok: false; error: "SKU_ALREADY_EXISTS"; sku: string }
  | ProductValidationFailure;

export async function updateProductUseCase(
  products: ProductRepository,
  id: string,
  input: ProductInput,
): Promise<UpdateProductResult> {
  if (!isUuid(id)) return err("NOT_FOUND");
  const product = createProduct(input);
  if (!product.ok) return product;
  const updated = await products.update(id, product.value);
  if (updated.ok) return updated;
  if (updated.error === "SKU_ALREADY_EXISTS") {
    return { ok: false, error: "SKU_ALREADY_EXISTS", sku: product.value.sku };
  }
  return err("NOT_FOUND");
}
