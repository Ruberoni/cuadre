import {
  type CreateProductRequest,
  type ListProductsQuery,
  ListProductsResponse,
  Product,
  type UpdateProductRequest,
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

/** One product by id, for the edit form. */
export function useProduct(id: string, enabled = true) {
  return useQuery({
    queryKey: ["products", "detail", id],
    queryFn: async () =>
      unwrapOrThrow(await apiRequest(`/products/${encodeURIComponent(id)}`, Product)),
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

function createProduct(request: CreateProductRequest) {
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

/** Updates a product and refreshes cached product queries. Resolves to the `Result`, never throws. */
export function useUpdateProduct(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: UpdateProductRequest) =>
      apiRequest(`/products/${encodeURIComponent(id)}`, Product, { method: "PUT", body: request }),
    onSuccess: (result) => {
      if (result.ok) {
        queryClient.setQueryData(["products", "detail", id], result.value);
        return queryClient.invalidateQueries({ queryKey: ["products"] });
      }
    },
  });
}
