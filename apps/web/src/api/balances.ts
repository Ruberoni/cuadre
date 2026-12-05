import { ListPayablesResponse, ListReceivablesResponse } from "@cuadre/contracts";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, unwrapOrThrow } from "@/api/client";

const RECEIVABLES_KEY = ["receivables"] as const;
const PAYABLES_KEY = ["payables"] as const;

/** Issued invoices with an outstanding balance (Cobros). */
export function useReceivables(enabled = true) {
  return useQuery({
    queryKey: RECEIVABLES_KEY,
    queryFn: async () => unwrapOrThrow(await apiRequest("/receivables", ListReceivablesResponse)),
    enabled,
  });
}

/** Issued goods receipts with an outstanding balance (Pagos). */
export function usePayables(enabled = true) {
  return useQuery({
    queryKey: PAYABLES_KEY,
    queryFn: async () => unwrapOrThrow(await apiRequest("/payables", ListPayablesResponse)),
    enabled,
  });
}
