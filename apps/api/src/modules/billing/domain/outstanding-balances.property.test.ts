import { type Currency, type Money, money } from "@cuadre/shared-kernel";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { sumByCurrency } from "./outstanding-balances.ts";

const currencyArb = fc.constantFrom<Currency>("USD", "VES");
const amountArb: fc.Arbitrary<Money> = fc
  .record({ minorUnits: fc.integer({ min: 0, max: 100_000_000 }), currency: currencyArb })
  .map((record) => {
    const parsed = money(record.minorUnits, record.currency);
    if (!parsed.ok) throw new Error("Invalid arbitrary amount");
    return parsed.value;
  });

describe("sumByCurrency properties (PLAN → Domain rules)", () => {
  it("never adds USD and VES together, and is independent of the input order", () => {
    fc.assert(
      fc.property(fc.array(amountArb, { maxLength: 20 }), (amounts) => {
        const totals = sumByCurrency(amounts);

        // One entry per currency present, in a fixed order: USD before VES.
        const currencies = totals.map((total) => total.currency);
        expect(new Set(currencies).size).toBe(currencies.length);
        expect(currencies).toEqual(
          (["USD", "VES"] as const).filter((currency) =>
            amounts.some((value) => value.currency === currency),
          ),
        );

        // Each currency's total is exactly the sum of its own amounts.
        for (const currency of currencies) {
          const expected = amounts
            .filter((value) => value.currency === currency)
            .reduce((sum, value) => sum + value.minorUnits, 0);
          const actual = totals.find((total) => total.currency === currency);
          expect(actual?.minorUnits).toBe(expected);
        }

        // Shuffling the documents does not change the totals.
        const reversed = sumByCurrency([...amounts].reverse());
        expect(reversed).toEqual(totals);
      }),
    );
  });
});
