import { z } from "zod";
import type { Role } from "../auth/session.ts";
import { CurrencySchema, MoneyDto } from "../money.ts";

/**
 * Who may view receivable outstanding balances (PLAN → Roles, #25):
 * `admin` and `sales` only; `purchasing` and `warehouse` get 403.
 */
export const RECEIVABLE_ROLES: Readonly<Record<"read", readonly Role[]>> = {
  read: ["admin", "sales"],
};

/**
 * Who may view payable outstanding balances (PLAN → Roles, #25):
 * `admin` and `purchasing` only; `sales` and `warehouse` get 403.
 */
export const PAYABLE_ROLES: Readonly<Record<"read", readonly Role[]>> = {
  read: ["admin", "purchasing"],
};

/**
 * Who may access the `Saldos pendientes` screen (#25):
 * `admin` (both), `sales` (receivable), `purchasing` (payable); `warehouse` has no access.
 */
export const OUTSTANDING_BALANCES_ROLES: Readonly<Record<"read", readonly Role[]>> = {
  read: ["admin", "sales", "purchasing"],
};

const OutstandingBalancePartner = z.object({
  id: z.uuid(),
  rif: z.string(),
  name: z.string(),
});

/**
 * One issued document with a positive outstanding balance in its own currency (ADR-005).
 * For receivable, `documentNumber` is the formatted 8-digit invoice number (`00000001`).
 * For payable, `documentNumber` is the goods receipt's `supplierInvoiceNumber`.
 */
export const OutstandingBalanceItem = z.object({
  id: z.uuid(),
  documentNumber: z.string(),
  documentDate: z.string(),
  partner: OutstandingBalancePartner,
  currency: CurrencySchema,
  total: MoneyDto,
  outstandingBalance: MoneyDto,
});
export type OutstandingBalanceItem = z.infer<typeof OutstandingBalanceItem>;

/** Per-currency totals of outstanding balances: USD and VES are never added together (ADR-005). */
export const OutstandingBalanceTotals = z.object({
  usd: MoneyDto,
  ves: MoneyDto,
});
export type OutstandingBalanceTotals = z.infer<typeof OutstandingBalanceTotals>;

export const OutstandingBalancesResponse = z.object({
  items: z.array(OutstandingBalanceItem),
  totals: OutstandingBalanceTotals,
});
export type OutstandingBalancesResponse = z.infer<typeof OutstandingBalancesResponse>;
