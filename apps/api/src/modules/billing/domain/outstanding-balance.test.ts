import {
  type CalendarDate,
  type Currency,
  MAX_MINOR_UNITS,
  money,
  parseCalendarDate,
} from "@cuadre/shared-kernel";
import { describe, expect, it } from "vitest";
import {
  type OutstandingBalanceEntry,
  summarizeOutstandingBalances,
} from "./outstanding-balance.ts";

function makeDate(raw: string): CalendarDate {
  const res = parseCalendarDate(raw);
  if (!res.ok) throw new Error(`Invalid date: ${raw}`);
  return res.value;
}

function makeEntry(params: {
  id: string;
  documentNumber: string;
  currency: Currency;
  totalMinor: number;
  balanceMinor: number;
}): OutstandingBalanceEntry {
  const total = money(params.totalMinor, params.currency);
  const outstandingBalance = money(params.balanceMinor, params.currency);
  if (!total.ok || !outstandingBalance.ok) {
    throw new Error("Invalid test money");
  }
  return {
    id: params.id,
    documentNumber: params.documentNumber,
    documentDate: makeDate("2026-11-20"),
    partner: { id: "partner-1", rif: "J-12345678-9", name: "Distribuidora Alfa C.A." },
    currency: params.currency,
    total: total.value,
    outstandingBalance: outstandingBalance.value,
  };
}

describe("summarizeOutstandingBalances", () => {
  it("returns empty items and zero USD and VES totals when there are no entries", () => {
    const result = summarizeOutstandingBalances([]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.items).toEqual([]);
    expect(result.value.totals.usd).toEqual({ minorUnits: 0, currency: "USD" });
    expect(result.value.totals.ves).toEqual({ minorUnits: 0, currency: "VES" });
  });

  it("keeps USD and VES totals separate (#25 acceptance example)", () => {
    const usdInvoice = makeEntry({
      id: "inv-usd",
      documentNumber: "00000001",
      currency: "USD",
      totalMinor: 5684,
      balanceMinor: 3684,
    });
    const vesInvoice = makeEntry({
      id: "inv-ves",
      documentNumber: "00000002",
      currency: "VES",
      totalMinor: 134506,
      balanceMinor: 134506,
    });

    const result = summarizeOutstandingBalances([usdInvoice, vesInvoice]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.items).toHaveLength(2);
    expect(result.value.totals.usd).toEqual({ minorUnits: 3684, currency: "USD" });
    expect(result.value.totals.ves).toEqual({ minorUnits: 134506, currency: "VES" });
  });

  it("excludes fully settled documents with zero balance", () => {
    const open = makeEntry({
      id: "inv-open",
      documentNumber: "00000001",
      currency: "USD",
      totalMinor: 5684,
      balanceMinor: 3684,
    });
    const settled = makeEntry({
      id: "inv-settled",
      documentNumber: "00000002",
      currency: "USD",
      totalMinor: 10000,
      balanceMinor: 0,
    });

    const result = summarizeOutstandingBalances([open, settled]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.items.map((item) => item.id)).toEqual(["inv-open"]);
    expect(result.value.totals.usd).toEqual({ minorUnits: 3684, currency: "USD" });
    expect(result.value.totals.ves).toEqual({ minorUnits: 0, currency: "VES" });
  });

  it("returns AMOUNT_OUT_OF_RANGE when a currency total overflows MAX_MINOR_UNITS", () => {
    const huge1 = makeEntry({
      id: "inv-1",
      documentNumber: "00000001",
      currency: "VES",
      totalMinor: MAX_MINOR_UNITS,
      balanceMinor: MAX_MINOR_UNITS,
    });
    const huge2 = makeEntry({
      id: "inv-2",
      documentNumber: "00000002",
      currency: "VES",
      totalMinor: 1,
      balanceMinor: 1,
    });

    const result = summarizeOutstandingBalances([huge1, huge2]);
    expect(result).toEqual({ ok: false, error: "AMOUNT_OUT_OF_RANGE" });
  });
});
