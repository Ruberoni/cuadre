import type { MoneyDto } from "@cuadre/contracts";
import { formatMoney } from "@/lib/format";

/**
 * Totals of a list of balances, one per currency. USD and VES are never added together (PLAN →
 * Domain rules), so each currency gets its own figure.
 */
export function BalanceTotals({ label, totals }: { label: string; totals: readonly MoneyDto[] }) {
  if (totals.length === 0) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-md border border-border px-4 py-3">
      <p className="text-label font-medium text-muted-foreground">{label}</p>
      <dl className="flex flex-wrap gap-6">
        {totals.map((total) => (
          <div key={total.currency} className="flex items-baseline gap-2">
            <dt className="text-label text-muted-foreground">{total.currency}</dt>
            <dd className="text-body font-semibold tabular-nums">
              {formatMoney(total.minorUnits, total.currency)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
