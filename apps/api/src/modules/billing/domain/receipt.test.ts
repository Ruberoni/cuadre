import { money, parseCalendarDate, parseRate } from "@cuadre/shared-kernel";
import { describe, expect, it } from "vitest";
import {
  applyReceiptToBalance,
  calculateReceiptSettlement,
  validateDraftReceipt,
  validateReceiptIssuePreconditions,
} from "./receipt.ts";

const INVOICE_ID = "11111111-1111-4111-8111-111111111111";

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

describe("receipt domain", () => {
  describe("validateDraftReceipt", () => {
    it("accepts a valid draft receipt", () => {
      const result = validateDraftReceipt(
        {
          invoiceId: INVOICE_ID,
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

    it("rejects future documentDate", () => {
      const result = validateDraftReceipt(
        {
          invoiceId: INVOICE_ID,
          documentDate: "2026-11-21",
          currency: "USD",
          amountMinor: 10_000,
        },
        TODAY,
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.issues).toContainEqual({
          field: "documentDate",
          code: "DOCUMENT_DATE_IN_FUTURE",
        });
      }
    });

    it("rejects non-positive amountMinor", () => {
      const result = validateDraftReceipt(
        {
          invoiceId: INVOICE_ID,
          documentDate: "2026-11-20",
          currency: "USD",
          amountMinor: 0,
        },
        TODAY,
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.issues).toContainEqual({ field: "amountMinor", code: "NOT_POSITIVE" });
      }
    });
  });

  describe("calculateReceiptSettlement & applyReceiptToBalance (acceptance criteria)", () => {
    it("Criterion 1 (ADR-006): USD invoice $100.00 settled by USD receipt $100.00 -> IGTF $3.00, totalPaid $103.00, balance $0.00", () => {
      const settlement = calculateReceiptSettlement({
        amount: mustMoney(10_000, "USD"),
        invoiceCurrency: "USD",
        frozenRate: mustRate("36.51230000"),
        igtfRatePercent: 3,
      });
      expect(settlement.ok).toBe(true);
      if (!settlement.ok) return;

      expect(settlement.value.appliedAmount.minorUnits).toBe(10_000);
      expect(settlement.value.appliedAmount.currency).toBe("USD");
      expect(settlement.value.igtfRatePercent).toBe(3);
      expect(settlement.value.igtf.minorUnits).toBe(300);
      expect(settlement.value.igtf.currency).toBe("USD");
      expect(settlement.value.totalPaid.minorUnits).toBe(10_300);

      const newBalance = applyReceiptToBalance({
        outstandingBalance: mustMoney(10_000, "USD"),
        appliedAmount: settlement.value.appliedAmount,
      });
      expect(newBalance.ok).toBe(true);
      if (newBalance.ok) {
        expect(newBalance.value.minorUnits).toBe(0);
      }
    });

    it("Criterion 2: USD invoice $100.00, rate 36.51230000, VES receipt Bs. 3,651.23 -> applies $100.00, no IGTF, balance $0.00", () => {
      const settlement = calculateReceiptSettlement({
        amount: mustMoney(365_123, "VES"),
        invoiceCurrency: "USD",
        frozenRate: mustRate("36.51230000"),
        igtfRatePercent: 3,
      });
      expect(settlement.ok).toBe(true);
      if (!settlement.ok) return;

      expect(settlement.value.appliedAmount.minorUnits).toBe(10_000);
      expect(settlement.value.appliedAmount.currency).toBe("USD");
      expect(settlement.value.igtfRatePercent).toBe(0);
      expect(settlement.value.igtf.minorUnits).toBe(0);
      expect(settlement.value.igtf.currency).toBe("VES");
      expect(settlement.value.totalPaid.minorUnits).toBe(365_123);

      const newBalance = applyReceiptToBalance({
        outstandingBalance: mustMoney(10_000, "USD"),
        appliedAmount: settlement.value.appliedAmount,
      });
      expect(newBalance.ok).toBe(true);
      if (newBalance.ok) {
        expect(newBalance.value.minorUnits).toBe(0);
      }
    });

    it("Criterion 3: USD invoice $100.00, partial USD $40.00 (IGTF $1.20, balance $60.00), then VES Bs. 2,220.00 at 37.00000000 -> applies $60.00, balance $0.00", () => {
      const first = calculateReceiptSettlement({
        amount: mustMoney(4_000, "USD"),
        invoiceCurrency: "USD",
        frozenRate: mustRate("36.51230000"),
        igtfRatePercent: 3,
      });
      expect(first.ok).toBe(true);
      if (!first.ok) return;
      expect(first.value.igtf.minorUnits).toBe(120);
      expect(first.value.totalPaid.minorUnits).toBe(4_120);

      const afterFirst = applyReceiptToBalance({
        outstandingBalance: mustMoney(10_000, "USD"),
        appliedAmount: first.value.appliedAmount,
      });
      expect(afterFirst.ok).toBe(true);
      if (!afterFirst.ok) return;
      expect(afterFirst.value.minorUnits).toBe(6_000);

      const second = calculateReceiptSettlement({
        amount: mustMoney(222_000, "VES"),
        invoiceCurrency: "USD",
        frozenRate: mustRate("37.00000000"),
        igtfRatePercent: 3,
      });
      expect(second.ok).toBe(true);
      if (!second.ok) return;
      expect(second.value.appliedAmount.minorUnits).toBe(6_000);
      expect(second.value.igtf.minorUnits).toBe(0);

      const afterSecond = applyReceiptToBalance({
        outstandingBalance: afterFirst.value,
        appliedAmount: second.value.appliedAmount,
      });
      expect(afterSecond.ok).toBe(true);
      if (afterSecond.ok) {
        expect(afterSecond.value.minorUnits).toBe(0);
      }
    });

    it("Criterion 4: VES invoice Bs. 2,075.31, rate 36.51230000, USD receipt $20.00 -> applies Bs. 730.25, IGTF $0.60, balance Bs. 1,345.06", () => {
      const settlement = calculateReceiptSettlement({
        amount: mustMoney(2_000, "USD"),
        invoiceCurrency: "VES",
        frozenRate: mustRate("36.51230000"),
        igtfRatePercent: 3,
      });
      expect(settlement.ok).toBe(true);
      if (!settlement.ok) return;

      expect(settlement.value.appliedAmount.minorUnits).toBe(73_025);
      expect(settlement.value.appliedAmount.currency).toBe("VES");
      expect(settlement.value.igtf.minorUnits).toBe(60);
      expect(settlement.value.igtf.currency).toBe("USD");
      expect(settlement.value.totalPaid.minorUnits).toBe(2_060);

      const newBalance = applyReceiptToBalance({
        outstandingBalance: mustMoney(207_531, "VES"),
        appliedAmount: settlement.value.appliedAmount,
      });
      expect(newBalance.ok).toBe(true);
      if (newBalance.ok) {
        expect(newBalance.value.minorUnits).toBe(134_506);
      }
    });

    it("Criterion 5: balance $60.00, receipt $70.00 -> RECEIPT_EXCEEDS_BALANCE", () => {
      const newBalance = applyReceiptToBalance({
        outstandingBalance: mustMoney(6_000, "USD"),
        appliedAmount: mustMoney(7_000, "USD"),
      });
      expect(newBalance).toEqual({ ok: false, error: "RECEIPT_EXCEEDS_BALANCE" });
    });

    it("rejects tiny VES receipt that rounds down to 0 applied minor units in USD", () => {
      const settlement = calculateReceiptSettlement({
        amount: mustMoney(1, "VES"),
        invoiceCurrency: "USD",
        frozenRate: mustRate("36.51230000"),
        igtfRatePercent: 3,
      });
      expect(settlement).toEqual({ ok: false, error: "AMOUNT_OUT_OF_RANGE" });
    });
  });

  describe("validateReceiptIssuePreconditions", () => {
    it("rejects non-draft and future dates", () => {
      expect(
        validateReceiptIssuePreconditions(
          { status: "ISSUED", documentDate: mustDate("2026-11-20") },
          TODAY,
        ),
      ).toEqual({ ok: false, error: "DOCUMENT_NOT_DRAFT" });

      expect(
        validateReceiptIssuePreconditions(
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
