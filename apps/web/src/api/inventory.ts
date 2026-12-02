import { ListOnHandBalancesResponse } from "@cuadre/contracts";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, unwrapOrThrow } from "./client.ts";

export function useOnHandBalances(enabled = true) {
  return useQuery({
    queryKey: ["inventory", "on-hand"],
    queryFn: async () =>
      unwrapOrThrow(await apiRequest("/inventory/on-hand", ListOnHandBalancesResponse)),
    enabled,
  });
}
