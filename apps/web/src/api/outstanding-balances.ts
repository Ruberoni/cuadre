import { OutstandingBalancesResponse } from "@cuadre/contracts";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, unwrapOrThrow } from "@/api/client";

export const OUTSTANDING_BALANCES_KEY = ["outstanding-balances"] as const;

export function useReceivableBalances(enabled = true) {
  return useQuery({
    queryKey: [...OUTSTANDING_BALANCES_KEY, "receivable"],
    queryFn: async () =>
      unwrapOrThrow(
        await apiRequest("/outstanding-balances/receivable", OutstandingBalancesResponse),
      ),
    enabled,
  });
}

export function usePayableBalances(enabled = true) {
  return useQuery({
    queryKey: [...OUTSTANDING_BALANCES_KEY, "payable"],
    queryFn: async () =>
      unwrapOrThrow(await apiRequest("/outstanding-balances/payable", OutstandingBalancesResponse)),
    enabled,
  });
}
