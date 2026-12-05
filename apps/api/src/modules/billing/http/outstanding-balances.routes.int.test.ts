import {
  type OutstandingBalancesResponse,
  PAYABLE_ROLES,
  RECEIVABLE_ROLES,
} from "@cuadre/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetDatabase } from "../../../../test/reset-database.ts";
import { expectAllowedRoles, type Sessions, signInAll } from "../../../../test/roles.ts";
import { createTestApp } from "../../../../test/sign-in.ts";
import { testDatabaseUrl } from "../../../../test/test-database.ts";
import { createDb } from "../../../db/client.ts";

const { db, close } = createDb(testDatabaseUrl());
const TODAY = "2026-11-20";
const testApp = createTestApp(db, { today: () => TODAY });
let sessions: Sessions;

beforeAll(async () => {
  sessions = await signInAll(db, testApp);
});
beforeEach(() => resetDatabase(db));
afterAll(close);

async function ensureRate(rate: string, date = TODAY) {
  await testApp.app.request("/api/exchange-rates", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({ date, rate }),
  });
}

async function createPartner(
  kind: "customers" | "suppliers",
  rif: string,
  name: string,
): Promise<string> {
  const res = await testApp.app.request(`/api/${kind}`, {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({ rif, name }),
  });
  if (res.status === 201) {
    return ((await res.json()) as { id: string }).id;
  }
  const listRes = await testApp.app.request(`/api/${kind}`, { headers: sessions.admin });
  const list = (await listRes.json()) as { items: { id: string; rif: string }[] };
  const found = list.items.find((item) => item.rif === rif);
  if (!found) throw new Error(`Partner ${rif} not found`);
  return found.id;
}

async function createProduct(sku: string, salePriceMinor: number): Promise<string> {
  const res = await testApp.app.request("/api/products", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({
      sku,
      name: `Producto ${sku}`,
      unitOfMeasure: "UNIT",
      salePrice: { minorUnits: salePriceMinor, currency: "USD" },
      taxRate: "EXEMPT",
    }),
  });
  if (res.status !== 201) throw new Error(`Failed to create product ${sku}: ${res.status}`);
  return ((await res.json()) as { id: string }).id;
}

async function createGoodsReceipt(options: {
  supplierId: string;
  productId: string;
  currency: "USD" | "VES";
  quantity: string;
  unitCostMinor: number;
  supplierInvoiceNumber: string;
  controlNumber: string;
  documentDate?: string;
  issue: boolean;
}): Promise<{ id: string; totalMinor: number }> {
  const documentDate = options.documentDate ?? TODAY;
  const poRes = await testApp.app.request("/api/purchase-orders", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({
      supplierId: options.supplierId,
      currency: options.currency,
      documentDate,
      lines: [
        {
          productId: options.productId,
          quantity: options.quantity,
          unitCost: { minorUnits: options.unitCostMinor, currency: options.currency },
        },
      ],
    }),
  });
  const po = (await poRes.json()) as { id: string; lines: { id: string }[] };
  const poLine = po.lines[0];
  if (!poLine) throw new Error("Missing PO line");

  const issuePo = await testApp.app.request(`/api/purchase-orders/${po.id}/issue`, {
    method: "POST",
    headers: sessions.admin,
  });
  if (issuePo.status !== 200) throw new Error(`Issue PO failed: ${issuePo.status}`);

  const grRes = await testApp.app.request("/api/goods-receipts", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({
      purchaseOrderId: po.id,
      documentDate,
      supplierInvoiceNumber: options.supplierInvoiceNumber,
      controlNumber: options.controlNumber,
      lines: [
        {
          purchaseOrderLineId: poLine.id,
          quantity: options.quantity,
          unitCost: { minorUnits: options.unitCostMinor, currency: options.currency },
        },
      ],
    }),
  });
  const gr = (await grRes.json()) as { id: string; totals: { total: { minorUnits: number } } };
  if (!options.issue) {
    return { id: gr.id, totalMinor: gr.totals.total.minorUnits };
  }

  const issueGr = await testApp.app.request(`/api/goods-receipts/${gr.id}/issue`, {
    method: "POST",
    headers: sessions.admin,
  });
  if (issueGr.status !== 200) throw new Error(`Issue GR failed: ${issueGr.status}`);
  const issuedGr = (await issueGr.json()) as {
    id: string;
    totals: { total: { minorUnits: number } };
  };
  return { id: issuedGr.id, totalMinor: issuedGr.totals.total.minorUnits };
}

async function createInvoice(options: {
  customerId: string;
  productId: string;
  currency: "USD" | "VES";
  unitPriceUsdMinor: number;
  documentDate?: string;
  issue: boolean;
}): Promise<{ id: string; invoiceNumber: string | null; totalMinor: number }> {
  const documentDate = options.documentDate ?? TODAY;
  const soRes = await testApp.app.request("/api/sales-orders", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({
      customerId: options.customerId,
      documentDate,
      lines: [
        {
          productId: options.productId,
          quantity: "1",
          unitPrice: { minorUnits: options.unitPriceUsdMinor, currency: "USD" },
        },
      ],
    }),
  });
  const so = (await soRes.json()) as { id: string };

  const issueSo = await testApp.app.request(`/api/sales-orders/${so.id}/issue`, {
    method: "POST",
    headers: sessions.admin,
  });
  if (issueSo.status !== 200) throw new Error(`Issue SO failed: ${issueSo.status}`);

  const invRes = await testApp.app.request("/api/invoices", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({
      salesOrderId: so.id,
      currency: options.currency,
      documentDate,
    }),
  });
  const inv = (await invRes.json()) as {
    id: string;
    invoiceNumber: string | null;
    totals: { total: { minorUnits: number } };
  };
  if (!options.issue) {
    return { id: inv.id, invoiceNumber: null, totalMinor: inv.totals.total.minorUnits };
  }

  const issueInv = await testApp.app.request(`/api/invoices/${inv.id}/issue`, {
    method: "POST",
    headers: sessions.admin,
  });
  if (issueInv.status !== 200) throw new Error(`Issue invoice failed: ${issueInv.status}`);
  const issuedInv = (await issueInv.json()) as {
    id: string;
    invoiceNumber: string | null;
    totals: { total: { minorUnits: number } };
  };
  return {
    id: issuedInv.id,
    invoiceNumber: issuedInv.invoiceNumber,
    totalMinor: issuedInv.totals.total.minorUnits,
  };
}

describe("outstanding balances routes", () => {
  it("returns empty items and zero per-currency totals when nothing is outstanding", async () => {
    const [recRes, payRes] = await Promise.all([
      testApp.app.request("/api/outstanding-balances/receivable", { headers: sessions.admin }),
      testApp.app.request("/api/outstanding-balances/payable", { headers: sessions.admin }),
    ]);

    expect(recRes.status).toBe(200);
    expect(payRes.status).toBe(200);

    const expected: OutstandingBalancesResponse = {
      items: [],
      totals: {
        usd: { minorUnits: 0, currency: "USD" },
        ves: { minorUnits: 0, currency: "VES" },
      },
    };
    expect(await recRes.json()).toEqual(expected);
    expect(await payRes.json()).toEqual(expected);
  });

  it("computes receivable balances from issued invoices only, applies issued receipts, separates USD/VES totals, and omits settled invoices", async () => {
    await ensureRate("36.51085776");
    const supplierId = await createPartner(
      "suppliers",
      "J-30123456-1",
      "Distribuidora Andina, C.A.",
    );
    const customerId = await createPartner("customers", "J-40987654-3", "Abastos La Esquina, C.A.");
    const productId = await createProduct("OB-REC-1", 5684);

    // Stock up 10 units
    await createGoodsReceipt({
      supplierId,
      productId,
      currency: "USD",
      quantity: "10",
      unitCostMinor: 1000,
      supplierInvoiceNumber: "F-STOCK-01",
      controlNumber: "00-0001",
      issue: true,
    });

    // Draft invoice must NOT appear
    await createInvoice({
      customerId,
      productId,
      currency: "USD",
      unitPriceUsdMinor: 5000,
      issue: false,
    });

    // Invoice 00000001: $ 56.84 with issued receipt of $ 20.00 -> balance $ 36.84
    const usdInv = await createInvoice({
      customerId,
      productId,
      currency: "USD",
      unitPriceUsdMinor: 5684,
      issue: true,
    });
    expect(usdInv.invoiceNumber).toBe("00000001");

    // Issued receipt of $ 20.00
    const receiptRes = await testApp.app.request("/api/receipts", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({
        invoiceId: usdInv.id,
        documentDate: TODAY,
        currency: "USD",
        amountMinor: 2000,
      }),
    });
    const receipt = (await receiptRes.json()) as { id: string };
    await testApp.app.request(`/api/receipts/${receipt.id}/issue`, {
      method: "POST",
      headers: sessions.admin,
    });

    // Draft receipt of $ 10.00 must NOT reduce balance
    await testApp.app.request("/api/receipts", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({
        invoiceId: usdInv.id,
        documentDate: TODAY,
        currency: "USD",
        amountMinor: 1000,
      }),
    });

    // VES invoice: $ 36.84 * 36.51085776 = Bs. 1.345,06 (134506 minor units)
    const vesInv = await createInvoice({
      customerId,
      productId,
      currency: "VES",
      unitPriceUsdMinor: 3684,
      issue: true,
    });
    expect(vesInv.totalMinor).toBe(134506);

    // Fully settled invoice must NOT appear
    const settledInv = await createInvoice({
      customerId,
      productId,
      currency: "USD",
      unitPriceUsdMinor: 1500,
      issue: true,
    });
    const settleRes = await testApp.app.request("/api/receipts", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({
        invoiceId: settledInv.id,
        documentDate: TODAY,
        currency: "USD",
        amountMinor: 1500,
      }),
    });
    const settleReceipt = (await settleRes.json()) as { id: string };
    await testApp.app.request(`/api/receipts/${settleReceipt.id}/issue`, {
      method: "POST",
      headers: sessions.admin,
    });

    const res = await testApp.app.request("/api/outstanding-balances/receivable", {
      headers: sessions.sales,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as OutstandingBalancesResponse;

    expect(body.items).toHaveLength(2);
    expect(body.items.map((item) => item.id)).not.toContain(settledInv.id);

    const usdRow = body.items.find((item) => item.id === usdInv.id);
    expect(usdRow).toEqual({
      id: usdInv.id,
      documentNumber: "00000001",
      documentDate: TODAY,
      partner: {
        id: customerId,
        rif: "J-40987654-3",
        name: "Abastos La Esquina, C.A.",
      },
      currency: "USD",
      total: { minorUnits: 5684, currency: "USD" },
      outstandingBalance: { minorUnits: 3684, currency: "USD" },
    });

    const vesRow = body.items.find((item) => item.id === vesInv.id);
    expect(vesRow).toMatchObject({
      id: vesInv.id,
      documentNumber: "00000002",
      currency: "VES",
      total: { minorUnits: 134506, currency: "VES" },
      outstandingBalance: { minorUnits: 134506, currency: "VES" },
    });

    expect(body.totals).toEqual({
      usd: { minorUnits: 3684, currency: "USD" },
      ves: { minorUnits: 134506, currency: "VES" },
    });
  });

  it("computes payable balances from issued goods receipts only, separates USD/VES totals, and omits settled receipts", async () => {
    await ensureRate("36.50000000");
    const supplierId = await createPartner(
      "suppliers",
      "J-30123456-1",
      "Distribuidora Andina, C.A.",
    );
    const productId = await createProduct("OB-PAY-1", 5000);

    // Draft goods receipt must NOT appear
    await createGoodsReceipt({
      supplierId,
      productId,
      currency: "USD",
      quantity: "2",
      unitCostMinor: 1000,
      supplierInvoiceNumber: "F-DRAFT-01",
      controlNumber: "00-0100",
      issue: false,
    });

    // Issued USD goods receipt: $ 50.00, partial payment $ 15.00 -> balance $ 35.00
    const usdGr = await createGoodsReceipt({
      supplierId,
      productId,
      currency: "USD",
      quantity: "5",
      unitCostMinor: 1000,
      supplierInvoiceNumber: "F-USD-01",
      controlNumber: "00-0101",
      issue: true,
    });
    const payRes = await testApp.app.request("/api/payments", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({
        goodsReceiptId: usdGr.id,
        documentDate: TODAY,
        currency: "USD",
        amountMinor: 1500,
      }),
    });
    const payment = (await payRes.json()) as { id: string };
    await testApp.app.request(`/api/payments/${payment.id}/issue`, {
      method: "POST",
      headers: sessions.admin,
    });

    // Draft payment must NOT reduce balance
    await testApp.app.request("/api/payments", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({
        goodsReceiptId: usdGr.id,
        documentDate: TODAY,
        currency: "USD",
        amountMinor: 500,
      }),
    });

    // Issued VES goods receipt: Bs. 2.500,00 (250000 minor units)
    const vesGr = await createGoodsReceipt({
      supplierId,
      productId,
      currency: "VES",
      quantity: "1",
      unitCostMinor: 250000,
      supplierInvoiceNumber: "F-VES-01",
      controlNumber: "00-0102",
      issue: true,
    });

    // Fully settled goods receipt must NOT appear
    const settledGr = await createGoodsReceipt({
      supplierId,
      productId,
      currency: "USD",
      quantity: "1",
      unitCostMinor: 2000,
      supplierInvoiceNumber: "F-SETTLED-01",
      controlNumber: "00-0103",
      issue: true,
    });
    const settlePayRes = await testApp.app.request("/api/payments", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({
        goodsReceiptId: settledGr.id,
        documentDate: TODAY,
        currency: "USD",
        amountMinor: 2000,
      }),
    });
    const settlePay = (await settlePayRes.json()) as { id: string };
    await testApp.app.request(`/api/payments/${settlePay.id}/issue`, {
      method: "POST",
      headers: sessions.admin,
    });

    const res = await testApp.app.request("/api/outstanding-balances/payable", {
      headers: sessions.purchasing,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as OutstandingBalancesResponse;

    expect(body.items).toHaveLength(2);
    expect(body.items.map((item) => item.id)).not.toContain(settledGr.id);

    const usdRow = body.items.find((item) => item.id === usdGr.id);
    expect(usdRow).toEqual({
      id: usdGr.id,
      documentNumber: "F-USD-01",
      documentDate: TODAY,
      partner: {
        id: supplierId,
        rif: "J-30123456-1",
        name: "Distribuidora Andina, C.A.",
      },
      currency: "USD",
      total: { minorUnits: 5000, currency: "USD" },
      outstandingBalance: { minorUnits: 3500, currency: "USD" },
    });

    const vesRow = body.items.find((item) => item.id === vesGr.id);
    expect(vesRow).toMatchObject({
      id: vesGr.id,
      documentNumber: "F-VES-01",
      currency: "VES",
      total: { minorUnits: 250000, currency: "VES" },
      outstandingBalance: { minorUnits: 250000, currency: "VES" },
    });

    expect(body.totals).toEqual({
      usd: { minorUnits: 3500, currency: "USD" },
      ves: { minorUnits: 250000, currency: "VES" },
    });
  });

  it("enforces role matrix on GET /outstanding-balances/receivable (admin & sales only; 403 for purchasing & warehouse; 401 unauthenticated)", async () => {
    const unauth = await testApp.app.request("/api/outstanding-balances/receivable");
    expect(unauth.status).toBe(401);

    await expectAllowedRoles(
      testApp,
      sessions,
      { method: "GET", path: "/api/outstanding-balances/receivable" },
      RECEIVABLE_ROLES.read,
      200,
    );
  });

  it("enforces role matrix on GET /outstanding-balances/payable (admin & purchasing only; 403 for sales & warehouse; 401 unauthenticated)", async () => {
    const unauth = await testApp.app.request("/api/outstanding-balances/payable");
    expect(unauth.status).toBe(401);

    await expectAllowedRoles(
      testApp,
      sessions,
      { method: "GET", path: "/api/outstanding-balances/payable" },
      PAYABLE_ROLES.read,
      200,
    );
  });
});
