import {
  type CalendarDate,
  money,
  parseCalendarDate,
  parseQuantity,
  parseRate,
} from "@cuadre/shared-kernel";
import { describe, expect, it } from "vitest";
import {
  buildIssuedInvoiceLines,
  formatInvoiceNumber,
  reconstituteInvoice,
  validateDraftInvoice,
  validateIssueInvoice,
} from "./invoice.ts";
import type { SalesOrderProductRef, StoredSalesOrder } from "./sales-order.ts";

const ORDER_ID = "11111111-1111-4111-8111-111111111111";
const CUSTOMER_ID = "22222222-2222-4222-8222-222222222222";
const HARINA_ID = "33333333-3333-4333-8333-333333333331";
const ACEITE_ID = "33333333-3333-4333-8333-333333333332";

function d(raw: string): CalendarDate {
  const parsed = parseCalendarDate(raw);
  if (!parsed.ok) throw new Error(`bad date ${raw}`);
  return parsed.value;
}

function qty(raw: string) {
  const parsed = parseQuantity(raw, { allowDecimals: true });
  if (!parsed.ok) throw new Error(`bad qty ${raw}`);
  return parsed.value;
}

function usd(minor: number) {
  const parsed = money(minor, "USD");
  if (!parsed.ok) throw new Error(`bad usd ${minor}`);
  return parsed.value;
}

function rate(raw: string) {
  const parsed = parseRate(raw);
  if (!parsed.ok) throw new Error(`bad rate ${raw}`);
  return parsed.value;
}

const PRODUCTS = new Map<string, SalesOrderProductRef>([
  [
    HARINA_ID,
    { id: HARINA_ID, sku: "HAR-PAN-1K", name: "Harina", unitOfMeasure: "UNIT", taxRate: "EXEMPT" },
  ],
  [
    ACEITE_ID,
    { id: ACEITE_ID, sku: "ACE-GIR-1L", name: "Aceite", unitOfMeasure: "UNIT", taxRate: "GENERAL" },
  ],
]);

const ISSUED_ORDER: StoredSalesOrder = {
  id: ORDER_ID,
  customerId: CUSTOMER_ID,
  documentDate: d("2026-11-17"),
  status: "ISSUED",
  frozenRate: rate("36.51230000"),
  lines: [
    { id: "l1", position: 0, productId: HARINA_ID, quantity: qty("20"), unitPrice: usd(145) },
    { id: "l2", position: 1, productId: ACEITE_ID, quantity: qty("10"), unitPrice: usd(240) },
  ],
};

describe("formatInvoiceNumber", () => {
  it("formats invoice numbers with 8 zero-padded digits", () => {
    expect(formatInvoiceNumber(1)).toBe("00000001");
    expect(formatInvoiceNumber(42)).toBe("00000042");
    expect(formatInvoiceNumber(12345678)).toBe("12345678");
  });
});

describe("buildIssuedInvoiceLines (issue #21 acceptance examples, ADR-005, ADR-006)", () => {
  it("computes USD invoice ($56,84) with VES equivalent (Bs. 2.075,36) and USD outstandingBalance", () => {
    const result = buildIssuedInvoiceLines(
      ISSUED_ORDER.lines,
      PRODUCTS,
      "USD",
      rate("36.51230000"),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.totals.subtotal.minorUnits).toBe(5300);
    expect(result.value.totals.ivaTotal.minorUnits).toBe(384);
    expect(result.value.totals.total.minorUnits).toBe(5684);
    expect(result.value.totals.total.currency).toBe("USD");
    expect(result.value.vesTotalEquivalent?.minorUnits).toBe(207536);
    expect(result.value.vesTotalEquivalent?.currency).toBe("VES");
    expect(result.value.outstandingBalance.minorUnits).toBe(5684);
    expect(result.value.outstandingBalance.currency).toBe("USD");
    expect("igtf" in result.value).toBe(false);
  });

  it("computes VES invoice by converting each line's USD unit price at frozen rate (Bs. 2.075,31)", () => {
    const result = buildIssuedInvoiceLines(
      ISSUED_ORDER.lines,
      PRODUCTS,
      "VES",
      rate("36.51230000"),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.lines[0]?.unitPrice.minorUnits).toBe(5294);
    expect(result.value.lines[1]?.unitPrice.minorUnits).toBe(8763);
    expect(result.value.totals.lineTotals[0]?.minorUnits).toBe(105880);
    expect(result.value.totals.lineTotals[1]?.minorUnits).toBe(87630);
    expect(result.value.totals.subtotal.minorUnits).toBe(193510);
    expect(result.value.totals.ivaByRate.general.minorUnits).toBe(14021);
    expect(result.value.totals.total.minorUnits).toBe(207531);
    expect(result.value.totals.total.currency).toBe("VES");
    expect(result.value.vesTotalEquivalent).toBeNull();
    expect(result.value.outstandingBalance.minorUnits).toBe(207531);
    expect(result.value.outstandingBalance.currency).toBe("VES");
  });
});

describe("validateDraftInvoice & validateIssueInvoice (ADR-013)", () => {
  it("rejects creating an invoice from a non-issued sales order", () => {
    const draftOrder: StoredSalesOrder = { ...ISSUED_ORDER, status: "DRAFT", frozenRate: null };
    const result = validateDraftInvoice(
      { salesOrderId: ORDER_ID, currency: "USD", documentDate: "2026-11-17" },
      { order: draftOrder, today: d("2026-11-17") },
    );

    expect(result).toEqual({ ok: false, error: "SALES_ORDER_NOT_ISSUED" });
  });

  it("rejects future document dates on draft and on issue", () => {
    const draftResult = validateDraftInvoice(
      { salesOrderId: ORDER_ID, currency: "USD", documentDate: "2026-11-18" },
      { order: ISSUED_ORDER, today: d("2026-11-17") },
    );
    expect(draftResult).toEqual({
      ok: false,
      error: "VALIDATION_ERROR",
      issues: [{ field: "documentDate", code: "DOCUMENT_DATE_IN_FUTURE" }],
    });

    const storedDraft = reconstituteInvoice({
      id: "44444444-4444-4444-8444-444444444444",
      salesOrderId: ORDER_ID,
      customerId: CUSTOMER_ID,
      currency: "USD",
      documentDate: "2026-11-18",
      status: "DRAFT",
      invoiceNumber: null,
      frozenRate: null,
      customerLegalName: null,
      customerRif: null,
      outstandingBalanceMinor: null,
      lines: [],
    });
    expect(storedDraft.ok).toBe(true);
    if (!storedDraft.ok) return;
    expect(storedDraft.value.invoiceNumber).toBeNull();
    expect(storedDraft.value.frozenRate).toBeNull();
    expect(storedDraft.value.outstandingBalance).toBeNull();

    expect(validateIssueInvoice(storedDraft.value, ISSUED_ORDER, d("2026-11-17"))).toEqual({
      ok: false,
      error: "VALIDATION_ERROR",
      issues: [{ field: "documentDate", code: "DOCUMENT_DATE_IN_FUTURE" }],
    });
  });

  it("rejects re-issuing an already issued invoice with DOCUMENT_NOT_DRAFT", () => {
    const issued = reconstituteInvoice({
      id: "44444444-4444-4444-8444-444444444444",
      salesOrderId: ORDER_ID,
      customerId: CUSTOMER_ID,
      currency: "USD",
      documentDate: "2026-11-17",
      status: "ISSUED",
      invoiceNumber: 1,
      frozenRate: "36.51230000",
      customerLegalName: "Abastos La Esquina, C.A.",
      customerRif: "J-40987654-3",
      outstandingBalanceMinor: 5684,
      lines: [],
    });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    expect(validateIssueInvoice(issued.value, ISSUED_ORDER, d("2026-11-17"))).toEqual({
      ok: false,
      error: "DOCUMENT_NOT_DRAFT",
    });
  });
});
