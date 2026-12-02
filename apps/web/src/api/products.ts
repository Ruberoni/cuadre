import {
  type CreateProductRequest,
  type ListProductsQuery,
  ListProductsResponse,
  Product,
} from "@cuadre/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest, unwrapOrThrow } from "./client.ts";

function listPath(query: ListProductsQuery): string {
  const params = new URLSearchParams({
    sort: query.sort,
    order: query.order,
    page: String(query.page),
  });
  if (query.q !== undefined && query.q !== "") params.set("q", query.q);
  return `/products?${params}`;
}

/** One page of the product list. Keeps the previous page on screen while the next one loads. */
export function useProducts(query: ListProductsQuery, enabled = true) {
  return useQuery({
    queryKey: ["products", query],
    queryFn: async () => unwrapOrThrow(await apiRequest(listPath(query), ListProductsResponse)),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Fetches every page of products so comboboxes show the entire catalog. */
export function useAllProducts(enabled = true) {
  return useQuery({
    queryKey: ["products", "all"],
    queryFn: async () => {
      const first = unwrapOrThrow(
        await apiRequest(listPath({ sort: "sku", order: "asc", page: 1 }), ListProductsResponse),
      );
      const totalPages = Math.ceil(first.total / first.pageSize);
      if (totalPages <= 1) return first.items;
      const rest = await Promise.all(
        Array.from({ length: totalPages - 1 }, (_, i) =>
          apiRequest(
            listPath({ sort: "sku", order: "asc", page: i + 2 }),
            ListProductsResponse,
          ).then(unwrapOrThrow),
        ),
      );
      return [...first.items, ...rest.flatMap((page) => page.items)];
    },
    enabled,
  });
}

export function createProduct(request: CreateProductRequest) {
  return apiRequest("/products", Product, { method: "POST", body: request });
}

/** Creates a product and refreshes every cached list. Resolves to the `Result`, never throws. */
export function useCreateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createProduct,
    onSuccess: (result) => {
      if (result.ok) return queryClient.invalidateQueries({ queryKey: ["products"] });
    },
  });
}
