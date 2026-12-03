import {
  type ListSalesOrdersQuery,
  ListSalesOrdersResponse,
  SalesOrder,
  type SaveSalesOrderRequest,
} from "@cuadre/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { apiRequest, unwrapOrThrow } from "@/api/client";

const SALES_ORDERS_KEY = ["sales-orders"] as const;

export function useSalesOrders(query: Partial<ListSalesOrdersQuery>, enabled = true) {
  const params = new URLSearchParams({ page: String(query.page ?? 1) });
  return useQuery({
    queryKey: [...SALES_ORDERS_KEY, query],
    queryFn: async () =>
      unwrapOrThrow(
        await apiRequest(`/sales-orders?${params.toString()}`, ListSalesOrdersResponse),
      ),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useSalesOrder(id: string, enabled = true) {
  return useQuery({
    queryKey: [...SALES_ORDERS_KEY, "detail", id],
    queryFn: async () =>
      unwrapOrThrow(await apiRequest(`/sales-orders/${encodeURIComponent(id)}`, SalesOrder)),
    enabled,
  });
}

export function useCreateSalesOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveSalesOrderRequest) =>
      apiRequest("/sales-orders", SalesOrder, { method: "POST", body }),
    onSuccess: (result) => {
      if (result.ok) {
        void queryClient.invalidateQueries({ queryKey: SALES_ORDERS_KEY });
      }
    },
  });
}

export function useUpdateSalesOrder(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveSalesOrderRequest) =>
      apiRequest(`/sales-orders/${encodeURIComponent(id)}`, SalesOrder, {
        method: "PUT",
        body,
      }),
    onSuccess: (result) => {
      if (result.ok) {
        void queryClient.invalidateQueries({ queryKey: SALES_ORDERS_KEY });
      }
    },
  });
}

export function useDeleteSalesOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/sales-orders/${encodeURIComponent(id)}`, z.undefined(), { method: "DELETE" }),
    onSuccess: (result) => {
      if (result.ok) {
        void queryClient.invalidateQueries({ queryKey: SALES_ORDERS_KEY });
      }
    },
  });
}

export function useIssueSalesOrder(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiRequest(`/sales-orders/${encodeURIComponent(id)}/issue`, SalesOrder, {
        method: "POST",
      }),
    onSuccess: (result) => {
      if (result.ok) {
        queryClient.setQueryData([...SALES_ORDERS_KEY, "detail", id], result.value);
        void queryClient.invalidateQueries({ queryKey: SALES_ORDERS_KEY });
      }
    },
  });
}
