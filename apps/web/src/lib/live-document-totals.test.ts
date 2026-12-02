import { describe, expect, it } from "vitest";
import { computeLiveDocumentTotals } from "./live-document-totals";

describe("computeLiveDocumentTotals", () => {
  it("computes line totals and IVA breakdown across tax rates in USD", () => {
    const result = computeLiveDocumentTotals(
      [
        {
          key: "line-1",
          quantity: "2",
          unitAmount: "10,00",
          allowDecimals: false,
          taxRate: "GENERAL",
        },
        {
          key: "line-2",
          quantity: "1,5",
          unitAmount: "20,00",
          allowDecimals: true,
          taxRate: "REDUCED",
        },
        {
          key: "line-3",
          quantity: "3",
          unitAmount: "5,00",
          allowDecimals: false,
          taxRate: "EXEMPT",
        },
      ],
      "USD",
    );

    expect(result.lineTotalsByKey.get("line-1")).toBe(2000);
    expect(result.lineTotalsByKey.get("line-2")).toBe(3000);
    expect(result.lineTotalsByKey.get("line-3")).toBe(1500);
    expect(result.totals?.subtotal.minorUnits).toBe(6500);
    expect(result.totals?.ivaByRate.general.minorUnits).toBe(320);
    expect(result.totals?.ivaByRate.reduced.minorUnits).toBe(240);
    expect(result.totals?.ivaByRate.exempt.minorUnits).toBe(0);
    expect(result.totals?.total.minorUnits).toBe(7060);
  });

  it("computes totals in VES", () => {
    const result = computeLiveDocumentTotals(
      [
        {
          key: "ves-1",
          quantity: "2",
          unitAmount: "1.234,50",
          allowDecimals: false,
          taxRate: "GENERAL",
        },
      ],
      "VES",
    );

    expect(result.lineTotalsByKey.get("ves-1")).toBe(246900);
    expect(result.totals?.subtotal.currency).toBe("VES");
    expect(result.totals?.subtotal.minorUnits).toBe(246900);
    expect(result.totals?.ivaByRate.general.minorUnits).toBe(39504);
    expect(result.totals?.total.minorUnits).toBe(286404);
  });

  it("ignores incomplete or invalid lines without breaking valid lines", () => {
    const result = computeLiveDocumentTotals(
      [
        {
          key: "empty-qty",
          quantity: "",
          unitAmount: "10,00",
          allowDecimals: false,
          taxRate: "GENERAL",
        },
        {
          key: "decimal-disallowed",
          quantity: "1,5",
          unitAmount: "10,00",
          allowDecimals: false,
          taxRate: "GENERAL",
        },
        {
          key: "zero-amount",
          quantity: "2",
          unitAmount: "0,00",
          allowDecimals: false,
          taxRate: "GENERAL",
        },
        {
          key: "bad-amount",
          quantity: "2",
          unitAmount: "abc",
          allowDecimals: false,
          taxRate: "GENERAL",
        },
        {
          key: "wrong-symbol",
          quantity: "2",
          unitAmount: "Bs. 10,00",
          allowDecimals: false,
          taxRate: "GENERAL",
        },
        {
          key: "valid",
          quantity: "4",
          unitAmount: "2,50",
          allowDecimals: false,
          taxRate: "GENERAL",
        },
      ],
      "USD",
    );

    expect(Array.from(result.lineTotalsByKey.entries())).toEqual([["valid", 1000]]);
    expect(result.totals?.subtotal.minorUnits).toBe(1000);
    expect(result.totals?.ivaByRate.general.minorUnits).toBe(160);
    expect(result.totals?.total.minorUnits).toBe(1160);
  });

  it("returns zero totals when no valid lines exist", () => {
    const result = computeLiveDocumentTotals([], "USD");

    expect(result.lineTotalsByKey.size).toBe(0);
    expect(result.totals?.subtotal.minorUnits).toBe(0);
    expect(result.totals?.ivaByRate.general.minorUnits).toBe(0);
    expect(result.totals?.ivaByRate.reduced.minorUnits).toBe(0);
    expect(result.totals?.total.minorUnits).toBe(0);
  });
});
