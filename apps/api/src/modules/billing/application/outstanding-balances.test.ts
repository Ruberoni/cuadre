import { type Currency, money, parseCalendarDate } from "@cuadre/shared-kernel";
import { describe, expect, it } from "vitest";
import type { GoodsReceiptForPayment } from "../../purchasing/index.ts";
import type { InvoiceForReceipt } from "../../sales/index.ts";
import { listPayablesUseCase } from "./list-payables.ts";
import { listReceivablesUseCase } from "./list-receivables.ts";
import type { OutstandingBalanceDeps } from "./outstanding-balances.ts";

function amount(minorUnits: number, currency: Currency) {
  const parsed = money(minorUnits, currency);
  if (!parsed.ok) throw new Error("Invalid test amount");
  return parsed.value;
}

function calendarDate(value: string) {
  const parsed = parseCalendarDate(value);
  if (!parsed.ok) throw new Error("Invalid test date");
  return parsed.value;
}

function invoice(overrides: Partial<InvoiceForReceipt>): InvoiceForReceipt {
  return {
    id: "invoice-1",
    invoiceNumber: "00000001",
    status: "ISSUED",
    currency: "USD",
    documentDate: calendarDate("2026-11-17"),
    customerId: "customer-1",
    customerLegalName: "Abastos La Esquina, C.A.",
    customerRif: "J-40987654-3",
    outstandingBalance: amount(3684, "USD"),
    ...overrides,
  };
}

function goodsReceipt(overrides: Partial<GoodsReceiptForPayment>): GoodsReceiptForPayment {
  return {
    id: "receipt-1",
    purchaseOrderId: "po-1",
    supplierId: "supplier-1",
    currency: "USD",
    documentDate: calendarDate("2026-11-17"),
    supplierInvoiceNumber: "F-0001",
    controlNumber: "C-0001",
    status: "ISSUED",
    outstandingBalance: amount(19483, "USD"),
    supplierName: "Distribuidora Andina, C.A.",
    supplierRif: "J-30123456-1",
    ...overrides,
  };
}

function deps(overrides: {
  invoices?: readonly InvoiceForReceipt[];
  goodsReceipts?: readonly GoodsReceiptForPayment[];
  settledInvoices?: ReadonlyMap<string, number>;
  settledGoodsReceipts?: ReadonlyMap<string, number>;
}): OutstandingBalanceDeps {
  const settledInvoices = overrides.settledInvoices ?? new Map<string, number>();
  const settledGoodsReceipts = overrides.settledGoodsReceipts ?? new Map<string, number>();
  return {
    invoices: { listIssuedInvoicesForReceipts: async () => overrides.invoices ?? [] },
    goodsReceipts: {
      listIssuedGoodsReceiptsForPayments: async () => overrides.goodsReceipts ?? [],
    },
    repository: {
      sumIssuedAppliedAmountsByInvoiceIds: async () => settledInvoices,
      sumIssuedAppliedAmountsByGoodsReceiptIds: async () => settledGoodsReceipts,
    },
  };
}

describe("listReceivablesUseCase", () => {
  it("keeps only issued invoices with a balance, oldest first, and derives the total", async () => {
    const result = await listReceivablesUseCase(
      deps({
        invoices: [
          invoice({
            id: "new",
            invoiceNumber: "00000003",
            documentDate: calendarDate("2026-11-20"),
          }),
          invoice({
            id: "settled",
            invoiceNumber: "00000002",
            outstandingBalance: amount(0, "USD"),
          }),
          invoice({ id: "draft", invoiceNumber: null, status: "DRAFT", outstandingBalance: null }),
          invoice({
            id: "old",
            invoiceNumber: "00000001",
            documentDate: calendarDate("2026-11-10"),
            outstandingBalance: amount(134506, "VES"),
          }),
        ],
        settledInvoices: new Map([
          ["new", 2000],
          ["old", 0],
        ]),
      }),
    );

    expect(result.items.map((item) => item.invoiceId)).toEqual(["old", "new"]);
    expect(result.items[0]?.total).toEqual(amount(134506, "VES"));
    expect(result.items[1]?.total).toEqual(amount(5684, "USD"));
    expect(result.outstandingByCurrency).toEqual([amount(3684, "USD"), amount(134506, "VES")]);
  });
});

describe("listPayablesUseCase", () => {
  it("keeps only issued goods receipts with a balance and derives the total", async () => {
    const result = await listPayablesUseCase(
      deps({
        goodsReceipts: [
          goodsReceipt({ id: "open", outstandingBalance: amount(19483, "USD") }),
          goodsReceipt({
            id: "settled",
            supplierInvoiceNumber: "F-0002",
            outstandingBalance: amount(0, "USD"),
          }),
          goodsReceipt({
            id: "draft",
            supplierInvoiceNumber: "F-0003",
            status: "DRAFT",
            outstandingBalance: null,
          }),
        ],
        settledGoodsReceipts: new Map([["open", 5000]]),
      }),
    );

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.goodsReceiptId).toBe("open");
    expect(result.items[0]?.total).toEqual(amount(24483, "USD"));
    expect(result.outstandingByCurrency).toEqual([amount(19483, "USD")]);
  });
});
