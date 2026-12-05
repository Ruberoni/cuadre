import {
  type CreatePaymentRequest,
  type ListPaymentsQuery,
  ListPaymentsResponse,
  Payment,
  type UpdatePaymentRequest,
} from "@cuadre/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { apiRequest, unwrapOrThrow } from "@/api/client";
import { GOODS_RECEIPTS_KEY } from "@/api/goods-receipts";
import { OUTSTANDING_BALANCES_KEY } from "@/api/outstanding-balances";

const PAYMENTS_KEY = ["payments"] as const;

export function usePayments(query: ListPaymentsQuery, enabled = true) {
  const params = new URLSearchParams({ page: String(query.page) });
  if (query.goodsReceiptId !== undefined) {
    params.set("goodsReceiptId", query.goodsReceiptId);
  }
  return useQuery({
    queryKey: [...PAYMENTS_KEY, query],
    queryFn: async () =>
      unwrapOrThrow(await apiRequest(`/payments?${params.toString()}`, ListPaymentsResponse)),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function usePayment(id: string, enabled = true) {
  return useQuery({
    queryKey: [...PAYMENTS_KEY, "detail", id],
    queryFn: async () =>
      unwrapOrThrow(await apiRequest(`/payments/${encodeURIComponent(id)}`, Payment)),
    enabled,
  });
}

export function useCreatePayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreatePaymentRequest) =>
      apiRequest("/payments", Payment, { method: "POST", body }),
    onSuccess: (result) => {
      if (result.ok) {
        void queryClient.invalidateQueries({ queryKey: PAYMENTS_KEY });
      }
    },
  });
}

export function useUpdatePayment(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdatePaymentRequest) =>
      apiRequest(`/payments/${encodeURIComponent(id)}`, Payment, {
        method: "PUT",
        body,
      }),
    onSuccess: (result) => {
      if (result.ok) {
        queryClient.setQueryData([...PAYMENTS_KEY, "detail", id], result.value);
        void queryClient.invalidateQueries({ queryKey: PAYMENTS_KEY });
      }
    },
  });
}

export function useDeletePayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/payments/${encodeURIComponent(id)}`, z.undefined(), { method: "DELETE" }),
    onSuccess: (result) => {
      if (result.ok) {
        void queryClient.invalidateQueries({ queryKey: PAYMENTS_KEY });
      }
    },
  });
}

export function useIssuePayment(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiRequest(`/payments/${encodeURIComponent(id)}/issue`, Payment, {
        method: "POST",
      }),
    onSuccess: (result) => {
      if (result.ok) {
        queryClient.setQueryData([...PAYMENTS_KEY, "detail", id], result.value);
        void queryClient.invalidateQueries({ queryKey: PAYMENTS_KEY });
        void queryClient.invalidateQueries({ queryKey: GOODS_RECEIPTS_KEY });
        void queryClient.invalidateQueries({ queryKey: ["exchange-rates"] });
        void queryClient.invalidateQueries({ queryKey: OUTSTANDING_BALANCES_KEY });
      }
    },
  });
}
