import { type Currency, money, parseRate } from "@cuadre/shared-kernel";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyPaymentToBalance, calculatePaymentSettlement } from "./payment.ts";

const currencyArb = fc.constantFrom<Currency>("USD", "VES");
const rateArb = fc.integer({ min: 1_0000_0000, max: 1000_0000_0000 }).map((scaled) => {
  const integer = Math.floor(scaled / 100_000_000);
  const frac = String(scaled % 100_000_000).padStart(8, "0");
  const res = parseRate(`${integer}.${frac}`);
  if (!res.ok) throw new Error("Invalid arb rate");
  return res.value;
});

describe("payment domain properties (ADR-005, ADR-006)", () => {
  it("balance never goes negative and sum(appliedAmounts) + finalBalance === goods receipt total", () => {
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
        (goodsReceiptCurrency, goodsReceiptTotalMinor, attempts) => {
          const initial = money(goodsReceiptTotalMinor, goodsReceiptCurrency);
          if (!initial.ok) return;

          let balance = initial.value;
          let totalApplied = 0;

          for (const attempt of attempts) {
            const amount = money(attempt.amountMinor, attempt.currency);
            if (!amount.ok) continue;

            const settlement = calculatePaymentSettlement({
              amount: amount.value,
              goodsReceiptCurrency,
              frozenRate: attempt.rate,
            });
            if (!settlement.ok) continue;

            const next = applyPaymentToBalance({
              outstandingBalance: balance,
              appliedAmount: settlement.value.appliedAmount,
            });

            if (next.ok) {
              expect(next.value.minorUnits).toBeGreaterThanOrEqual(0);
              balance = next.value;
              totalApplied += settlement.value.appliedAmount.minorUnits;
            } else {
              expect(next.error).toBe("PAYMENT_EXCEEDS_BALANCE");
            }
          }

          expect(balance.minorUnits).toBeGreaterThanOrEqual(0);
          expect(totalApplied + balance.minorUnits).toBe(goodsReceiptTotalMinor);
        },
      ),
    );
  });

  it("never adds IGTF: a same-currency payment applies exactly its amount and lowers the balance by it", () => {
    fc.assert(
      fc.property(
        currencyArb,
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.integer({ min: 1, max: 500_000 }),
        rateArb,
        (currency, balanceMinor, amountMinor, rate) => {
          const balance = money(balanceMinor, currency);
          const amount = money(amountMinor, currency);
          if (!balance.ok || !amount.ok) return;

          const settlement = calculatePaymentSettlement({
            amount: amount.value,
            goodsReceiptCurrency: currency,
            frozenRate: rate,
          });
          if (!settlement.ok) return;

          expect(settlement.value.appliedAmount.minorUnits).toBe(amountMinor);
          expect(settlement.value.appliedAmount.currency).toBe(currency);

          const next = applyPaymentToBalance({
            outstandingBalance: balance.value,
            appliedAmount: settlement.value.appliedAmount,
          });
          if (next.ok) {
            expect(balance.value.minorUnits - next.value.minorUnits).toBe(amountMinor);
          }
        },
      ),
    );
  });
});
