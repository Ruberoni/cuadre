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

  it("enforces role matrix on POST /api/sales-orders/{id}/issue and returns expected HTTP statuses", async () => {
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

    const createDraft = async (lines: unknown[]) => {
      const res = await testApp.app.request("/api/sales-orders", {
        method: "POST",
        headers: { ...sessions.sales, "content-type": "application/json" },
        body: JSON.stringify({
          customerId: customer.id,
          documentDate: "2026-11-17",
          lines,
        }),
      });
      expect(res.status).toBe(201);
      return (await res.json()) as { id: string };
    };

    const validLines = [
      {
        productId: product.id,
        quantity: "20",
        unitPrice: { minorUnits: 145, currency: "USD" },
      },
    ];

    // 404 for unknown ID
    const notFoundRes = await testApp.app.request(
      "/api/sales-orders/00000000-0000-7000-8000-000000000999/issue",
      { method: "POST", headers: sessions.sales },
    );
    expect(notFoundRes.status).toBe(404);
    expect(await notFoundRes.json()).toEqual({ code: "NOT_FOUND" });

    // 409 EMPTY_DOCUMENT for 0-line draft
    const emptyDraft = await createDraft([]);
    const emptyRes = await testApp.app.request(`/api/sales-orders/${emptyDraft.id}/issue`, {
      method: "POST",
      headers: sessions.sales,
    });
    expect(emptyRes.status).toBe(409);
    expect(await emptyRes.json()).toEqual({ code: "EMPTY_DOCUMENT" });

    // 409 MISSING_EXCHANGE_RATE with { code, date } when no rate exists
    const draftNoRate = await createDraft(validLines);
    const missingRateRes = await testApp.app.request(`/api/sales-orders/${draftNoRate.id}/issue`, {
      method: "POST",
      headers: sessions.sales,
    });
    expect(missingRateRes.status).toBe(409);
    expect(await missingRateRes.json()).toEqual({
      code: "MISSING_EXCHANGE_RATE",
      date: "2026-11-17",
    });

    // Seed BCV rate for 2026-11-17
    const rateRes = await testApp.app.request("/api/exchange-rates", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ date: "2026-11-17", rate: "36.5123" }),
    });
    expect(rateRes.status).toBe(201);

    // 401 unauthenticated and 403 for warehouse & purchasing
    const unauthRes = await testApp.app.request(`/api/sales-orders/${draftNoRate.id}/issue`, {
      method: "POST",
    });
    expect(unauthRes.status).toBe(401);

    for (const deniedRole of ["warehouse", "purchasing"] as const) {
      const deniedRes = await testApp.app.request(`/api/sales-orders/${draftNoRate.id}/issue`, {
        method: "POST",
        headers: sessions[deniedRole],
      });
      expect(deniedRes.status).toBe(403);
    }

    // 200 for sales
    const salesIssueRes = await testApp.app.request(`/api/sales-orders/${draftNoRate.id}/issue`, {
      method: "POST",
      headers: sessions.sales,
    });
    expect(salesIssueRes.status).toBe(200);
    const issuedBody = (await salesIssueRes.json()) as {
      status: string;
      frozenRate: string | null;
      vesTotalEquivalent: { minorUnits: number; currency: string } | null;
    };
    expect(issuedBody.status).toBe("ISSUED");
    expect(issuedBody.frozenRate).toBe("36.51230000");
    expect(issuedBody.vesTotalEquivalent).toEqual({ minorUnits: 105886, currency: "VES" });

    // 200 for admin on a fresh draft
    const adminDraft = await createDraft(validLines);
    const adminIssueRes = await testApp.app.request(`/api/sales-orders/${adminDraft.id}/issue`, {
      method: "POST",
      headers: sessions.admin,
    });
    expect(adminIssueRes.status).toBe(200);

    // 409 DOCUMENT_NOT_DRAFT on re-issue, PUT, and DELETE after issuing (AC #3)
    const reIssueRes = await testApp.app.request(`/api/sales-orders/${draftNoRate.id}/issue`, {
      method: "POST",
      headers: sessions.sales,
    });
    expect(reIssueRes.status).toBe(409);
    expect(await reIssueRes.json()).toEqual({ code: "DOCUMENT_NOT_DRAFT" });

    const putRes = await testApp.app.request(`/api/sales-orders/${draftNoRate.id}`, {
      method: "PUT",
      headers: { ...sessions.sales, "content-type": "application/json" },
      body: JSON.stringify({
        customerId: customer.id,
        documentDate: "2026-11-17",
        lines: validLines,
      }),
    });
    expect(putRes.status).toBe(409);
    expect(await putRes.json()).toEqual({ code: "DOCUMENT_NOT_DRAFT" });

    const deleteRes = await testApp.app.request(`/api/sales-orders/${draftNoRate.id}`, {
      method: "DELETE",
      headers: sessions.sales,
    });
    expect(deleteRes.status).toBe(409);
    expect(await deleteRes.json()).toEqual({ code: "DOCUMENT_NOT_DRAFT" });
  });
});
