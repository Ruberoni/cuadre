import { type Currency, money } from "@cuadre/shared-kernel";
import { describe, expect, it } from "vitest";
import { documentTotal, sumByCurrency } from "./outstanding-balances.ts";

function amount(minorUnits: number, currency: Currency) {
  const parsed = money(minorUnits, currency);
  if (!parsed.ok) throw new Error("Invalid test amount");
  return parsed.value;
}

describe("sumByCurrency", () => {
  it("sums each currency separately and never adds USD to VES", () => {
    const totals = sumByCurrency([amount(3684, "USD"), amount(134506, "VES"), amount(2000, "USD")]);

    expect(totals).toEqual([amount(5684, "USD"), amount(134506, "VES")]);
  });

  it("always returns USD before VES, whatever the input order is", () => {
    const totals = sumByCurrency([amount(134506, "VES"), amount(3684, "USD")]);

    expect(totals.map((total) => total.currency)).toEqual(["USD", "VES"]);
  });

  it("returns only the currencies that have amounts", () => {
    expect(sumByCurrency([amount(3684, "USD")])).toEqual([amount(3684, "USD")]);
    expect(sumByCurrency([])).toEqual([]);
  });
});

describe("documentTotal", () => {
  it("adds the settled amount to the open balance in the document's currency", () => {
    expect(documentTotal(amount(3684, "USD"), 2000)).toEqual(amount(5684, "USD"));
    expect(documentTotal(amount(134506, "VES"), 0)).toEqual(amount(134506, "VES"));
  });
});
