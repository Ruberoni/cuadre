import {
  type CreateInvoiceRequest,
  Invoice,
  type ListInvoicesQuery,
  ListInvoicesResponse,
  type UpdateInvoiceRequest,
} from "@cuadre/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { apiRequest, unwrapOrThrow } from "@/api/client";
import { KARDEX_QUERY_KEY } from "@/api/kardex";
import { OUTSTANDING_BALANCES_KEY } from "@/api/outstanding-balances";

const INVOICES_KEY = ["invoices"] as const;
const SALES_ORDERS_KEY = ["sales-orders"] as const;

export function useInvoices(query: ListInvoicesQuery, enabled = true) {
  const params = new URLSearchParams({ page: String(query.page) });
  return useQuery({
    queryKey: [...INVOICES_KEY, query],
    queryFn: async () =>
      unwrapOrThrow(await apiRequest(`/invoices?${params.toString()}`, ListInvoicesResponse)),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useInvoice(id: string, enabled = true) {
  return useQuery({
    queryKey: [...INVOICES_KEY, "detail", id],
    queryFn: async () =>
      unwrapOrThrow(await apiRequest(`/invoices/${encodeURIComponent(id)}`, Invoice)),
    enabled,
  });
}

export function useCreateInvoice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateInvoiceRequest) =>
      apiRequest("/invoices", Invoice, { method: "POST", body }),
    onSuccess: (result) => {
      if (result.ok) {
        void queryClient.invalidateQueries({ queryKey: INVOICES_KEY });
        void queryClient.invalidateQueries({ queryKey: SALES_ORDERS_KEY });
      }
    },
  });
}

export function useUpdateInvoice(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateInvoiceRequest) =>
      apiRequest(`/invoices/${encodeURIComponent(id)}`, Invoice, {
        method: "PUT",
        body,
      }),
    onSuccess: (result) => {
      if (result.ok) {
        queryClient.setQueryData([...INVOICES_KEY, "detail", id], result.value);
        void queryClient.invalidateQueries({ queryKey: INVOICES_KEY });
        void queryClient.invalidateQueries({ queryKey: SALES_ORDERS_KEY });
      }
    },
  });
}

export function useDeleteInvoice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/invoices/${encodeURIComponent(id)}`, z.undefined(), { method: "DELETE" }),
    onSuccess: (result) => {
      if (result.ok) {
        void queryClient.invalidateQueries({ queryKey: INVOICES_KEY });
        void queryClient.invalidateQueries({ queryKey: SALES_ORDERS_KEY });
      }
    },
  });
}

export function useIssueInvoice(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiRequest(`/invoices/${encodeURIComponent(id)}/issue`, Invoice, {
        method: "POST",
      }),
    onSuccess: (result) => {
      if (result.ok) {
        queryClient.setQueryData([...INVOICES_KEY, "detail", id], result.value);
        void queryClient.invalidateQueries({ queryKey: INVOICES_KEY });
        void queryClient.invalidateQueries({ queryKey: SALES_ORDERS_KEY });
        void queryClient.invalidateQueries({ queryKey: ["products"] });
        void queryClient.invalidateQueries({ queryKey: ["inventory"] });
        void queryClient.invalidateQueries({ queryKey: KARDEX_QUERY_KEY });
        void queryClient.invalidateQueries({ queryKey: ["exchange-rates"] });
        void queryClient.invalidateQueries({ queryKey: OUTSTANDING_BALANCES_KEY });
      }
    },
  });
}
