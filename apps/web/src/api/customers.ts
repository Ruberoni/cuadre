import {
  type CreateCustomerRequest,
  Customer,
  type ListCustomersQuery,
  ListCustomersResponse,
  type UpdateCustomerRequest,
} from "@cuadre/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest, unwrapOrThrow } from "./client.ts";
import { partnerListPath } from "./partners.ts";

/** One page of the customer list. Keeps the previous page on screen while the next one loads. */
export function useCustomers(query: ListCustomersQuery, enabled = true) {
  return useQuery({
    queryKey: ["customers", query],
    queryFn: async () =>
      unwrapOrThrow(await apiRequest(partnerListPath("/customers", query), ListCustomersResponse)),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Fetches every page of customers so select lists show all customers. */
export function useAllCustomers(enabled = true) {
  return useQuery({
    queryKey: ["customers", "all"],
    queryFn: async () => {
      const first = unwrapOrThrow(
        await apiRequest(
          partnerListPath("/customers", { sort: "name", order: "asc", page: 1 }),
          ListCustomersResponse,
        ),
      );
      const totalPages = Math.ceil(first.total / first.pageSize);
      if (totalPages <= 1) return first.items;
      const rest = await Promise.all(
        Array.from({ length: totalPages - 1 }, (_, i) =>
          apiRequest(
            partnerListPath("/customers", { sort: "name", order: "asc", page: i + 2 }),
            ListCustomersResponse,
          ).then(unwrapOrThrow),
        ),
      );
      return [...first.items, ...rest.flatMap((page) => page.items)];
    },
    enabled,
  });
}

function createCustomer(request: CreateCustomerRequest) {
  return apiRequest("/customers", Customer, { method: "POST", body: request });
}

/** Creates or promotes a customer and refreshes every cached list. Resolves to the `Result`, never throws. */
export function useCreateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createCustomer,
    onSuccess: (result) => {
      if (result.ok) return queryClient.invalidateQueries({ queryKey: ["customers"] });
    },
  });
}

function updateCustomer({ id, request }: { id: string; request: UpdateCustomerRequest }) {
  return apiRequest(`/customers/${id}`, Customer, { method: "PUT", body: request });
}

/** Updates a customer and refreshes both customer and supplier lists (partners may hold both roles). */
export function useUpdateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateCustomer,
    onSuccess: (result) => {
      if (result.ok) {
        return Promise.all([
          queryClient.invalidateQueries({ queryKey: ["customers"] }),
          queryClient.invalidateQueries({ queryKey: ["suppliers"] }),
        ]);
      }
    },
  });
}
