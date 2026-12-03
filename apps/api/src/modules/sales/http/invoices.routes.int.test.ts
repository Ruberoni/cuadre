import { INVOICE_ROLES } from "@cuadre/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetDatabase } from "../../../../test/reset-database.ts";
import { expectAllowedRoles, type Sessions, signInAll } from "../../../../test/roles.ts";
import { createTestApp } from "../../../../test/sign-in.ts";
import { testDatabaseUrl } from "../../../../test/test-database.ts";
import { DEV_BUSINESS_ADDRESS, DEV_BUSINESS_NAME, DEV_BUSINESS_RIF } from "../../../config.ts";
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

describe("invoices HTTP routes", () => {
  it("enforces the role matrix on every route (PLAN → Roles, REVIEW item 6)", async () => {
    await testApp.app.request("/api/exchange-rates", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ date: TODAY, rate: "36.51230000" }),
    });

    const customerRes = await testApp.app.request("/api/customers", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ rif: "J-40987654-3", name: "Abastos La Esquina, C.A." }),
    });
    const customer = (await customerRes.json()) as { id: string };

    const supplierRes = await testApp.app.request("/api/suppliers", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ rif: "J-30123456-1", name: "Distribuidora Andina, C.A." }),
    });
    const supplier = (await supplierRes.json()) as { id: string };

    const productRes = await testApp.app.request("/api/products", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({
        sku: "HAR-PAN-1K",
        name: "Harina",
        unitOfMeasure: "UNIT",
        salePrice: { minorUnits: 145, currency: "USD" },
        taxRate: "EXEMPT",
      }),
    });
    const product = (await productRes.json()) as { id: string };

    // Stock up via purchase order + goods receipt
    const poRes = await testApp.app.request("/api/purchase-orders", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({
        supplierId: supplier.id,
        currency: "USD",
        documentDate: TODAY,
        lines: [
          {
            productId: product.id,
            quantity: "50",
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
        documentDate: TODAY,
        supplierInvoiceNumber: "F-0001",
        controlNumber: "00-0001",
        lines: [
          {
            purchaseOrderLineId: poLine0.id,
            quantity: "50",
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

    // Create & issue two sales orders (one for sales role, one for admin role)
    const createIssuedOrder = async () => {
      const soRes = await testApp.app.request("/api/sales-orders", {
        method: "POST",
        headers: { ...sessions.admin, "content-type": "application/json" },
        body: JSON.stringify({
          customerId: customer.id,
          documentDate: TODAY,
          lines: [
            {
              productId: product.id,
              quantity: "5",
              unitPrice: { minorUnits: 145, currency: "USD" },
            },
          ],
        }),
      });
      const so = (await soRes.json()) as { id: string };
      await testApp.app.request(`/api/sales-orders/${so.id}/issue`, {
        method: "POST",
        headers: sessions.admin,
      });
      return so.id;
    };

    const orderId1 = await createIssuedOrder();
    const orderId2 = await createIssuedOrder();

    const unauth = await testApp.app.request("/api/invoices", { method: "GET" });
    expect(unauth.status).toBe(401);

    // POST /api/invoices: purchasing and warehouse get 403
    for (const denied of ["purchasing", "warehouse"] as const) {
      const res = await testApp.app.request("/api/invoices", {
        method: "POST",
        headers: { ...sessions[denied], "content-type": "application/json" },
        body: JSON.stringify({ salesOrderId: orderId1, currency: "USD", documentDate: TODAY }),
      });
      expect(res.status).toBe(403);
    }

    // Allowed roles create invoices on separate orders
    const adminCreate = await testApp.app.request("/api/invoices", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ salesOrderId: orderId1, currency: "USD", documentDate: TODAY }),
    });
    expect(adminCreate.status).toBe(201);
    const inv1 = (await adminCreate.json()) as { id: string };

    const salesCreate = await testApp.app.request("/api/invoices", {
      method: "POST",
      headers: { ...sessions.sales, "content-type": "application/json" },
      body: JSON.stringify({ salesOrderId: orderId2, currency: "VES", documentDate: TODAY }),
    });
    expect(salesCreate.status).toBe(201);
    const inv2 = (await salesCreate.json()) as { id: string };

    await expectAllowedRoles(
      testApp,
      sessions,
      { method: "GET", path: "/api/invoices" },
      INVOICE_ROLES.read,
      200,
    );
    await expectAllowedRoles(
      testApp,
      sessions,
      { method: "GET", path: `/api/invoices/${inv1.id}` },
      INVOICE_ROLES.read,
      200,
    );
    await expectAllowedRoles(
      testApp,
      sessions,
      {
        method: "PUT",
        path: `/api/invoices/${inv1.id}`,
        body: { currency: "USD", documentDate: TODAY },
      },
      INVOICE_ROLES.write,
      200,
    );

    // Issue inv1 via sales, check 403 for purchasing/warehouse
    for (const denied of ["purchasing", "warehouse"] as const) {
      const res = await testApp.app.request(`/api/invoices/${inv1.id}/issue`, {
        method: "POST",
        headers: sessions[denied],
      });
      expect(res.status).toBe(403);
    }
    const issuedRes = await testApp.app.request(`/api/invoices/${inv1.id}/issue`, {
      method: "POST",
      headers: sessions.sales,
    });
    expect(issuedRes.status).toBe(200);
    const issuedBody = (await issuedRes.json()) as Record<string, unknown>;
    expect(issuedBody.invoiceNumber).toBe("00000001");
    expect("igtf" in issuedBody).toBe(false);
    expect(issuedBody.business).toEqual({
      name: DEV_BUSINESS_NAME,
      rif: DEV_BUSINESS_RIF,
      address: DEV_BUSINESS_ADDRESS,
    });

    const getIssued = await testApp.app.request(`/api/invoices/${inv1.id}`, {
      headers: sessions.sales,
    });
    expect(getIssued.status).toBe(200);
    expect(((await getIssued.json()) as { business: unknown }).business).toEqual({
      name: DEV_BUSINESS_NAME,
      rif: DEV_BUSINESS_RIF,
      address: DEV_BUSINESS_ADDRESS,
    });

    // Second issue, PUT, DELETE on issued invoice -> 409 DOCUMENT_NOT_DRAFT
    const reIssue = await testApp.app.request(`/api/invoices/${inv1.id}/issue`, {
      method: "POST",
      headers: sessions.admin,
    });
    expect(reIssue.status).toBe(409);
    expect(((await reIssue.json()) as { code: string }).code).toBe("DOCUMENT_NOT_DRAFT");

    const editIssued = await testApp.app.request(`/api/invoices/${inv1.id}`, {
      method: "PUT",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ currency: "VES", documentDate: TODAY }),
    });
    expect(editIssued.status).toBe(409);
    expect(((await editIssued.json()) as { code: string }).code).toBe("DOCUMENT_NOT_DRAFT");

    const deleteIssued = await testApp.app.request(`/api/invoices/${inv1.id}`, {
      method: "DELETE",
      headers: sessions.admin,
    });
    expect(deleteIssued.status).toBe(409);
    expect(((await deleteIssued.json()) as { code: string }).code).toBe("DOCUMENT_NOT_DRAFT");

    // DELETE draft inv2: 403 for denied roles, 204 for allowed role
    for (const denied of ["purchasing", "warehouse"] as const) {
      const res = await testApp.app.request(`/api/invoices/${inv2.id}`, {
        method: "DELETE",
        headers: sessions[denied],
      });
      expect(res.status).toBe(403);
    }
    const delDraft = await testApp.app.request(`/api/invoices/${inv2.id}`, {
      method: "DELETE",
      headers: sessions.sales,
    });
    expect(delDraft.status).toBe(204);
  });
});
