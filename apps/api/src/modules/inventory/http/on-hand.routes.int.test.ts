import { ROLES } from "@cuadre/contracts";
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

describe("GET /api/inventory/on-hand", () => {
  it("allows every role and rejects unauthenticated callers", async () => {
    const testApp = createTestApp(db, { today: () => TODAY });
    const sessions = await signInAll(db, testApp);

    const unauth = await testApp.app.request("/api/inventory/on-hand", { method: "GET" });
    expect(unauth.status).toBe(401);

    await expectAllowedRoles(
      testApp,
      sessions,
      { method: "GET", path: "/api/inventory/on-hand" },
      ROLES,
      200,
    );
  });

  it("returns current on-hand balances after an issued goods receipt", async () => {
    const testApp = createTestApp(db, { today: () => TODAY });
    const sessions = await signInAll(db, testApp);

    const supplierRes = await testApp.app.request("/api/suppliers", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ rif: "J-30123456-1", name: "Distribuidora Andina" }),
    });
    const supplier = (await supplierRes.json()) as { id: string };

    const productRes = await testApp.app.request("/api/products", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({
        sku: "ACE-GIR-1L",
        name: "Aceite de girasol 1 L",
        unitOfMeasure: "UNIT",
        salePrice: { minorUnits: 250, currency: "USD" },
        taxRate: "GENERAL",
      }),
    });
    const product = (await productRes.json()) as { id: string };

    await testApp.app.request("/api/exchange-rates", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ date: TODAY, rate: "36.5" }),
    });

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
            quantity: "5",
            unitCost: { minorUnits: 180, currency: "USD" },
          },
        ],
      }),
    });
    const po = (await poRes.json()) as { id: string; lines: { id: string }[] };
    await testApp.app.request(`/api/purchase-orders/${po.id}/issue`, {
      method: "POST",
      headers: sessions.admin,
    });

    const grRes = await testApp.app.request("/api/goods-receipts", {
      method: "POST",
      headers: { ...sessions.warehouse, "content-type": "application/json" },
      body: JSON.stringify({
        purchaseOrderId: po.id,
        documentDate: TODAY,
        supplierInvoiceNumber: "F-0001",
        controlNumber: "00-0001",
        lines: [
          {
            purchaseOrderLineId: po.lines[0]?.id,
            quantity: "5",
            unitCost: { minorUnits: 180, currency: "USD" },
          },
        ],
      }),
    });
    const gr = (await grRes.json()) as { id: string };
    await testApp.app.request(`/api/goods-receipts/${gr.id}/issue`, {
      method: "POST",
      headers: sessions.warehouse,
    });

    const onHandRes = await testApp.app.request("/api/inventory/on-hand", {
      method: "GET",
      headers: sessions.sales,
    });
    expect(onHandRes.status).toBe(200);
    expect(await onHandRes.json()).toEqual({
      items: [{ productId: product.id, onHand: "5" }],
    });
  });
});
