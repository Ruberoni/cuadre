import type { TaxRate } from "@cuadre/contracts";
import { addDays, money, parseCalendarDate, parseRate } from "@cuadre/shared-kernel";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  calculateSalesOrderTotals,
  type SalesOrderProductRef,
  type StoredSalesOrder,
  validateDraftSalesOrder,
  validateIssueSalesOrder,
  validateSalesOrderVesEquivalent,
} from "./sales-order.ts";

const CUSTOMER_ID = "01900000-0000-7000-8000-000000000001";
const TODAY_RES = parseCalendarDate("2026-11-24");
if (!TODAY_RES.ok) throw new Error("invalid test date");
const TODAY = TODAY_RES.value;

const PRODUCT_IDS: Record<TaxRate, string> = {
  EXEMPT: "01900000-0000-7000-8000-000000000101",
  REDUCED: "01900000-0000-7000-8000-000000000102",
  GENERAL: "01900000-0000-7000-8000-000000000103",
};

const PRODUCTS = new Map<string, SalesOrderProductRef>([
  [
    PRODUCT_IDS.EXEMPT,
    {
      id: PRODUCT_IDS.EXEMPT,
      sku: "EX-1",
      name: "Exento",
      unitOfMeasure: "UNIT",
      taxRate: "EXEMPT",
    },
  ],
  [
    PRODUCT_IDS.REDUCED,
    {
      id: PRODUCT_IDS.REDUCED,
      sku: "RE-1",
      name: "Reducido",
      unitOfMeasure: "KILOGRAM",
      taxRate: "REDUCED",
    },
  ],
  [
    PRODUCT_IDS.GENERAL,
    {
      id: PRODUCT_IDS.GENERAL,
      sku: "GE-1",
      name: "General",
      unitOfMeasure: "UNIT",
      taxRate: "GENERAL",
    },
  ],
]);

describe("sales-order domain properties (ADR-005, ADR-013)", () => {
  it("totals always satisfy subtotal + ivaTotal === total, exempt IVA === 0, and USD currency", () => {
    const lineArb = fc.record({
      taxRate: fc.constantFrom<TaxRate>("EXEMPT", "REDUCED", "GENERAL"),
      qty: fc.integer({ min: 1, max: 500 }),
      priceMinor: fc.integer({ min: 1, max: 100_000 }),
    });

    fc.assert(
      fc.property(fc.array(lineArb, { minLength: 0, maxLength: 10 }), (lines) => {
        const result = validateDraftSalesOrder(
          {
            customerId: CUSTOMER_ID,
            documentDate: "2026-11-24",
            lines: lines.map((l) => ({
              productId: PRODUCT_IDS[l.taxRate],
              quantity: String(l.qty),
              unitPrice: { minorUnits: l.priceMinor, currency: "USD" },
            })),
          },
          { customerExists: true, productsById: PRODUCTS, today: TODAY },
        );

        expect(result.ok).toBe(true);
        if (!result.ok) return;

        const totals = calculateSalesOrderTotals({ lines: result.value.lines }, PRODUCTS);
        expect(totals.subtotal.currency).toBe("USD");
        expect(totals.total.currency).toBe("USD");
        expect(totals.ivaByRate.exempt.minorUnits).toBe(0);
        expect(totals.subtotal.minorUnits + totals.ivaTotal.minorUnits).toBe(
          totals.total.minorUnits,
        );
      }),
    );
  });

  it("any future documentDate fails with DOCUMENT_DATE_IN_FUTURE", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 3650 }), (offset) => {
        const futureDate = addDays(TODAY, offset);
        const result = validateDraftSalesOrder(
          {
            customerId: CUSTOMER_ID,
            documentDate: futureDate,
            lines: [],
          },
          { customerExists: true, productsById: PRODUCTS, today: TODAY },
        );

        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.issues).toContainEqual({
          field: "documentDate",
          code: "DOCUMENT_DATE_IN_FUTURE",
        });
      }),
    );
  });

  it("any non-positive unitPrice fails with NOT_POSITIVE", () => {
    fc.assert(
      fc.property(fc.integer({ min: -100_000, max: 0 }), (minorUnits) => {
        const result = validateDraftSalesOrder(
          {
            customerId: CUSTOMER_ID,
            documentDate: "2026-11-24",
            lines: [
              {
                productId: PRODUCT_IDS.GENERAL,
                quantity: "1",
                unitPrice: { minorUnits, currency: "USD" },
              },
            ],
          },
          { customerExists: true, productsById: PRODUCTS, today: TODAY },
        );

        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.issues).toContainEqual({
          field: "lines.0.unitPrice",
          code: "NOT_POSITIVE",
        });
      }),
    );
  });

  it("any empty draft fails validateIssueSalesOrder with EMPTY_DOCUMENT", () => {
    fc.assert(
      fc.property(fc.integer({ min: -30, max: 0 }), (offset) => {
        const order: StoredSalesOrder = {
          id: CUSTOMER_ID,
          customerId: CUSTOMER_ID,
          documentDate: addDays(TODAY, offset),
          status: "DRAFT",
          frozenRate: null,
          lines: [],
        };
        expect(validateIssueSalesOrder(order, TODAY)).toEqual({
          ok: false,
          error: "EMPTY_DOCUMENT",
        });
      }),
    );
  });

  it("any ISSUED order fails validateIssueSalesOrder with DOCUMENT_NOT_DRAFT", () => {
    const rateRes = parseRate("36.50000000");
    if (!rateRes.ok) throw new Error("invalid rate");

    fc.assert(
      fc.property(fc.integer({ min: -30, max: 0 }), (offset) => {
        const order: StoredSalesOrder = {
          id: CUSTOMER_ID,
          customerId: CUSTOMER_ID,
          documentDate: addDays(TODAY, offset),
          status: "ISSUED",
          frozenRate: rateRes.value,
          lines: [],
        };
        expect(validateIssueSalesOrder(order, TODAY)).toEqual({
          ok: false,
          error: "DOCUMENT_NOT_DRAFT",
        });
      }),
    );
  });

  it("validateSalesOrderVesEquivalent returns non-negative VES Money for safe USD totals and positive rates", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        (totalMinor, rateInt) => {
          const totalRes = money(totalMinor, "USD");
          const rateRes = parseRate((rateInt / 100).toFixed(8));
          if (!totalRes.ok || !rateRes.ok) return;

          const res = validateSalesOrderVesEquivalent(totalRes.value, rateRes.value);
          expect(res.ok).toBe(true);
          if (!res.ok || res.value === null) return;
          expect(res.value.currency).toBe("VES");
          expect(res.value.minorUnits).toBeGreaterThanOrEqual(0);
        },
      ),
    );
  });
});
