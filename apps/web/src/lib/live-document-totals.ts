import {
  type Currency,
  computeDocumentTotals,
  type DocumentTotals,
  type DocumentTotalsLine,
  money,
  parseQuantity,
  type TaxRate,
} from "@cuadre/shared-kernel";
import { parseAmount, parseQuantityInput } from "@/lib/format";

type LiveDocumentLineInput = {
  readonly key: string;
  readonly quantity: string;
  readonly unitAmount: string;
  readonly allowDecimals: boolean;
  readonly taxRate: TaxRate;
};

type LiveDocumentTotals = {
  readonly lineTotalsByKey: Map<string, number>;
  readonly totals: DocumentTotals | undefined;
};

export function computeLiveDocumentTotals(
  lines: readonly LiveDocumentLineInput[],
  currency: Currency,
): LiveDocumentTotals {
  const validLines: DocumentTotalsLine[] = [];
  const lineTotalsByKey = new Map<string, number>();

  for (const line of lines) {
    const qtyCanonical = parseQuantityInput(line.quantity, { allowDecimals: line.allowDecimals });
    if (!qtyCanonical.ok) continue;

    const minorUnits = parseAmount(line.unitAmount, currency);
    if (!minorUnits.ok || minorUnits.value <= 0) continue;

    const unitPrice = money(minorUnits.value, currency);
    const qty = parseQuantity(qtyCanonical.value, { allowDecimals: line.allowDecimals });
    if (!unitPrice.ok || !qty.ok) continue;

    const single = computeDocumentTotals(
      [{ quantity: qty.value, unitPrice: unitPrice.value, taxRate: line.taxRate }],
      currency,
    );
    if (single.ok && single.value.lineTotals[0] !== undefined) {
      lineTotalsByKey.set(line.key, single.value.lineTotals[0].minorUnits);
    }
    validLines.push({ quantity: qty.value, unitPrice: unitPrice.value, taxRate: line.taxRate });
  }

  const totals = computeDocumentTotals(validLines, currency);
  return {
    lineTotalsByKey,
    totals: totals.ok ? totals.value : undefined,
  };
}
