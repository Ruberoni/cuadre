import {
  type CreateSupplierRequest,
  type ListSuppliersQuery,
  ListSuppliersResponse,
  Supplier,
  type UpdateSupplierRequest,
} from "@cuadre/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest, unwrapOrThrow } from "./client.ts";
import { partnerListPath } from "./partners.ts";

/** One page of the supplier list. Keeps the previous page on screen while the next one loads. */
export function useSuppliers(query: ListSuppliersQuery, enabled = true) {
  return useQuery({
    queryKey: ["suppliers", query],
    queryFn: async () =>
      unwrapOrThrow(await apiRequest(partnerListPath("/suppliers", query), ListSuppliersResponse)),
    placeholderData: keepPreviousData,
    enabled,
  });
}

function createSupplier(request: CreateSupplierRequest) {
  return apiRequest("/suppliers", Supplier, { method: "POST", body: request });
}

/** Creates or promotes a supplier and refreshes every cached list. Resolves to the `Result`, never throws. */
export function useCreateSupplier() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createSupplier,
    onSuccess: (result) => {
      if (result.ok) return queryClient.invalidateQueries({ queryKey: ["suppliers"] });
    },
  });
}

function updateSupplier({ id, request }: { id: string; request: UpdateSupplierRequest }) {
  return apiRequest(`/suppliers/${id}`, Supplier, { method: "PUT", body: request });
}

/** Updates a supplier and refreshes both supplier and customer lists (partners may hold both roles). */
export function useUpdateSupplier() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateSupplier,
    onSuccess: (result) => {
      if (result.ok) {
        return Promise.all([
          queryClient.invalidateQueries({ queryKey: ["suppliers"] }),
          queryClient.invalidateQueries({ queryKey: ["customers"] }),
        ]);
      }
    },
  });
}
