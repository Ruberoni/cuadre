import { PAYMENT_ROLES, RECEIPT_ROLES, type Role } from "@cuadre/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createIssuedGoodsReceipt } from "../../../../test/goods-receipt-fixture.ts";
import { createIssuedInvoice } from "../../../../test/invoice-fixture.ts";
import { resetDatabase } from "../../../../test/reset-database.ts";
import { expectAllowedRoles, type Sessions, signInAll } from "../../../../test/roles.ts";
import { createTestApp } from "../../../../test/sign-in.ts";
import { testDatabaseUrl } from "../../../../test/test-database.ts";
import { createDb } from "../../../db/client.ts";

const { db, close } = createDb(testDatabaseUrl());
const TODAY = "2026-11-17";
const testApp = createTestApp(db, { today: () => TODAY });
let sessions: Sessions;

beforeAll(async () => {
  sessions = await signInAll(db, testApp);
});
beforeEach(() => resetDatabase(db));
afterAll(close);

type Money = { minorUnits: number; currency: "USD" | "VES" };
type ReceivablesBody = {
  items: {
    invoiceId: string;
    invoiceNumber: string;
    documentDate: string;
    customerName: string;
    customerRif: string;
    currency: "USD" | "VES";
    total: Money;
    outstandingBalance: Money;
  }[];
  outstandingByCurrency: Money[];
};
type PayablesBody = {
  items: {
    goodsReceiptId: string;
    supplierInvoiceNumber: string;
    documentDate: string;
    supplierName: string;
    supplierRif: string;
    currency: "USD" | "VES";
    total: Money;
    outstandingBalance: Money;
  }[];
  outstandingByCurrency: Money[];
};

function jsonHeaders(role: Role = "admin"): Record<string, string> {
  return { ...sessions[role], "content-type": "application/json" };
}

async function getBalances<T>(path: string, role: Role = "admin"): Promise<T> {
  const response = await testApp.app.request(path, { headers: sessions[role] });
  expect(response.status).toBe(200);
  return (await response.json()) as T;
}

async function issueReceipt(
  invoiceId: string,
  options: { currency: "USD" | "VES"; amountMinor: number; issue?: boolean },
): Promise<string> {
  const created = await testApp.app.request("/api/receipts", {
    method: "POST",
    headers: jsonHeaders(),
    body: JSON.stringify({
      invoiceId,
      documentDate: TODAY,
      currency: options.currency,
      amountMinor: options.amountMinor,
    }),
  });
  expect(created.status).toBe(201);
  const receipt = (await created.json()) as { id: string };
  if (options.issue !== false) {
    const issued = await testApp.app.request(`/api/receipts/${receipt.id}/issue`, {
      method: "POST",
      headers: sessions.admin,
    });
    expect(issued.status).toBe(200);
  }
  return receipt.id;
}

async function issuePayment(
  goodsReceiptId: string,
  options: { currency: "USD" | "VES"; amountMinor: number; issue?: boolean },
): Promise<string> {
  const created = await testApp.app.request("/api/payments", {
    method: "POST",
    headers: jsonHeaders(),
    body: JSON.stringify({
      goodsReceiptId,
      documentDate: TODAY,
      currency: options.currency,
      amountMinor: options.amountMinor,
    }),
  });
  expect(created.status).toBe(201);
  const payment = (await created.json()) as { id: string };
  if (options.issue !== false) {
    const issued = await testApp.app.request(`/api/payments/${payment.id}/issue`, {
      method: "POST",
      headers: sessions.admin,
    });
    expect(issued.status).toBe(200);
  }
  return payment.id;
}

describe("billing outstanding balances HTTP routes", () => {
  it("allows only the receipts roles on /receivables and the payments roles on /payables", async () => {
    for (const path of ["/api/receivables", "/api/payables"]) {
      const unauth = await testApp.app.request(path, { method: "GET" });
      expect(unauth.status, path).toBe(401);
    }

    await expectAllowedRoles(
      testApp,
      sessions,
      { method: "GET", path: "/api/receivables" },
      RECEIPT_ROLES.read,
      200,
    );
    await expectAllowedRoles(
      testApp,
      sessions,
      { method: "GET", path: "/api/payables" },
      PAYMENT_ROLES.read,
      200,
    );
  });

  it("shows an issued invoice with its total and the balance left after a receipt", async () => {
    const { invoiceId, invoiceNumber, totalMinor, customerName, customerRif } =
      await createIssuedInvoice(testApp, sessions.admin, {
        unitPriceUsdMinor: 5684,
        rate: "36.50000000",
        skuSuffix: "1",
      });
    expect(totalMinor).toBe(5684);
    // USD receipt: IGTF is charged on top and must not reduce the invoice balance (ADR-006).
    await issueReceipt(invoiceId, { currency: "USD", amountMinor: 2000 });

    const body = await getBalances<ReceivablesBody>("/api/receivables");

    expect(body.items).toEqual([
      {
        invoiceId,
        invoiceNumber,
        documentDate: TODAY,
        customerName,
        customerRif,
        currency: "USD",
        total: { minorUnits: 5684, currency: "USD" },
        outstandingBalance: { minorUnits: 3684, currency: "USD" },
      },
    ]);
    expect(body.outstandingByCurrency).toEqual([{ minorUnits: 3684, currency: "USD" }]);

    // The derived total is the invoice's own issued total, not balance + IGTF.
    const detail = await testApp.app.request(`/api/invoices/${invoiceId}`, {
      headers: sessions.admin,
    });
    const invoice = (await detail.json()) as { totals: { total: Money } };
    expect(invoice.totals.total.minorUnits).toBe(5684);
  });

  it("keeps the USD and VES totals apart, USD first", async () => {
    const usd = await createIssuedInvoice(testApp, sessions.admin, {
      unitPriceUsdMinor: 5684,
      rate: "36.50000000",
      skuSuffix: "1",
    });
    await issueReceipt(usd.invoiceId, { currency: "USD", amountMinor: 2000 });

    // Bs. 1.345,06: 3700 × 36,35297297 rounds to 134506 minor units.
    const ves = await createIssuedInvoice(testApp, sessions.admin, {
      currency: "VES",
      unitPriceUsdMinor: 3700,
      rate: "36.35297297",
      rateDate: "2026-11-16",
      docDate: "2026-11-16",
      skuSuffix: "2",
    });
    expect(ves.totalMinor).toBe(134506);

    const body = await getBalances<ReceivablesBody>("/api/receivables");

    expect(body.outstandingByCurrency).toEqual([
      { minorUnits: 3684, currency: "USD" },
      { minorUnits: 134506, currency: "VES" },
    ]);
    expect(body.items.map((item) => item.invoiceId)).toEqual([ves.invoiceId, usd.invoiceId]);
  });

  it("leaves out a fully settled invoice and one that is still a draft", async () => {
    const settled = await createIssuedInvoice(testApp, sessions.admin, {
      unitPriceUsdMinor: 5684,
      rate: "36.50000000",
      skuSuffix: "1",
    });
    await issueReceipt(settled.invoiceId, { currency: "USD", amountMinor: settled.totalMinor });

    const draft = await createIssuedInvoice(testApp, sessions.admin, {
      unitPriceUsdMinor: 1000,
      rate: "36.50000000",
      rateDate: "2026-11-16",
      docDate: "2026-11-16",
      skuSuffix: "2",
      issue: false,
    });
    expect(draft.status).toBe("DRAFT");

    const body = await getBalances<ReceivablesBody>("/api/receivables");

    expect(body.items).toEqual([]);
    expect(body.outstandingByCurrency).toEqual([]);
  });

  it("ignores draft receipts and receipts in the other currency when deriving the total", async () => {
    const { invoiceId, totalMinor } = await createIssuedInvoice(testApp, sessions.admin, {
      unitPriceUsdMinor: 5684,
      rate: "36.50000000",
      skuSuffix: "1",
    });

    // A draft receipt settles nothing and must not change the derived total.
    await issueReceipt(invoiceId, { currency: "USD", amountMinor: 2000, issue: false });
    let body = await getBalances<ReceivablesBody>("/api/receivables");
    expect(body.items[0]?.total).toEqual({ minorUnits: 5684, currency: "USD" });
    expect(body.items[0]?.outstandingBalance).toEqual({ minorUnits: 5684, currency: "USD" });

    // A VES receipt against a USD invoice converts at its own frozen rate before reducing the
    // balance, so the derived total still matches the invoice's total.
    await issueReceipt(invoiceId, { currency: "VES", amountMinor: 73000 });
    body = await getBalances<ReceivablesBody>("/api/receivables");
    expect(body.items[0]?.total.minorUnits).toBe(5684);
    expect(body.items[0]?.total.minorUnits).toBe(totalMinor);
    expect(body.items[0]?.outstandingBalance.minorUnits).toBe(3684);
  });

  it("shows an issued goods receipt with its total and the balance left after a payment", async () => {
    const receipt = await createIssuedGoodsReceipt(testApp, sessions.admin, {
      skuSuffix: "1",
      unitCostMinor: 10_000,
      quantity: "1",
      taxRate: "EXEMPT",
    });
    expect(receipt.totalMinor).toBe(10_000);
    await issuePayment(receipt.goodsReceiptId, { currency: "USD", amountMinor: 4000 });

    const body = await getBalances<PayablesBody>("/api/payables");

    expect(body.items).toEqual([
      {
        goodsReceiptId: receipt.goodsReceiptId,
        supplierInvoiceNumber: receipt.supplierInvoiceNumber,
        documentDate: TODAY,
        supplierName: "Distribuidora Andina, C.A.",
        supplierRif: "J-30123456-1",
        currency: "USD",
        total: { minorUnits: 10_000, currency: "USD" },
        outstandingBalance: { minorUnits: 6000, currency: "USD" },
      },
    ]);
    expect(body.outstandingByCurrency).toEqual([{ minorUnits: 6000, currency: "USD" }]);

    // Pinned to the goods receipt's own total.
    const detail = await testApp.app.request(`/api/goods-receipts/${receipt.goodsReceiptId}`, {
      headers: sessions.admin,
    });
    const goodsReceipt = (await detail.json()) as { totals: { total: Money } };
    expect(goodsReceipt.totals.total.minorUnits).toBe(10_000);
  });

  it("leaves out a fully settled goods receipt", async () => {
    const settled = await createIssuedGoodsReceipt(testApp, sessions.admin, {
      skuSuffix: "1",
      unitCostMinor: 10_000,
      quantity: "1",
      taxRate: "EXEMPT",
    });
    await issuePayment(settled.goodsReceiptId, {
      currency: "USD",
      amountMinor: settled.totalMinor,
    });

    const body = await getBalances<PayablesBody>("/api/payables");

    expect(body.items).toEqual([]);
    expect(body.outstandingByCurrency).toEqual([]);
  });

  it("ignores draft payments when deriving the total", async () => {
    const open = await createIssuedGoodsReceipt(testApp, sessions.admin, {
      skuSuffix: "1",
      unitCostMinor: 5000,
      quantity: "1",
      taxRate: "EXEMPT",
    });
    await issuePayment(open.goodsReceiptId, { currency: "USD", amountMinor: 1000, issue: false });

    const body = await getBalances<PayablesBody>("/api/payables");

    expect(body.items.map((item) => item.goodsReceiptId)).toEqual([open.goodsReceiptId]);
    expect(body.items[0]?.total).toEqual({ minorUnits: 5000, currency: "USD" });
    expect(body.items[0]?.outstandingBalance).toEqual({ minorUnits: 5000, currency: "USD" });
  });
});
