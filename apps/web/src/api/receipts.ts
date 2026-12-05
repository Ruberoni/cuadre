import {
  type CreateReceiptRequest,
  type ListReceiptsQuery,
  ListReceiptsResponse,
  Receipt,
  type UpdateReceiptRequest,
} from "@cuadre/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { apiRequest, unwrapOrThrow } from "@/api/client";
import { OUTSTANDING_BALANCES_KEY } from "@/api/outstanding-balances";

const RECEIPTS_KEY = ["receipts"] as const;
const INVOICES_KEY = ["invoices"] as const;

export function useReceipts(query: ListReceiptsQuery, enabled = true) {
  const params = new URLSearchParams({ page: String(query.page) });
  if (query.invoiceId !== undefined) {
    params.set("invoiceId", query.invoiceId);
  }
  return useQuery({
    queryKey: [...RECEIPTS_KEY, query],
    queryFn: async () =>
      unwrapOrThrow(await apiRequest(`/receipts?${params.toString()}`, ListReceiptsResponse)),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useReceipt(id: string, enabled = true) {
  return useQuery({
    queryKey: [...RECEIPTS_KEY, "detail", id],
    queryFn: async () =>
      unwrapOrThrow(await apiRequest(`/receipts/${encodeURIComponent(id)}`, Receipt)),
    enabled,
  });
}

export function useCreateReceipt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateReceiptRequest) =>
      apiRequest("/receipts", Receipt, { method: "POST", body }),
    onSuccess: (result) => {
      if (result.ok) {
        void queryClient.invalidateQueries({ queryKey: RECEIPTS_KEY });
      }
    },
  });
}

export function useUpdateReceipt(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateReceiptRequest) =>
      apiRequest(`/receipts/${encodeURIComponent(id)}`, Receipt, {
        method: "PUT",
        body,
      }),
    onSuccess: (result) => {
      if (result.ok) {
        queryClient.setQueryData([...RECEIPTS_KEY, "detail", id], result.value);
        void queryClient.invalidateQueries({ queryKey: RECEIPTS_KEY });
      }
    },
  });
}

export function useDeleteReceipt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/receipts/${encodeURIComponent(id)}`, z.undefined(), { method: "DELETE" }),
    onSuccess: (result) => {
      if (result.ok) {
        void queryClient.invalidateQueries({ queryKey: RECEIPTS_KEY });
      }
    },
  });
}

export function useIssueReceipt(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiRequest(`/receipts/${encodeURIComponent(id)}/issue`, Receipt, {
        method: "POST",
      }),
    onSuccess: (result) => {
      if (result.ok) {
        queryClient.setQueryData([...RECEIPTS_KEY, "detail", id], result.value);
        void queryClient.invalidateQueries({ queryKey: RECEIPTS_KEY });
        void queryClient.invalidateQueries({ queryKey: INVOICES_KEY });
        void queryClient.invalidateQueries({ queryKey: ["exchange-rates"] });
        void queryClient.invalidateQueries({ queryKey: OUTSTANDING_BALANCES_KEY });
      }
    },
  });
}
