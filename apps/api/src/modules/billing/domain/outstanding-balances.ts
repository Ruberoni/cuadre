import { add, type Currency, type Money, money } from "@cuadre/shared-kernel";

/** Currencies in the order the UI shows their totals: USD first, then VES. */
const CURRENCY_ORDER = ["USD", "VES"] as const satisfies readonly Currency[];

/**
 * Sums `OutstandingBalance` amounts per currency (PLAN → Domain rules: USD and VES are never added
 * together). Returns one `Money` per currency present, USD before VES whatever the input order is.
 */
export function sumByCurrency(amounts: readonly Money[]): readonly Money[] {
  const totals = new Map<Currency, Money>();
  for (const amount of amounts) {
    const current = totals.get(amount.currency);
    if (current === undefined) {
      totals.set(amount.currency, amount);
      continue;
    }
    const sum = add(current, amount);
    if (!sum.ok) throw new Error(`Could not sum ${amount.currency} balances: ${sum.error}`);
    totals.set(amount.currency, sum.value);
  }

  const result: Money[] = [];
  for (const currency of CURRENCY_ORDER) {
    const total = totals.get(currency);
    if (total !== undefined) result.push(total);
  }
  return result;
}

/**
 * The issued total of a document, derived from its open balance plus what was settled against it.
 *
 * Exact by the ADR-013 invariant that this module keeps: issuing opens the balance with
 * `totals.total`, and only billing reduces it, by the applied amount of each issued receipt/payment
 * expressed in the document's currency. The integration test pins it against the document's own
 * `totals.total` (`GET /invoices/{id}`, `GET /goods-receipts/{id}`).
 */
export function documentTotal(outstandingBalance: Money, settledMinor: number): Money {
  const settled = money(settledMinor, outstandingBalance.currency);
  if (!settled.ok) throw new Error(`Invalid settled amount: ${settled.error}`);
  const total = add(outstandingBalance, settled.value);
  if (!total.ok) throw new Error(`Could not compute document total: ${total.error}`);
  return total.value;
}
