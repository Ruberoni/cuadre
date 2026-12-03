import {
  MAX_MINOR_UNITS,
  money,
  parseCalendarDate,
  parseQuantity,
  parseRate,
} from "@cuadre/shared-kernel";
import { describe, expect, it } from "vitest";
import {
  calculateSalesOrderTotals,
  calculateSalesOrderVesEquivalent,
  reconstituteSalesOrder,
  type SalesOrderProductRef,
  type StoredSalesOrder,
  validateDraftSalesOrder,
  validateIssueSalesOrder,
  validateSalesOrderVesEquivalent,
} from "./sales-order.ts";

const CUSTOMER_ID = "01900000-0000-7000-8000-000000000001";
const HARINA_ID = "01900000-0000-7000-8000-000000000011";
const ACEITE_ID = "01900000-0000-7000-8000-000000000012";
const POLLO_ID = "01900000-0000-7000-8000-000000000013";

const TODAY_RES = parseCalendarDate("2026-11-24");
if (!TODAY_RES.ok) throw new Error("invalid test date");
const TODAY = TODAY_RES.value;

const PRODUCTS = new Map<string, SalesOrderProductRef>([
  [
    HARINA_ID,
    {
      id: HARINA_ID,
      sku: "HAR-PAN-1K",
      name: "Harina de maíz precocida 1 kg",
      unitOfMeasure: "BULK",
      taxRate: "EXEMPT",
    },
  ],
  [
    ACEITE_ID,
    {
      id: ACEITE_ID,
      sku: "ACE-GIR-1L",
      name: "Aceite de girasol 1 L",
      unitOfMeasure: "UNIT",
      taxRate: "GENERAL",
    },
  ],
  [
    POLLO_ID,
    {
      id: POLLO_ID,
      sku: "POL-FRE-KG",
      name: "Pollo fresco entero",
      unitOfMeasure: "KILOGRAM",
      taxRate: "REDUCED",
    },
  ],
]);

describe("validateDraftSalesOrder", () => {
  it("validates AC #1 (HAR-PAN-1K 20 x $1.45 Exento + ACE-GIR-1L 10 x $2.40 16%) and computes totals", () => {
    const result = validateDraftSalesOrder(
      {
        customerId: CUSTOMER_ID,
        documentDate: "2026-11-24",
        lines: [
          {
            productId: HARINA_ID,
            quantity: "20",
            unitPrice: { minorUnits: 145, currency: "USD" },
          },
          {
            productId: ACEITE_ID,
            quantity: "10",
            unitPrice: { minorUnits: 240, currency: "USD" },
          },
        ],
      },
      { customerExists: true, productsById: PRODUCTS, today: TODAY },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.status).toBe("DRAFT");
    expect(result.value.lines).toHaveLength(2);

    const totals = calculateSalesOrderTotals({ lines: result.value.lines }, PRODUCTS);
    expect(totals.subtotal.minorUnits).toBe(5300);
    expect(totals.ivaByRate.general.minorUnits).toBe(384);
    expect(totals.ivaByRate.exempt.minorUnits).toBe(0);
    expect(totals.ivaTotal.minorUnits).toBe(384);
    expect(totals.total.minorUnits).toBe(5684);
  });

  it("allows empty lines in Draft", () => {
    const result = validateDraftSalesOrder(
      {
        customerId: CUSTOMER_ID,
        documentDate: "2026-11-20",
        lines: [],
      },
      { customerExists: true, productsById: PRODUCTS, today: TODAY },
    );

    expect(result.ok).toBe(true);
  });

  it("rejects $ 0,00 line price with NOT_POSITIVE (AC #2)", () => {
    const result = validateDraftSalesOrder(
      {
        customerId: CUSTOMER_ID,
        documentDate: "2026-11-24",
        lines: [
          {
            productId: ACEITE_ID,
            quantity: "10",
            unitPrice: { minorUnits: 0, currency: "USD" },
          },
        ],
      },
      { customerExists: true, productsById: PRODUCTS, today: TODAY },
    );

    expect(result).toEqual({
      ok: false,
      error: "VALIDATION_ERROR",
      issues: [{ field: "lines.0.unitPrice", code: "NOT_POSITIVE" }],
    });
  });

  it("rejects non-USD line price with CURRENCY_MISMATCH", () => {
    const result = validateDraftSalesOrder(
      {
        customerId: CUSTOMER_ID,
        documentDate: "2026-11-24",
        lines: [
          {
            productId: ACEITE_ID,
            quantity: "10",
            unitPrice: { minorUnits: 240, currency: "VES" },
          },
        ],
      },
      { customerExists: true, productsById: PRODUCTS, today: TODAY },
    );

    expect(result).toEqual({
      ok: false,
      error: "VALIDATION_ERROR",
      issues: [{ field: "lines.0.unitPrice", code: "CURRENCY_MISMATCH" }],
    });
  });

  it("rejects tomorrow's DocumentDate with DOCUMENT_DATE_IN_FUTURE (AC #4)", () => {
    const result = validateDraftSalesOrder(
      {
        customerId: CUSTOMER_ID,
        documentDate: "2026-11-25",
        lines: [],
      },
      { customerExists: true, productsById: PRODUCTS, today: TODAY },
    );

    expect(result).toEqual({
      ok: false,
      error: "VALIDATION_ERROR",
      issues: [{ field: "documentDate", code: "DOCUMENT_DATE_IN_FUTURE" }],
    });
  });

  it("enforces UOM decimal rules: rejects fractional BULK and >3 decimals on KILOGRAM", () => {
    const result = validateDraftSalesOrder(
      {
        customerId: CUSTOMER_ID,
        documentDate: "2026-11-24",
        lines: [
          {
            productId: HARINA_ID,
            quantity: "2.5",
            unitPrice: { minorUnits: 145, currency: "USD" },
          },
          {
            productId: POLLO_ID,
            quantity: "1.2345",
            unitPrice: { minorUnits: 410, currency: "USD" },
          },
        ],
      },
      { customerExists: true, productsById: PRODUCTS, today: TODAY },
    );

    expect(result).toEqual({
      ok: false,
      error: "VALIDATION_ERROR",
      issues: [
        { field: "lines.0.quantity", code: "QUANTITY_NOT_WHOLE" },
        { field: "lines.1.quantity", code: "QUANTITY_TOO_PRECISE" },
      ],
    });
  });

  it("collects missing customer and unknown product issues", () => {
    const result = validateDraftSalesOrder(
      {
        customerId: "",
        documentDate: "invalid",
        lines: [
          {
            productId: "not-a-uuid",
            quantity: "1",
            unitPrice: { minorUnits: 100, currency: "USD" },
          },
        ],
      },
      { customerExists: false, productsById: PRODUCTS, today: TODAY },
    );

    expect(result).toEqual({
      ok: false,
      error: "VALIDATION_ERROR",
      issues: [
        { field: "customerId", code: "REQUIRED" },
        { field: "documentDate", code: "INVALID_DATE" },
        { field: "lines.0.productId", code: "NOT_FOUND" },
      ],
    });
  });
});

describe("reconstituteSalesOrder", () => {
  it("rejects mismatched status and frozenRate", () => {
    expect(
      reconstituteSalesOrder({
        id: CUSTOMER_ID,
        customerId: CUSTOMER_ID,
        documentDate: "2026-11-24",
        status: "DRAFT",
        frozenRate: "36.50000000",
        lines: [],
      }),
    ).toEqual({ ok: false, error: "INVALID_STORED_SALES_ORDER" });

    expect(
      reconstituteSalesOrder({
        id: CUSTOMER_ID,
        customerId: CUSTOMER_ID,
        documentDate: "2026-11-24",
        status: "ISSUED",
        frozenRate: null,
        lines: [],
      }),
    ).toEqual({ ok: false, error: "INVALID_STORED_SALES_ORDER" });
  });
});

function makeStoredOrder(overrides: Partial<StoredSalesOrder> = {}): StoredSalesOrder {
  const dateRes = parseCalendarDate("2026-11-17");
  const qtyRes = parseQuantity("20", { allowDecimals: false });
  const priceRes = money(145, "USD");
  if (!dateRes.ok || !qtyRes.ok || !priceRes.ok) throw new Error("invalid fixture");
  return {
    id: CUSTOMER_ID,
    customerId: CUSTOMER_ID,
    documentDate: dateRes.value,
    status: "DRAFT",
    frozenRate: null,
    lines: [
      {
        id: HARINA_ID,
        position: 0,
        productId: HARINA_ID,
        quantity: qtyRes.value,
        unitPrice: priceRes.value,
      },
    ],
    ...overrides,
  };
}

describe("validateIssueSalesOrder", () => {
  it("accepts a DRAFT order with lines and documentDate <= today", () => {
    const order = makeStoredOrder();
    const res = validateIssueSalesOrder(order, TODAY);
    expect(res).toEqual({ ok: true, value: order });
  });

  it("rejects an ISSUED order with DOCUMENT_NOT_DRAFT (AC #3)", () => {
    const rateRes = parseRate("36.5123");
    if (!rateRes.ok) throw new Error("invalid rate");
    const order = makeStoredOrder({ status: "ISSUED", frozenRate: rateRes.value });
    expect(validateIssueSalesOrder(order, TODAY)).toEqual({
      ok: false,
      error: "DOCUMENT_NOT_DRAFT",
    });
  });

  it("rejects a DRAFT order with 0 lines with EMPTY_DOCUMENT (AC #4)", () => {
    const order = makeStoredOrder({ lines: [] });
    expect(validateIssueSalesOrder(order, TODAY)).toEqual({
      ok: false,
      error: "EMPTY_DOCUMENT",
    });
  });

  it("rejects a DRAFT order with future documentDate with DOCUMENT_DATE_IN_FUTURE", () => {
    const futureRes = parseCalendarDate("2026-11-25");
    if (!futureRes.ok) throw new Error("invalid date");
    const order = makeStoredOrder({ documentDate: futureRes.value });
    expect(validateIssueSalesOrder(order, TODAY)).toEqual({
      ok: false,
      error: "VALIDATION_ERROR",
      issues: [{ field: "documentDate", code: "DOCUMENT_DATE_IN_FUTURE" }],
    });
  });
});

describe("validateSalesOrderVesEquivalent & calculateSalesOrderVesEquivalent", () => {
  it("computes AC #1 VES equivalent: $ 56,84 at 36,51230000 = Bs. 2.075,36", () => {
    const totalRes = money(5684, "USD");
    const rateRes = parseRate("36.51230000");
    if (!totalRes.ok || !rateRes.ok) throw new Error("invalid fixture");

    const validated = validateSalesOrderVesEquivalent(totalRes.value, rateRes.value);
    expect(validated).toEqual({
      ok: true,
      value: { minorUnits: 207536, currency: "VES" },
    });

    const draftOrder = makeStoredOrder({ frozenRate: null });
    expect(calculateSalesOrderVesEquivalent(draftOrder, totalRes.value)).toBeNull();

    const issuedOrder = makeStoredOrder({ status: "ISSUED", frozenRate: rateRes.value });
    expect(calculateSalesOrderVesEquivalent(issuedOrder, totalRes.value)).toEqual({
      minorUnits: 207536,
      currency: "VES",
    });
  });

  it("returns AMOUNT_OUT_OF_RANGE on lines when VES equivalent overflows", () => {
    const totalRes = money(MAX_MINOR_UNITS, "USD");
    const rateRes = parseRate("50.00000000");
    if (!totalRes.ok || !rateRes.ok) throw new Error("invalid fixture");

    expect(validateSalesOrderVesEquivalent(totalRes.value, rateRes.value)).toEqual({
      ok: false,
      error: "VALIDATION_ERROR",
      issues: [{ field: "lines", code: "AMOUNT_OUT_OF_RANGE" }],
    });
  });
});
