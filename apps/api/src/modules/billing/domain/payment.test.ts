import { money, parseCalendarDate, parseRate } from "@cuadre/shared-kernel";
import { describe, expect, it } from "vitest";
import {
  applyPaymentToBalance,
  calculatePaymentSettlement,
  validateDraftPayment,
  validatePaymentIssuePreconditions,
  validatePaymentUpdate,
} from "./payment.ts";

const GOODS_RECEIPT_ID = "11111111-1111-4111-8111-111111111111";

function mustDate(raw: string) {
  const res = parseCalendarDate(raw);
  if (!res.ok) throw new Error(`Invalid test date: ${raw}`);
  return res.value;
}

function mustRate(raw: string) {
  const res = parseRate(raw);
  if (!res.ok) throw new Error(`Invalid test rate: ${raw}`);
  return res.value;
}

function mustMoney(minorUnits: number, currency: "USD" | "VES") {
  const res = money(minorUnits, currency);
  if (!res.ok) throw new Error(`Invalid test money: ${minorUnits} ${currency}`);
  return res.value;
}

const TODAY = mustDate("2026-11-20");

describe("payment domain", () => {
  describe("validateDraftPayment / validatePaymentUpdate", () => {
    it("accepts a valid draft payment", () => {
      const result = validateDraftPayment(
        {
          goodsReceiptId: GOODS_RECEIPT_ID,
          documentDate: "2026-11-20",
          currency: "USD",
          amountMinor: 10_000,
        },
        TODAY,
      );
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.status).toBe("DRAFT");
        expect(result.value.amount.minorUnits).toBe(10_000);
        expect(result.value.currency).toBe("USD");
      }
    });

    it("rejects a missing or invalid goods receipt id", () => {
      const required = validateDraftPayment(
        { goodsReceiptId: " ", documentDate: "2026-11-20", currency: "USD", amountMinor: 1 },
        TODAY,
      );
      expect(required.ok).toBe(false);
      if (!required.ok) {
        expect(required.issues).toContainEqual({ field: "goodsReceiptId", code: "REQUIRED" });
      }

      const invalid = validateDraftPayment(
        {
          goodsReceiptId: "not-a-uuid",
          documentDate: "2026-11-20",
          currency: "USD",
          amountMinor: 1,
        },
        TODAY,
      );
      expect(invalid.ok).toBe(false);
      if (!invalid.ok) {
        expect(invalid.issues).toContainEqual({ field: "goodsReceiptId", code: "INVALID" });
      }
    });

    it("rejects a future documentDate, an invalid currency and a non-positive amount at once", () => {
      const result = validateDraftPayment(
        {
          goodsReceiptId: GOODS_RECEIPT_ID,
          documentDate: "2026-11-21",
          currency: "EUR",
          amountMinor: 0,
        },
        TODAY,
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.issues).toEqual(
          expect.arrayContaining([
            { field: "documentDate", code: "DOCUMENT_DATE_IN_FUTURE" },
            { field: "currency", code: "INVALID" },
            { field: "amountMinor", code: "NOT_POSITIVE" },
          ]),
        );
      }
    });

    it("validates an update without a goods receipt id", () => {
      const result = validatePaymentUpdate(
        { documentDate: "2026-11-20", currency: "VES", amountMinor: 500 },
        TODAY,
      );
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.currency).toBe("VES");
        expect(result.value.amount.minorUnits).toBe(500);
      }
    });
  });

  describe("calculatePaymentSettlement & applyPaymentToBalance (acceptance criteria)", () => {
    it("Criterion 1: USD goods receipt $226.00 + USD payment $100.00 -> applies $100.00, balance $126.00, no IGTF", () => {
      const settlement = calculatePaymentSettlement({
        amount: mustMoney(10_000, "USD"),
        goodsReceiptCurrency: "USD",
        frozenRate: mustRate("36.51230000"),
      });
      expect(settlement.ok).toBe(true);
      if (!settlement.ok) return;

      // A payment has no IGTF fields at all (ADR-006): the settlement is just what it applies.
      expect(settlement.value).toEqual({
        appliedAmount: mustMoney(10_000, "USD"),
      });

      const newBalance = applyPaymentToBalance({
        outstandingBalance: mustMoney(22_600, "USD"),
        appliedAmount: settlement.value.appliedAmount,
      });
      expect(newBalance.ok).toBe(true);
      if (newBalance.ok) {
        expect(newBalance.value.minorUnits).toBe(12_600);
        expect(newBalance.value.currency).toBe("USD");
      }
    });

    it("Criterion 2: balance $126.00, rate 36.51230000, VES payment Bs. 4,600.55 -> applies $126.00, balance $0.00", () => {
      const settlement = calculatePaymentSettlement({
        amount: mustMoney(460_055, "VES"),
        goodsReceiptCurrency: "USD",
        frozenRate: mustRate("36.51230000"),
      });
      expect(settlement.ok).toBe(true);
      if (!settlement.ok) return;

      expect(settlement.value.appliedAmount.minorUnits).toBe(12_600);
      expect(settlement.value.appliedAmount.currency).toBe("USD");

      const newBalance = applyPaymentToBalance({
        outstandingBalance: mustMoney(12_600, "USD"),
        appliedAmount: settlement.value.appliedAmount,
      });
      expect(newBalance.ok).toBe(true);
      if (newBalance.ok) {
        expect(newBalance.value.minorUnits).toBe(0);
      }
    });

    it("Criterion 3: balance $126.00, payment $130.00 -> PAYMENT_EXCEEDS_BALANCE", () => {
      const settlement = calculatePaymentSettlement({
        amount: mustMoney(13_000, "USD"),
        goodsReceiptCurrency: "USD",
        frozenRate: mustRate("36.51230000"),
      });
      expect(settlement.ok).toBe(true);
      if (!settlement.ok) return;

      expect(
        applyPaymentToBalance({
          outstandingBalance: mustMoney(12_600, "USD"),
          appliedAmount: settlement.value.appliedAmount,
        }),
      ).toEqual({ ok: false, error: "PAYMENT_EXCEEDS_BALANCE" });
    });

    it("keeps the balance in a VES goods receipt's currency when paying in USD", () => {
      const settlement = calculatePaymentSettlement({
        amount: mustMoney(500, "USD"),
        goodsReceiptCurrency: "VES",
        frozenRate: mustRate("36.51230000"),
      });
      expect(settlement.ok).toBe(true);
      if (!settlement.ok) return;

      expect(settlement.value.appliedAmount.minorUnits).toBe(18_256);
      expect(settlement.value.appliedAmount.currency).toBe("VES");

      const newBalance = applyPaymentToBalance({
        outstandingBalance: mustMoney(22_600, "VES"),
        appliedAmount: settlement.value.appliedAmount,
      });
      expect(newBalance.ok).toBe(true);
      if (newBalance.ok) {
        expect(newBalance.value.minorUnits).toBe(4_344);
        expect(newBalance.value.currency).toBe("VES");
      }
    });

    it("rejects a tiny VES payment that rounds down to 0 applied minor units in USD", () => {
      const settlement = calculatePaymentSettlement({
        amount: mustMoney(1, "VES"),
        goodsReceiptCurrency: "USD",
        frozenRate: mustRate("36.51230000"),
      });
      expect(settlement).toEqual({ ok: false, error: "AMOUNT_OUT_OF_RANGE" });
    });
  });

  describe("validatePaymentIssuePreconditions", () => {
    it("rejects non-draft and future dates", () => {
      expect(
        validatePaymentIssuePreconditions(
          { status: "ISSUED", documentDate: mustDate("2026-11-20") },
          TODAY,
        ),
      ).toEqual({ ok: false, error: "DOCUMENT_NOT_DRAFT" });

      expect(
        validatePaymentIssuePreconditions(
          { status: "DRAFT", documentDate: mustDate("2026-11-21") },
          TODAY,
        ),
      ).toEqual({
        ok: false,
        error: "VALIDATION_ERROR",
        issues: [{ field: "documentDate", code: "DOCUMENT_DATE_IN_FUTURE" }],
      });
    });
  });
});
