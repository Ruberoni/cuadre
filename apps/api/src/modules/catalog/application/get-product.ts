import { err, isUuid, ok, type Result } from "@cuadre/shared-kernel";
import type { Product } from "../domain/product.ts";
import type { ProductRepository } from "./product-repository.ts";

export type GetProductResult = Result<Product, "NOT_FOUND">;

export async function getProductUseCase(
  products: ProductRepository,
  id: string,
): Promise<GetProductResult> {
  if (!isUuid(id)) return err("NOT_FOUND");
  const product = await products.findById(id);
  return product === null ? err("NOT_FOUND") : ok(product);
}
