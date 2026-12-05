import { type Currency, money, parseCalendarDate } from "@cuadre/shared-kernel";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type OutstandingBalanceEntry,
  summarizeOutstandingBalances,
} from "./outstanding-balance.ts";

const currencyArb = fc.constantFrom<Currency>("USD", "VES");
const dateResult = parseCalendarDate("2026-11-20");
if (!dateResult.ok) throw new Error("Invalid fixed test date");
const fixedDate = dateResult.value;

describe("outstanding balance domain properties (ADR-005)", () => {
  it("never combines USD and VES totals, sums each currency exactly, and excludes settled entries", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            currency: currencyArb,
            balanceMinor: fc.integer({ min: 0, max: 100_000_000 }),
            extraTotalMinor: fc.integer({ min: 0, max: 100_000_000 }),
          }),
          { maxLength: 30 },
        ),
        (rawEntries) => {
          const entries: OutstandingBalanceEntry[] = rawEntries.map((raw, index) => {
            const total = money(raw.balanceMinor + raw.extraTotalMinor, raw.currency);
            const balance = money(raw.balanceMinor, raw.currency);
            if (!total.ok || !balance.ok) throw new Error("Invalid arb money");
            return {
              id: `doc-${index}`,
              documentNumber: String(index + 1).padStart(8, "0"),
              documentDate: fixedDate,
              partner: { id: "p-1", rif: "J-12345678-9", name: "Tercero Prueba C.A." },
              currency: raw.currency,
              total: total.value,
              outstandingBalance: balance.value,
            };
          });

          const result = summarizeOutstandingBalances(entries);
          expect(result.ok).toBe(true);
          if (!result.ok) return;

          const expectedOpen = entries.filter((entry) => entry.outstandingBalance.minorUnits > 0);
          const expectedUsd = expectedOpen
            .filter((entry) => entry.currency === "USD")
            .reduce((acc, entry) => acc + entry.outstandingBalance.minorUnits, 0);
          const expectedVes = expectedOpen
            .filter((entry) => entry.currency === "VES")
            .reduce((acc, entry) => acc + entry.outstandingBalance.minorUnits, 0);

          expect(result.value.items).toHaveLength(expectedOpen.length);
          expect(result.value.items.every((item) => item.outstandingBalance.minorUnits > 0)).toBe(
            true,
          );
          expect(result.value.totals.usd).toEqual({ minorUnits: expectedUsd, currency: "USD" });
          expect(result.value.totals.ves).toEqual({ minorUnits: expectedVes, currency: "VES" });
        },
      ),
    );
  });
});
