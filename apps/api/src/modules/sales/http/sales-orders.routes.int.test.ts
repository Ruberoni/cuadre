import { SALES_ORDER_ROLES } from "@cuadre/contracts";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetDatabase } from "../../../../test/reset-database.ts";
import { expectAllowedRoles, signInAll } from "../../../../test/roles.ts";
import { createTestApp } from "../../../../test/sign-in.ts";
import { testDatabaseUrl } from "../../../../test/test-database.ts";
import { createDb } from "../../../db/client.ts";

const { db, close } = createDb(testDatabaseUrl());
const TODAY = "2026-11-24";

beforeEach(() => resetDatabase(db));
afterAll(close);

describe("sales-orders HTTP routes", () => {
  it("enforces the role matrix on every route (PLAN → Roles, REVIEW item 6)", async () => {
    const testApp = createTestApp(db, { today: () => TODAY });
    const sessions = await signInAll(db, testApp);

    const customerRes = await testApp.app.request("/api/customers", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ rif: "J-40987654-3", name: "Abastos La Esquina, C.A." }),
    });
    const customer = (await customerRes.json()) as { id: string };

    const productRes = await testApp.app.request("/api/products", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({
        sku: "HAR-PAN-1K",
        name: "Harina",
        unitOfMeasure: "BULK",
        salePrice: { minorUnits: 145, currency: "USD" },
        taxRate: "EXEMPT",
      }),
    });
    const product = (await productRes.json()) as { id: string };

    const unauth = await testApp.app.request("/api/sales-orders", { method: "GET" });
    expect(unauth.status).toBe(401);

    const payload = {
      customerId: customer.id,
      documentDate: TODAY,
      lines: [
        {
          productId: product.id,
          quantity: "10",
          unitPrice: { minorUnits: 145, currency: "USD" },
        },
      ],
    };

    await expectAllowedRoles(
      testApp,
      sessions,
      { method: "POST", path: "/api/sales-orders", body: payload },
      SALES_ORDER_ROLES.write,
      201,
    );

    const listRes = await testApp.app.request("/api/sales-orders", {
      method: "GET",
      headers: sessions.sales,
    });
    const listBody = (await listRes.json()) as { items: { id: string }[] };
    const orderId = listBody.items[0]?.id;
    if (!orderId) throw new Error("expected created order");

    await expectAllowedRoles(
      testApp,
      sessions,
      { method: "GET", path: "/api/sales-orders" },
      SALES_ORDER_ROLES.read,
      200,
    );

    await expectAllowedRoles(
      testApp,
      sessions,
      { method: "GET", path: `/api/sales-orders/${orderId}` },
      SALES_ORDER_ROLES.read,
      200,
    );

    await expectAllowedRoles(
      testApp,
      sessions,
      { method: "PUT", path: `/api/sales-orders/${orderId}`, body: payload },
      SALES_ORDER_ROLES.write,
      200,
    );

    // Non-write roles get 403 on DELETE; write role deletes once -> 204
    const deniedOnDelete = await testApp.app.request(`/api/sales-orders/${orderId}`, {
      method: "DELETE",
      headers: sessions.warehouse,
    });
    expect(deniedOnDelete.status).toBe(403);

    const purchasingDelete = await testApp.app.request(`/api/sales-orders/${orderId}`, {
      method: "DELETE",
      headers: sessions.purchasing,
    });
    expect(purchasingDelete.status).toBe(403);

    const deleteOk = await testApp.app.request(`/api/sales-orders/${orderId}`, {
      method: "DELETE",
      headers: sessions.sales,
    });
    expect(deleteOk.status).toBe(204);
  });

  it("returns 400 VALIDATION_ERROR with field issues for $0.00 unitPrice and future DocumentDate", async () => {
    const testApp = createTestApp(db, { today: () => TODAY });
    const sessions = await signInAll(db, testApp);

    const customerRes = await testApp.app.request("/api/customers", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ rif: "J-40987654-3", name: "Abastos La Esquina, C.A." }),
    });
    const customer = (await customerRes.json()) as { id: string };

    const productRes = await testApp.app.request("/api/products", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({
        sku: "ACE-GIR-1L",
        name: "Aceite",
        unitOfMeasure: "UNIT",
        salePrice: { minorUnits: 250, currency: "USD" },
        taxRate: "GENERAL",
      }),
    });
    const product = (await productRes.json()) as { id: string };

    const badRes = await testApp.app.request("/api/sales-orders", {
      method: "POST",
      headers: { ...sessions.sales, "content-type": "application/json" },
      body: JSON.stringify({
        customerId: customer.id,
        documentDate: "2026-11-25",
        lines: [
          {
            productId: product.id,
            quantity: "10",
            unitPrice: { minorUnits: 0, currency: "USD" },
          },
        ],
      }),
    });
    expect(badRes.status).toBe(400);
    expect(await badRes.json()).toEqual({
      code: "VALIDATION_ERROR",
      issues: [
        { field: "documentDate", code: "DOCUMENT_DATE_IN_FUTURE" },
        { field: "lines.0.unitPrice", code: "NOT_POSITIVE" },
      ],
    });
  });
});
