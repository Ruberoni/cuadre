import {
  add,
  type CalendarDate,
  type Currency,
  err,
  type Money,
  money,
  ok,
  type Result,
} from "@cuadre/shared-kernel";

export type OutstandingBalancePartner = {
  readonly id: string;
  readonly rif: string;
  readonly name: string;
};

export type OutstandingBalanceEntry = {
  readonly id: string;
  readonly documentNumber: string;
  readonly documentDate: CalendarDate;
  readonly partner: OutstandingBalancePartner;
  readonly currency: Currency;
  readonly total: Money;
  readonly outstandingBalance: Money;
};

/** Per-currency totals of outstanding balances: USD and VES are never added together (ADR-005). */
export type OutstandingBalanceTotals = {
  readonly usd: Money;
  readonly ves: Money;
};

export type OutstandingBalancesSummary = {
  readonly items: readonly OutstandingBalanceEntry[];
  readonly totals: OutstandingBalanceTotals;
};

function zeroMoney(currency: Currency): Money {
  const res = money(0, currency);
  if (!res.ok) throw new Error(`Zero ${currency} must be valid Money`);
  return res.value;
}

/**
 * Filters out settled documents (`outstandingBalance <= 0`) and computes separate USD and VES
 * totals using exact `Money` arithmetic (ADR-005).
 */
export function summarizeOutstandingBalances(
  entries: readonly OutstandingBalanceEntry[],
): Result<OutstandingBalancesSummary, "AMOUNT_OUT_OF_RANGE"> {
  const openItems: OutstandingBalanceEntry[] = [];
  let usd = zeroMoney("USD");
  let ves = zeroMoney("VES");

  for (const entry of entries) {
    if (entry.outstandingBalance.minorUnits <= 0) continue;
    openItems.push(entry);

    if (entry.outstandingBalance.currency === "USD") {
      const next = add(usd, entry.outstandingBalance);
      if (!next.ok) return err("AMOUNT_OUT_OF_RANGE");
      usd = next.value;
    } else {
      const next = add(ves, entry.outstandingBalance);
      if (!next.ok) return err("AMOUNT_OUT_OF_RANGE");
      ves = next.value;
    }
  }

  return ok({
    items: openItems,
    totals: { usd, ves },
  });
}
