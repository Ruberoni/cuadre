import { PAYMENT_ROLES, type Role } from "@cuadre/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createIssuedGoodsReceipt } from "../../../../test/goods-receipt-fixture.ts";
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

async function postJson(path: string, headers: Record<string, string>, body: unknown) {
  return testApp.app.request(path, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function createDraftPayment(
  headers: Record<string, string>,
  goodsReceiptId: string,
  overrides: Partial<{ documentDate: string; currency: "USD" | "VES"; amountMinor: number }> = {},
): Promise<{
  id: string;
  appliedAmount: unknown;
  goodsReceipt: { outstandingBalance: { minorUnits: number; currency: string } | null };
}> {
  const response = await postJson("/api/payments", headers, {
    goodsReceiptId,
    documentDate: overrides.documentDate ?? TODAY,
    currency: overrides.currency ?? "USD",
    amountMinor: overrides.amountMinor ?? 10_000,
  });
  expect(response.status).toBe(201);
  return (await response.json()) as {
    id: string;
    appliedAmount: unknown;
    goodsReceipt: { outstandingBalance: { minorUnits: number; currency: string } | null };
  };
}

async function issuePayment(headers: Record<string, string>, id: string) {
  return testApp.app.request(`/api/payments/${id}/issue`, { method: "POST", headers });
}

async function outstandingBalanceOf(headers: Record<string, string>, goodsReceiptId: string) {
  const response = await testApp.app.request(`/api/goods-receipts/${goodsReceiptId}`, {
    headers,
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    outstandingBalance: { minorUnits: number; currency: string } | null;
  };
  return body.outstandingBalance;
}

describe("billing payments (use cases, roles and acceptance criteria)", () => {
  it("allows exactly admin and purchasing on each payment route (PLAN → Roles)", async () => {
    const { goodsReceiptId } = await createIssuedGoodsReceipt(testApp, sessions.admin);

    await expectAllowedRoles(
      testApp,
      sessions,
      { method: "GET", path: "/api/payments" },
      PAYMENT_ROLES.read,
      200,
    );
    await expectAllowedRoles(
      testApp,
      sessions,
      {
        method: "POST",
        path: "/api/payments",
        body: {
          goodsReceiptId,
          documentDate: TODAY,
          currency: "USD",
          amountMinor: 1_000,
        },
      },
      PAYMENT_ROLES.write,
      201,
    );

    const draft = await createDraftPayment(sessions.admin, goodsReceiptId);
    await expectAllowedRoles(
      testApp,
      sessions,
      { method: "GET", path: `/api/payments/${draft.id}` },
      PAYMENT_ROLES.read,
      200,
    );
    await expectAllowedRoles(
      testApp,
      sessions,
      {
        method: "PUT",
        path: `/api/payments/${draft.id}`,
        body: { documentDate: TODAY, currency: "USD", amountMinor: 2_000 },
      },
      PAYMENT_ROLES.write,
      200,
    );

    const denied: readonly Role[] = ["sales", "warehouse"];
    for (const role of denied) {
      const draftForDelete = await createDraftPayment(sessions.admin, goodsReceiptId);
      const deleteRes = await testApp.app.request(`/api/payments/${draftForDelete.id}`, {
        method: "DELETE",
        headers: sessions[role],
      });
      expect(deleteRes.status).toBe(403);

      const draftForIssue = await createDraftPayment(sessions.admin, goodsReceiptId, {
        amountMinor: 1_000,
      });
      const issueRes = await issuePayment(sessions[role], draftForIssue.id);
      expect(issueRes.status).toBe(403);
    }

    for (const role of PAYMENT_ROLES.write) {
      const draftForDelete = await createDraftPayment(sessions.admin, goodsReceiptId);
      const deleteRes = await testApp.app.request(`/api/payments/${draftForDelete.id}`, {
        method: "DELETE",
        headers: sessions[role],
      });
      expect(deleteRes.status).toBe(204);

      const draftForIssue = await createDraftPayment(sessions.admin, goodsReceiptId, {
        amountMinor: 1_000,
      });
      const issueRes = await issuePayment(sessions[role], draftForIssue.id);
      expect(issueRes.status).toBe(200);
    }
  });

  it("Criterion 1 & 2: USD receipt $226.00, USD payment $100.00 -> balance $126.00; VES Bs. 4,600.55 at 36.51230000 -> applies $126.00, balance $0.00; Σ applied + balance = total", async () => {
    const { goodsReceiptId, totalMinor } = await createIssuedGoodsReceipt(testApp, sessions.admin);
    expect(totalMinor).toBe(22_600);

    const first = await createDraftPayment(sessions.purchasing, goodsReceiptId, {
      amountMinor: 10_000,
    });
    const firstIssue = await issuePayment(sessions.purchasing, first.id);
    expect(firstIssue.status).toBe(200);
    const firstIssued = (await firstIssue.json()) as {
      appliedAmount: { minorUnits: number; currency: string } | null;
      goodsReceipt: { outstandingBalance: { minorUnits: number; currency: string } | null };
      igtf?: unknown;
      totalPaid?: unknown;
    };
    expect(firstIssued.appliedAmount).toEqual({ minorUnits: 10_000, currency: "USD" });
    expect(firstIssued.goodsReceipt.outstandingBalance).toEqual({
      minorUnits: 12_600,
      currency: "USD",
    });
    // No IGTF on payments (ADR-006): there is no IGTF or total-paid field at all.
    expect(firstIssued.igtf).toBeUndefined();
    expect(firstIssued.totalPaid).toBeUndefined();
    expect(await outstandingBalanceOf(sessions.admin, goodsReceiptId)).toEqual({
      minorUnits: 12_600,
      currency: "USD",
    });

    const second = await createDraftPayment(sessions.purchasing, goodsReceiptId, {
      currency: "VES",
      amountMinor: 460_055,
    });
    const secondIssue = await issuePayment(sessions.purchasing, second.id);
    expect(secondIssue.status).toBe(200);
    const secondIssued = (await secondIssue.json()) as {
      appliedAmount: { minorUnits: number; currency: string } | null;
      goodsReceipt: { outstandingBalance: { minorUnits: number; currency: string } | null };
    };
    expect(secondIssued.appliedAmount).toEqual({ minorUnits: 12_600, currency: "USD" });
    expect(secondIssued.goodsReceipt.outstandingBalance).toEqual({
      minorUnits: 0,
      currency: "USD",
    });
    expect(await outstandingBalanceOf(sessions.admin, goodsReceiptId)).toEqual({
      minorUnits: 0,
      currency: "USD",
    });

    const listRes = await testApp.app.request(`/api/payments?goodsReceiptId=${goodsReceiptId}`, {
      headers: sessions.purchasing,
    });
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as {
      items: { appliedAmount: { minorUnits: number } | null }[];
    };
    const applied = list.items.reduce(
      (sum, item) => sum + (item.appliedAmount?.minorUnits ?? 0),
      0,
    );
    expect(applied).toBe(22_600);
    expect(applied + 0).toBe(totalMinor);
  });

  it("keeps a VES goods receipt's balance in VES when paying in USD", async () => {
    const { goodsReceiptId, totalMinor } = await createIssuedGoodsReceipt(testApp, sessions.admin, {
      currency: "VES",
    });
    expect(totalMinor).toBe(22_600);

    const payment = await createDraftPayment(sessions.purchasing, goodsReceiptId, {
      currency: "USD",
      amountMinor: 500,
    });
    const issueRes = await issuePayment(sessions.purchasing, payment.id);
    expect(issueRes.status).toBe(200);
    const issued = (await issueRes.json()) as {
      appliedAmount: { minorUnits: number; currency: string } | null;
      goodsReceipt: { outstandingBalance: { minorUnits: number; currency: string } | null };
    };
    expect(issued.appliedAmount).toEqual({ minorUnits: 18_256, currency: "VES" });
    expect(issued.goodsReceipt.outstandingBalance).toEqual({
      minorUnits: 4_344,
      currency: "VES",
    });
  });

  it("Criterion 3: a payment above the balance fails with PAYMENT_EXCEEDS_BALANCE and rolls back the balance and rate freeze", async () => {
    const { goodsReceiptId } = await createIssuedGoodsReceipt(testApp, sessions.admin, {
      docDate: "2026-11-16",
    });
    const first = await createDraftPayment(sessions.purchasing, goodsReceiptId, {
      documentDate: "2026-11-16",
      amountMinor: 10_000,
    });
    expect((await issuePayment(sessions.purchasing, first.id)).status).toBe(200);
    await postJson("/api/exchange-rates", sessions.admin, {
      date: "2026-11-17",
      rate: "37.00000000",
    });

    const payment = await createDraftPayment(sessions.purchasing, goodsReceiptId, {
      documentDate: "2026-11-17",
      amountMinor: 13_000,
    });
    const issueRes = await issuePayment(sessions.purchasing, payment.id);
    expect(issueRes.status).toBe(409);
    expect(await issueRes.json()).toEqual({ code: "PAYMENT_EXCEEDS_BALANCE" });

    expect(await outstandingBalanceOf(sessions.admin, goodsReceiptId)).toEqual({
      minorUnits: 12_600,
      currency: "USD",
    });

    const ratesRes = await testApp.app.request("/api/exchange-rates", { headers: sessions.admin });
    const rates = (await ratesRes.json()) as {
      items: { date: string; frozen: boolean }[];
    };
    expect(rates.items.find((rate) => rate.date === "2026-11-17")?.frozen).toBe(false);

    const paymentAfter = await testApp.app.request(`/api/payments/${payment.id}`, {
      headers: sessions.admin,
    });
    const paymentBody = (await paymentAfter.json()) as { status: string; frozenRate: unknown };
    expect(paymentBody.status).toBe("DRAFT");
    expect(paymentBody.frozenRate).toBeNull();
  });

  it("Criterion 4: a USD payment with no rate on its date fails with MISSING_EXCHANGE_RATE", async () => {
    const { goodsReceiptId } = await createIssuedGoodsReceipt(testApp, sessions.admin, {
      docDate: "2026-11-16",
    });

    const payment = await createDraftPayment(sessions.purchasing, goodsReceiptId, {
      documentDate: "2026-11-10",
      currency: "USD",
      amountMinor: 10_000,
    });
    const issueRes = await issuePayment(sessions.purchasing, payment.id);
    expect(issueRes.status).toBe(409);
    expect(await issueRes.json()).toEqual({
      code: "MISSING_EXCHANGE_RATE",
      date: "2026-11-10",
    });
  });

  it("creates, updates and deletes drafts without moving the goods receipt's balance (ADR-013)", async () => {
    const { goodsReceiptId } = await createIssuedGoodsReceipt(testApp, sessions.admin);

    const draft = await createDraftPayment(sessions.purchasing, goodsReceiptId, {
      amountMinor: 5_000,
    });
    expect(await outstandingBalanceOf(sessions.admin, goodsReceiptId)).toEqual({
      minorUnits: 22_600,
      currency: "USD",
    });

    const updateRes = await testApp.app.request(`/api/payments/${draft.id}`, {
      method: "PUT",
      headers: { ...sessions.purchasing, "content-type": "application/json" },
      body: JSON.stringify({ documentDate: TODAY, currency: "USD", amountMinor: 7_000 }),
    });
    expect(updateRes.status).toBe(200);
    expect(await outstandingBalanceOf(sessions.admin, goodsReceiptId)).toEqual({
      minorUnits: 22_600,
      currency: "USD",
    });

    const deleteRes = await testApp.app.request(`/api/payments/${draft.id}`, {
      method: "DELETE",
      headers: sessions.purchasing,
    });
    expect(deleteRes.status).toBe(204);
    expect(await outstandingBalanceOf(sessions.admin, goodsReceiptId)).toEqual({
      minorUnits: 22_600,
      currency: "USD",
    });
  });

  it("keeps issued payments immutable: PUT and DELETE fail with DOCUMENT_NOT_DRAFT", async () => {
    const { goodsReceiptId } = await createIssuedGoodsReceipt(testApp, sessions.admin);
    const draft = await createDraftPayment(sessions.purchasing, goodsReceiptId, {
      amountMinor: 1_000,
    });
    expect((await issuePayment(sessions.purchasing, draft.id)).status).toBe(200);

    const headers = { ...sessions.purchasing, "content-type": "application/json" };
    const updateRes = await testApp.app.request(`/api/payments/${draft.id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ documentDate: TODAY, currency: "USD", amountMinor: 2_000 }),
    });
    expect(updateRes.status).toBe(409);
    expect(await updateRes.json()).toEqual({ code: "DOCUMENT_NOT_DRAFT" });

    const deleteRes = await testApp.app.request(`/api/payments/${draft.id}`, {
      method: "DELETE",
      headers: sessions.purchasing,
    });
    expect(deleteRes.status).toBe(409);
    expect(await deleteRes.json()).toEqual({ code: "DOCUMENT_NOT_DRAFT" });

    expect(await outstandingBalanceOf(sessions.admin, goodsReceiptId)).toEqual({
      minorUnits: 21_600,
      currency: "USD",
    });
  });

  it("rejects a payment against a goods receipt that is not issued", async () => {
    const { goodsReceiptId } = await createIssuedGoodsReceipt(testApp, sessions.admin, {
      issue: false,
    });

    const response = await postJson("/api/payments", sessions.purchasing, {
      goodsReceiptId,
      documentDate: TODAY,
      currency: "USD",
      amountMinor: 1_000,
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: "GOODS_RECEIPT_NOT_ISSUED" });
  });

  it("Criterion 5: a sales user gets 403 on the payment routes", async () => {
    const response = await testApp.app.request("/api/payments", { headers: sessions.sales });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ code: "FORBIDDEN" });
  });
});
