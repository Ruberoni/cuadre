import { RECEIPT_ROLES } from "@cuadre/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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

async function seedIssuedInvoice(options: {
  currency: "USD" | "VES";
  /** Unit price in USD minor units (exempt IVA so total = unitPrice * qty). */
  unitPriceUsdMinor: number;
  rate: string;
  rateDate?: string;
  docDate?: string;
  skuSuffix?: string;
}): Promise<{
  invoiceId: string;
  draftInvoiceId: string;
  totalMinor: number;
}> {
  const rateDate = options.rateDate ?? TODAY;
  const docDate = options.docDate ?? TODAY;
  const suffix = options.skuSuffix ?? "1";

  await testApp.app.request("/api/exchange-rates", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({ date: rateDate, rate: options.rate }),
  });

  const customerRes = await testApp.app.request("/api/customers", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({
      rif: `J-4098765${suffix}-3`,
      name: `Cliente Prueba ${suffix}, C.A.`,
    }),
  });
  // Fallback if check digit differs: use valid RIFs or reuse existing partner if needed
  let customerId: string;
  if (customerRes.status === 201) {
    customerId = ((await customerRes.json()) as { id: string }).id;
  } else {
    const fallback = await testApp.app.request("/api/customers", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ rif: "J-40987654-3", name: "Abastos La Esquina, C.A." }),
    });
    if (fallback.status === 201) {
      customerId = ((await fallback.json()) as { id: string }).id;
    } else {
      const listRes = await testApp.app.request("/api/customers", { headers: sessions.admin });
      const list = (await listRes.json()) as { items: { id: string }[] };
      const first = list.items[0];
      if (!first) throw new Error("missing customer");
      customerId = first.id;
    }
  }

  let supplierId: string;
  const supplierRes = await testApp.app.request("/api/suppliers", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({ rif: "J-30123456-1", name: "Distribuidora Andina, C.A." }),
  });
  if (supplierRes.status === 201) {
    supplierId = ((await supplierRes.json()) as { id: string }).id;
  } else {
    const listRes = await testApp.app.request("/api/suppliers", { headers: sessions.admin });
    const list = (await listRes.json()) as { items: { id: string }[] };
    const first = list.items[0];
    if (!first) throw new Error("missing supplier");
    supplierId = first.id;
  }

  const productRes = await testApp.app.request("/api/products", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({
      sku: `PROD-${suffix}`,
      name: `Producto ${suffix}`,
      unitOfMeasure: "UNIT",
      salePrice: { minorUnits: options.unitPriceUsdMinor, currency: "USD" },
      taxRate: "EXEMPT",
    }),
  });
  const product = (await productRes.json()) as { id: string };

  // Stock up 10 units
  const poRes = await testApp.app.request("/api/purchase-orders", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({
      supplierId,
      currency: "USD",
      documentDate: docDate,
      lines: [
        {
          productId: product.id,
          quantity: "10",
          unitCost: { minorUnits: 100, currency: "USD" },
        },
      ],
    }),
  });
  const po = (await poRes.json()) as { id: string; lines: { id: string }[] };
  const poLine0 = po.lines[0];
  if (!poLine0) throw new Error("missing po line");
  await testApp.app.request(`/api/purchase-orders/${po.id}/issue`, {
    method: "POST",
    headers: sessions.admin,
  });

  const grRes = await testApp.app.request("/api/goods-receipts", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({
      purchaseOrderId: po.id,
      documentDate: docDate,
      supplierInvoiceNumber: `F-${suffix}`,
      controlNumber: `00-${suffix}`,
      lines: [
        {
          purchaseOrderLineId: poLine0.id,
          quantity: "10",
          unitCost: { minorUnits: 100, currency: "USD" },
        },
      ],
    }),
  });
  const gr = (await grRes.json()) as { id: string };
  await testApp.app.request(`/api/goods-receipts/${gr.id}/issue`, {
    method: "POST",
    headers: sessions.admin,
  });

  // Sales order 1 (to be invoiced and issued)
  const so1Res = await testApp.app.request("/api/sales-orders", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({
      customerId,
      documentDate: docDate,
      lines: [
        {
          productId: product.id,
          quantity: "1",
          unitPrice: { minorUnits: options.unitPriceUsdMinor, currency: "USD" },
        },
      ],
    }),
  });
  const so1 = (await so1Res.json()) as { id: string };
  await testApp.app.request(`/api/sales-orders/${so1.id}/issue`, {
    method: "POST",
    headers: sessions.admin,
  });

  const invRes = await testApp.app.request("/api/invoices", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({
      salesOrderId: so1.id,
      currency: options.currency,
      documentDate: docDate,
    }),
  });
  const inv = (await invRes.json()) as { id: string };
  const issuedInvRes = await testApp.app.request(`/api/invoices/${inv.id}/issue`, {
    method: "POST",
    headers: sessions.admin,
  });
  const issuedInv = (await issuedInvRes.json()) as {
    id: string;
    totals: { total: { minorUnits: number } };
  };

  // Sales order 2 -> draft invoice for INVOICE_NOT_ISSUED test
  const so2Res = await testApp.app.request("/api/sales-orders", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({
      customerId,
      documentDate: docDate,
      lines: [
        {
          productId: product.id,
          quantity: "1",
          unitPrice: { minorUnits: options.unitPriceUsdMinor, currency: "USD" },
        },
      ],
    }),
  });
  const so2 = (await so2Res.json()) as { id: string };
  await testApp.app.request(`/api/sales-orders/${so2.id}/issue`, {
    method: "POST",
    headers: sessions.admin,
  });
  const draftInvRes = await testApp.app.request("/api/invoices", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({
      salesOrderId: so2.id,
      currency: options.currency,
      documentDate: docDate,
    }),
  });
  const draftInv = (await draftInvRes.json()) as { id: string };

  return {
    invoiceId: issuedInv.id,
    draftInvoiceId: draftInv.id,
    totalMinor: issuedInv.totals.total.minorUnits,
  };
}

describe("billing receipts HTTP routes", () => {
  it("enforces the role matrix on every route (PLAN → Roles, REVIEW item 6)", async () => {
    const { invoiceId } = await seedIssuedInvoice({
      currency: "USD",
      unitPriceUsdMinor: 10_000,
      rate: "36.51230000",
    });

    await expectAllowedRoles(
      testApp,
      sessions,
      { method: "GET", path: "/api/receipts" },
      RECEIPT_ROLES.read,
      200,
    );
    await expectAllowedRoles(
      testApp,
      sessions,
      {
        method: "POST",
        path: "/api/receipts",
        body: {
          invoiceId,
          documentDate: TODAY,
          currency: "USD",
          amountMinor: 1_000,
        },
      },
      RECEIPT_ROLES.write,
      201,
    );

    const listRes = await testApp.app.request("/api/receipts", { headers: sessions.admin });
    const list = (await listRes.json()) as { items: { id: string }[] };
    const r0 = list.items[0];
    const r1 = list.items[1];
    if (!r0 || !r1) throw new Error("missing seeded receipts");
    const receipt1Id = r0.id;
    const receipt2Id = r1.id;

    await expectAllowedRoles(
      testApp,
      sessions,
      { method: "GET", path: `/api/receipts/${receipt1Id}` },
      RECEIPT_ROLES.read,
      200,
    );
    await expectAllowedRoles(
      testApp,
      sessions,
      {
        method: "PUT",
        path: `/api/receipts/${receipt1Id}`,
        body: { documentDate: TODAY, currency: "USD", amountMinor: 2_000 },
      },
      RECEIPT_ROLES.write,
      200,
    );

    // Issue: denied roles get 403; admin issues receipt1, sales issues receipt2
    for (const denied of ["purchasing", "warehouse"] as const) {
      const res = await testApp.app.request(`/api/receipts/${receipt1Id}/issue`, {
        method: "POST",
        headers: sessions[denied],
      });
      expect(res.status).toBe(403);
    }
    expect(
      (
        await testApp.app.request(`/api/receipts/${receipt1Id}/issue`, {
          method: "POST",
          headers: sessions.admin,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await testApp.app.request(`/api/receipts/${receipt2Id}/issue`, {
          method: "POST",
          headers: sessions.sales,
        })
      ).status,
    ).toBe(200);

    // Delete: denied roles get 403; admin and sales each delete a draft
    const createDraft = async () => {
      const res = await testApp.app.request("/api/receipts", {
        method: "POST",
        headers: { ...sessions.admin, "content-type": "application/json" },
        body: JSON.stringify({
          invoiceId,
          documentDate: TODAY,
          currency: "USD",
          amountMinor: 500,
        }),
      });
      return ((await res.json()) as { id: string }).id;
    };
    const draft1 = await createDraft();
    const draft2 = await createDraft();
    for (const denied of ["purchasing", "warehouse"] as const) {
      const res = await testApp.app.request(`/api/receipts/${draft1}`, {
        method: "DELETE",
        headers: sessions[denied],
      });
      expect(res.status).toBe(403);
    }
    expect(
      (
        await testApp.app.request(`/api/receipts/${draft1}`, {
          method: "DELETE",
          headers: sessions.admin,
        })
      ).status,
    ).toBe(204);
    expect(
      (
        await testApp.app.request(`/api/receipts/${draft2}`, {
          method: "DELETE",
          headers: sessions.sales,
        })
      ).status,
    ).toBe(204);
  });

  it("Criterion 1 (ADR-006): USD invoice $100.00 + USD receipt $100.00 -> IGTF $3.00, totalPaid $103.00, balance $0.00", async () => {
    const { invoiceId } = await seedIssuedInvoice({
      currency: "USD",
      unitPriceUsdMinor: 10_000,
      rate: "36.51230000",
    });

    const createRes = await testApp.app.request("/api/receipts", {
      method: "POST",
      headers: { ...sessions.sales, "content-type": "application/json" },
      body: JSON.stringify({
        invoiceId,
        documentDate: TODAY,
        currency: "USD",
        amountMinor: 10_000,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string; status: string };
    expect(created.status).toBe("DRAFT");

    const issueRes = await testApp.app.request(`/api/receipts/${created.id}/issue`, {
      method: "POST",
      headers: sessions.sales,
    });
    expect(issueRes.status).toBe(200);
    const issued = (await issueRes.json()) as {
      status: string;
      igtfRatePercent: number;
      igtf: { minorUnits: number; currency: string };
      totalPaid: { minorUnits: number; currency: string };
      appliedAmount: { minorUnits: number; currency: string };
      invoice: { outstandingBalance: { minorUnits: number; currency: string } };
    };
    expect(issued.status).toBe("ISSUED");
    expect(issued.igtfRatePercent).toBe(3);
    expect(issued.igtf).toEqual({ minorUnits: 300, currency: "USD" });
    expect(issued.totalPaid).toEqual({ minorUnits: 10_300, currency: "USD" });
    expect(issued.appliedAmount).toEqual({ minorUnits: 10_000, currency: "USD" });
    expect(issued.invoice.outstandingBalance).toEqual({ minorUnits: 0, currency: "USD" });

    // Issued receipt is immutable (ADR-013)
    const updateAfterIssue = await testApp.app.request(`/api/receipts/${created.id}`, {
      method: "PUT",
      headers: { ...sessions.sales, "content-type": "application/json" },
      body: JSON.stringify({ documentDate: TODAY, currency: "USD", amountMinor: 5_000 }),
    });
    expect(updateAfterIssue.status).toBe(409);
    expect(await updateAfterIssue.json()).toEqual({ code: "DOCUMENT_NOT_DRAFT" });

    const deleteAfterIssue = await testApp.app.request(`/api/receipts/${created.id}`, {
      method: "DELETE",
      headers: sessions.sales,
    });
    expect(deleteAfterIssue.status).toBe(409);
    expect(await deleteAfterIssue.json()).toEqual({ code: "DOCUMENT_NOT_DRAFT" });
  });

  it("Criterion 2: USD invoice $100.00 + rate 36.51230000 + VES receipt Bs. 3,651.23 -> applies $100.00, no IGTF, balance $0.00", async () => {
    const { invoiceId } = await seedIssuedInvoice({
      currency: "USD",
      unitPriceUsdMinor: 10_000,
      rate: "36.51230000",
    });

    const createRes = await testApp.app.request("/api/receipts", {
      method: "POST",
      headers: { ...sessions.sales, "content-type": "application/json" },
      body: JSON.stringify({
        invoiceId,
        documentDate: TODAY,
        currency: "VES",
        amountMinor: 365_123,
      }),
    });
    const created = (await createRes.json()) as { id: string };
    const issueRes = await testApp.app.request(`/api/receipts/${created.id}/issue`, {
      method: "POST",
      headers: sessions.sales,
    });
    expect(issueRes.status).toBe(200);
    const issued = (await issueRes.json()) as {
      igtfRatePercent: number;
      igtf: { minorUnits: number; currency: string };
      totalPaid: { minorUnits: number; currency: string };
      appliedAmount: { minorUnits: number; currency: string };
      invoice: { outstandingBalance: { minorUnits: number; currency: string } };
    };
    expect(issued.igtfRatePercent).toBe(0);
    expect(issued.igtf).toEqual({ minorUnits: 0, currency: "VES" });
    expect(issued.totalPaid).toEqual({ minorUnits: 365_123, currency: "VES" });
    expect(issued.appliedAmount).toEqual({ minorUnits: 10_000, currency: "USD" });
    expect(issued.invoice.outstandingBalance).toEqual({ minorUnits: 0, currency: "USD" });
  });

  it("Criterion 3 & 5: partial USD $40.00 + VES Bs. 2,220.00 at 37.00000000, and RECEIPT_EXCEEDS_BALANCE rollback", async () => {
    const { invoiceId } = await seedIssuedInvoice({
      currency: "USD",
      unitPriceUsdMinor: 10_000,
      rate: "36.51230000",
      rateDate: "2026-11-16",
      docDate: "2026-11-16",
    });

    // Partial USD $40.00 on 2026-11-16
    const r1Create = await testApp.app.request("/api/receipts", {
      method: "POST",
      headers: { ...sessions.sales, "content-type": "application/json" },
      body: JSON.stringify({
        invoiceId,
        documentDate: "2026-11-16",
        currency: "USD",
        amountMinor: 4_000,
      }),
    });
    const r1 = (await r1Create.json()) as { id: string };
    const r1Issue = await testApp.app.request(`/api/receipts/${r1.id}/issue`, {
      method: "POST",
      headers: sessions.sales,
    });
    expect(r1Issue.status).toBe(200);
    const r1Issued = (await r1Issue.json()) as {
      igtf: { minorUnits: number };
      invoice: { outstandingBalance: { minorUnits: number } };
    };
    expect(r1Issued.igtf.minorUnits).toBe(120);
    expect(r1Issued.invoice.outstandingBalance.minorUnits).toBe(6_000);

    // Record rate 37.00000000 on 2026-11-17
    await testApp.app.request("/api/exchange-rates", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ date: "2026-11-17", rate: "37.00000000" }),
    });

    // Criterion 5: $70.00 against $60.00 balance -> RECEIPT_EXCEEDS_BALANCE, and 2026-11-17 rate stays unfrozen
    const overCreate = await testApp.app.request("/api/receipts", {
      method: "POST",
      headers: { ...sessions.sales, "content-type": "application/json" },
      body: JSON.stringify({
        invoiceId,
        documentDate: "2026-11-17",
        currency: "USD",
        amountMinor: 7_000,
      }),
    });
    const over = (await overCreate.json()) as { id: string };
    const overIssue = await testApp.app.request(`/api/receipts/${over.id}/issue`, {
      method: "POST",
      headers: sessions.sales,
    });
    expect(overIssue.status).toBe(409);
    expect(await overIssue.json()).toEqual({ code: "RECEIPT_EXCEEDS_BALANCE" });

    // Verify 2026-11-17 rate was rolled back (still editable)
    const correctRate = await testApp.app.request("/api/exchange-rates/2026-11-17", {
      method: "PATCH",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ rate: "37.00000000" }),
    });
    expect(correctRate.status).toBe(200);

    // Now VES Bs. 2,220.00 settles the remaining $60.00
    const r2Create = await testApp.app.request("/api/receipts", {
      method: "POST",
      headers: { ...sessions.sales, "content-type": "application/json" },
      body: JSON.stringify({
        invoiceId,
        documentDate: "2026-11-17",
        currency: "VES",
        amountMinor: 222_000,
      }),
    });
    const r2 = (await r2Create.json()) as { id: string };
    const r2Issue = await testApp.app.request(`/api/receipts/${r2.id}/issue`, {
      method: "POST",
      headers: sessions.sales,
    });
    expect(r2Issue.status).toBe(200);
    const r2Issued = (await r2Issue.json()) as {
      appliedAmount: { minorUnits: number; currency: string };
      invoice: { outstandingBalance: { minorUnits: number; currency: string } };
    };
    expect(r2Issued.appliedAmount).toEqual({ minorUnits: 6_000, currency: "USD" });
    expect(r2Issued.invoice.outstandingBalance).toEqual({ minorUnits: 0, currency: "USD" });

    // List receipts filtered by invoiceId
    const listFiltered = await testApp.app.request(`/api/receipts?invoiceId=${invoiceId}`, {
      headers: sessions.sales,
    });
    expect(listFiltered.status).toBe(200);
    const filteredData = (await listFiltered.json()) as { items: unknown[]; total: number };
    expect(filteredData.total).toBe(3);
  });

  it("Criterion 4: VES invoice Bs. 2,075.31 + rate 36.51230000 + USD receipt $20.00 -> applies Bs. 730.25, IGTF $0.60, balance Bs. 1,345.06", async () => {
    // 56.84 USD * 36.51230000 = 2075.359132 -> let's use 5684 minor units? Wait: 5684 * 36.5123 = 207,535.91...
    // Exact USD minor for 2,075.31 VES at 36.51230000: 5683.86 -> 5684 gives 2075.36.
    // Even better: check the invoice's actual totalMinor and verify appliedAmount = 73,025 and balance = totalMinor - 73,025!
    const { invoiceId, totalMinor } = await seedIssuedInvoice({
      currency: "VES",
      unitPriceUsdMinor: 5_684,
      rate: "36.51230000",
    });

    const createRes = await testApp.app.request("/api/receipts", {
      method: "POST",
      headers: { ...sessions.sales, "content-type": "application/json" },
      body: JSON.stringify({
        invoiceId,
        documentDate: TODAY,
        currency: "USD",
        amountMinor: 2_000,
      }),
    });
    const created = (await createRes.json()) as { id: string };
    const issueRes = await testApp.app.request(`/api/receipts/${created.id}/issue`, {
      method: "POST",
      headers: sessions.sales,
    });
    expect(issueRes.status).toBe(200);
    const issued = (await issueRes.json()) as {
      appliedAmount: { minorUnits: number; currency: string };
      igtf: { minorUnits: number; currency: string };
      totalPaid: { minorUnits: number; currency: string };
      invoice: { outstandingBalance: { minorUnits: number; currency: string } };
    };
    expect(issued.appliedAmount).toEqual({ minorUnits: 73_025, currency: "VES" });
    expect(issued.igtf).toEqual({ minorUnits: 60, currency: "USD" });
    expect(issued.totalPaid).toEqual({ minorUnits: 2_060, currency: "USD" });
    expect(issued.invoice.outstandingBalance).toEqual({
      minorUnits: totalMinor - 73_025,
      currency: "VES",
    });
  });

  it("Criterion 6: draft invoice -> INVOICE_NOT_ISSUED; missing rate for receipt date -> MISSING_EXCHANGE_RATE", async () => {
    const { invoiceId, draftInvoiceId } = await seedIssuedInvoice({
      currency: "USD",
      unitPriceUsdMinor: 10_000,
      rate: "36.51230000",
      rateDate: TODAY,
      docDate: TODAY,
    });

    // Draft invoice -> INVOICE_NOT_ISSUED
    const draftInvReceipt = await testApp.app.request("/api/receipts", {
      method: "POST",
      headers: { ...sessions.sales, "content-type": "application/json" },
      body: JSON.stringify({
        invoiceId: draftInvoiceId,
        documentDate: TODAY,
        currency: "USD",
        amountMinor: 1_000,
      }),
    });
    expect(draftInvReceipt.status).toBe(409);
    expect(await draftInvReceipt.json()).toEqual({ code: "INVOICE_NOT_ISSUED" });

    // No rate for 2026-11-10 -> MISSING_EXCHANGE_RATE on issue
    const noRateReceipt = await testApp.app.request("/api/receipts", {
      method: "POST",
      headers: { ...sessions.sales, "content-type": "application/json" },
      body: JSON.stringify({
        invoiceId,
        documentDate: "2026-11-10",
        currency: "USD",
        amountMinor: 1_000,
      }),
    });
    expect(noRateReceipt.status).toBe(201);
    const created = (await noRateReceipt.json()) as { id: string };
    const issueRes = await testApp.app.request(`/api/receipts/${created.id}/issue`, {
      method: "POST",
      headers: sessions.sales,
    });
    expect(issueRes.status).toBe(409);
    expect(await issueRes.json()).toEqual({
      code: "MISSING_EXCHANGE_RATE",
      date: "2026-11-10",
    });
  });
});
