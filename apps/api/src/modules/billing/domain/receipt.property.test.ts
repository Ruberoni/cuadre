import { type Currency, money, parseRate } from "@cuadre/shared-kernel";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyReceiptToBalance, calculateReceiptSettlement } from "./receipt.ts";

const currencyArb = fc.constantFrom<Currency>("USD", "VES");
const rateArb = fc.integer({ min: 1_0000_0000, max: 1000_0000_0000 }).map((scaled) => {
  const integer = Math.floor(scaled / 100_000_000);
  const frac = String(scaled % 100_000_000).padStart(8, "0");
  const res = parseRate(`${integer}.${frac}`);
  if (!res.ok) throw new Error("Invalid arb rate");
  return res.value;
});

describe("receipt domain properties (ADR-005, ADR-006)", () => {
  it("balance never goes negative and sum(appliedAmounts) + finalBalance === invoiceTotal", () => {
    fc.assert(
      fc.property(
        currencyArb,
        fc.integer({ min: 1, max: 10_000_000 }),
        fc.array(
          fc.record({
            currency: currencyArb,
            amountMinor: fc.integer({ min: 1, max: 5_000_000 }),
            rate: rateArb,
          }),
          { minLength: 1, maxLength: 10 },
        ),
        fc.integer({ min: 0, max: 10 }),
        (invoiceCurrency, invoiceTotalMinor, attempts, igtfRatePercent) => {
          const initial = money(invoiceTotalMinor, invoiceCurrency);
          if (!initial.ok) return;

          let balance = initial.value;
          let totalApplied = 0;

          for (const attempt of attempts) {
            const amt = money(attempt.amountMinor, attempt.currency);
            if (!amt.ok) continue;

            const settlement = calculateReceiptSettlement({
              amount: amt.value,
              invoiceCurrency,
              frozenRate: attempt.rate,
              igtfRatePercent,
            });
            if (!settlement.ok) continue;

            const next = applyReceiptToBalance({
              outstandingBalance: balance,
              appliedAmount: settlement.value.appliedAmount,
            });

            if (next.ok) {
              expect(next.value.minorUnits).toBeGreaterThanOrEqual(0);
              balance = next.value;
              totalApplied += settlement.value.appliedAmount.minorUnits;
            } else {
              expect(next.error).toBe("RECEIPT_EXCEEDS_BALANCE");
            }
          }

          expect(balance.minorUnits).toBeGreaterThanOrEqual(0);
          expect(totalApplied + balance.minorUnits).toBe(invoiceTotalMinor);
        },
      ),
    );
  });

  it("IGTF is 0 for VES receipts and never reduces the outstanding balance", () => {
    fc.assert(
      fc.property(
        currencyArb,
        fc.integer({ min: 1, max: 1_000_000 }),
        currencyArb,
        fc.integer({ min: 1, max: 500_000 }),
        rateArb,
        fc.integer({ min: 0, max: 15 }),
        (invoiceCurrency, balanceMinor, receiptCurrency, receiptMinor, rate, igtfRatePercent) => {
          const bal = money(balanceMinor, invoiceCurrency);
          const amt = money(receiptMinor, receiptCurrency);
          if (!bal.ok || !amt.ok) return;

          const settlement = calculateReceiptSettlement({
            amount: amt.value,
            invoiceCurrency,
            frozenRate: rate,
            igtfRatePercent,
          });
          if (!settlement.ok) return;

          if (receiptCurrency === "VES") {
            expect(settlement.value.igtf.minorUnits).toBe(0);
            expect(settlement.value.igtfRatePercent).toBe(0);
            expect(settlement.value.totalPaid.minorUnits).toBe(receiptMinor);
          } else {
            expect(settlement.value.igtfRatePercent).toBe(igtfRatePercent);
            expect(settlement.value.totalPaid.minorUnits).toBe(
              receiptMinor + settlement.value.igtf.minorUnits,
            );
          }

          const next = applyReceiptToBalance({
            outstandingBalance: bal.value,
            appliedAmount: settlement.value.appliedAmount,
          });
          if (next.ok) {
            expect(bal.value.minorUnits - next.value.minorUnits).toBe(
              settlement.value.appliedAmount.minorUnits,
            );
          }
        },
      ),
    );
  });
});
