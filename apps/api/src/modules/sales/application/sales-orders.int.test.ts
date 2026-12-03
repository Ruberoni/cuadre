import { parseCalendarDate, rateToString } from "@cuadre/shared-kernel";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetDatabase } from "../../../../test/reset-database.ts";
import { createTestApp, signIn } from "../../../../test/sign-in.ts";
import { testDatabaseUrl } from "../../../../test/test-database.ts";
import { createDb } from "../../../db/client.ts";
import { createCatalogModule } from "../../catalog/index.ts";
import { createExchangeRatesModule } from "../../exchange-rates/index.ts";
import { createInventoryModule } from "../../inventory/index.ts";
import { createPartnersModule } from "../../partners/index.ts";
import { createDrizzleSalesOrderRepository } from "../infrastructure/drizzle-sales-order-repository.ts";
import { createSalesOrderUseCase } from "./create-sales-order.ts";
import { deleteSalesOrderUseCase } from "./delete-sales-order.ts";
import { getSalesOrderUseCase } from "./get-sales-order.ts";
import { issueSalesOrderUseCase } from "./issue-sales-order.ts";
import { listSalesOrdersUseCase } from "./list-sales-orders.ts";
import type { SalesLookups } from "./sales-order-repository.ts";
import { updateSalesOrderUseCase } from "./update-sales-order.ts";

const { db, close } = createDb(testDatabaseUrl());
const TODAY_STR = "2026-11-24";
const TODAY_RES = parseCalendarDate(TODAY_STR);
if (!TODAY_RES.ok) throw new Error("invalid test date");
const TODAY = TODAY_RES.value;

const testApp = createTestApp(db, { today: () => TODAY_STR });
let sessions: { admin: Record<string, string> };

beforeAll(async () => {
  sessions = { admin: await signIn(db, testApp, "admin") };
});
beforeEach(() => resetDatabase(db));
afterAll(close);

async function setupFixtures() {
  const customerRes = await testApp.app.request("/api/customers", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({ rif: "J-40987654-3", name: "Abastos La Esquina, C.A." }),
  });
  if (customerRes.status !== 201) throw new Error("failed to create customer");
  const customer = (await customerRes.json()) as { id: string };

  const harinaRes = await testApp.app.request("/api/products", {
    method: "POST",
    headers: { ...sessions.admin, "content-type": "application/json" },
    body: JSON.stringify({
      sku: "HAR-PAN-1K",
      name: "Harina de maíz precocida 1 kg",
      unitOfMeasure: "BULK",
      salePrice: { minorUnits: 145, currency: "USD" },
      taxRate: "EXEMPT",
    }),
  });
  const aceiteRes = await testApp.app.request("/api/products", {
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
  if (harinaRes.status !== 201 || aceiteRes.status !== 201) {
    throw new Error("failed to create products");
  }
  const harina = (await harinaRes.json()) as { id: string };
  const aceite = (await aceiteRes.json()) as { id: string };

  const partners = createPartnersModule({ db });
  const catalog = createCatalogModule({ db });
  const exchangeRates = createExchangeRatesModule({ db, today: () => TODAY_STR });
  const inventory = createInventoryModule({ db });
  const repository = createDrizzleSalesOrderRepository(db);
  const lookups: SalesLookups = {
    findCustomerById: (id) => partners.findCustomerById(id),
    findCustomersByIds: (ids) => partners.findCustomersByIds(ids),
    findProductsByIds: (ids, tx) => catalog.findProductsByIds(ids, tx),
  };

  return {
    testApp,
    sessions,
    repository,
    lookups,
    exchangeRates,
    inventory,
    customer,
    harina,
    aceite,
  };
}

describe("sales-orders use cases (integration)", () => {
  it("creates AC #1 draft (HAR-PAN-1K 20 x $1.45 Exento + ACE-GIR-1L 10 x $2.40 16%), lists, edits and deletes it", async () => {
    const { repository, lookups, customer, harina, aceite } = await setupFixtures();

    const created = await createSalesOrderUseCase(
      repository,
      lookups,
      {
        customerId: customer.id,
        documentDate: TODAY,
        lines: [
          {
            productId: harina.id,
            quantity: "20",
            unitPrice: { minorUnits: 145, currency: "USD" },
          },
          {
            productId: aceite.id,
            quantity: "10",
            unitPrice: { minorUnits: 240, currency: "USD" },
          },
        ],
      },
      TODAY,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(created.value.order.status).toBe("DRAFT");
    expect(created.value.totals.subtotal.minorUnits).toBe(5300);
    expect(created.value.totals.ivaByRate.general.minorUnits).toBe(384);
    expect(created.value.totals.total.minorUnits).toBe(5684);

    // Get
    const fetched = await getSalesOrderUseCase(repository, lookups, created.value.order.id);
    expect(fetched.ok).toBe(true);
    if (!fetched.ok) return;
    expect(fetched.value.customer.name).toBe("Abastos La Esquina, C.A.");
    expect(fetched.value.order.lines).toHaveLength(2);

    // List
    const list1 = await listSalesOrdersUseCase(repository, lookups, { page: 1 });
    expect(list1.total).toBe(1);
    expect(list1.items[0]?.totals.total.minorUnits).toBe(5684);

    // Edit (AC #5)
    const updated = await updateSalesOrderUseCase(
      repository,
      lookups,
      created.value.order.id,
      {
        customerId: customer.id,
        documentDate: TODAY,
        lines: [
          {
            productId: harina.id,
            quantity: "30",
            unitPrice: { minorUnits: 145, currency: "USD" },
          },
        ],
      },
      TODAY,
    );
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.value.totals.total.minorUnits).toBe(4350);

    const listAfterEdit = await listSalesOrdersUseCase(repository, lookups, { page: 1 });
    expect(listAfterEdit.items[0]?.totals.total.minorUnits).toBe(4350);

    // Delete (AC #5)
    const deleted = await deleteSalesOrderUseCase(repository, created.value.order.id);
    expect(deleted).toEqual({ ok: true, value: true });

    const listAfterDelete = await listSalesOrdersUseCase(repository, lookups, { page: 1 });
    expect(listAfterDelete.total).toBe(0);
  });

  it("allows saving a draft even when product has 0 stock (AC #3)", async () => {
    const { repository, lookups, customer, aceite } = await setupFixtures();

    const created = await createSalesOrderUseCase(
      repository,
      lookups,
      {
        customerId: customer.id,
        documentDate: TODAY,
        lines: [
          {
            productId: aceite.id,
            quantity: "10",
            unitPrice: { minorUnits: 250, currency: "USD" },
          },
        ],
      },
      TODAY,
    );
    expect(created.ok).toBe(true);
  });

  it("rejects editing or deleting a non-draft sales order with DOCUMENT_NOT_DRAFT", async () => {
    const { repository, lookups, customer, harina } = await setupFixtures();
    const created = await createSalesOrderUseCase(
      repository,
      lookups,
      {
        customerId: customer.id,
        documentDate: TODAY,
        lines: [
          {
            productId: harina.id,
            quantity: "1",
            unitPrice: { minorUnits: 145, currency: "USD" },
          },
        ],
      },
      TODAY,
    );
    if (!created.ok) throw new Error("expected draft");

    await db.execute(
      `update sales.sales_orders set status = 'ISSUED', frozen_rate = 36.5 where id = '${created.value.order.id}'`,
    );

    const updateRes = await updateSalesOrderUseCase(
      repository,
      lookups,
      created.value.order.id,
      { customerId: customer.id, documentDate: TODAY, lines: [] },
      TODAY,
    );
    expect(updateRes).toEqual({ ok: false, error: "DOCUMENT_NOT_DRAFT" });

    const deleteRes = await deleteSalesOrderUseCase(repository, created.value.order.id);
    expect(deleteRes).toEqual({ ok: false, error: "DOCUMENT_NOT_DRAFT" });
  });

  it("issues AC #1 draft ($ 56,84 on 2026-11-17 at 36,51230000 -> Bs. 2.075,36), freezes rate, rejects edits/deletes/re-issue, and creates no stock movements", async () => {
    const {
      testApp,
      sessions,
      repository,
      lookups,
      exchangeRates,
      inventory,
      customer,
      harina,
      aceite,
    } = await setupFixtures();

    const rateRes = await testApp.app.request("/api/exchange-rates", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ date: "2026-11-17", rate: "36.5123" }),
    });
    expect(rateRes.status).toBe(201);

    const created = await createSalesOrderUseCase(
      repository,
      lookups,
      {
        customerId: customer.id,
        documentDate: "2026-11-17",
        lines: [
          {
            productId: harina.id,
            quantity: "20",
            unitPrice: { minorUnits: 145, currency: "USD" },
          },
          {
            productId: aceite.id,
            quantity: "10",
            unitPrice: { minorUnits: 240, currency: "USD" },
          },
        ],
      },
      TODAY,
    );
    if (!created.ok) throw new Error("expected draft");

    const issued = await issueSalesOrderUseCase(
      { db, repository, lookups, exchangeRates },
      created.value.order.id,
      TODAY,
    );
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    expect(issued.value.order.status).toBe("ISSUED");
    expect(issued.value.order.frozenRate).not.toBeNull();
    if (issued.value.order.frozenRate === null) return;
    expect(rateToString(issued.value.order.frozenRate)).toBe("36.51230000");
    expect(issued.value.totals.total).toEqual({ minorUnits: 5684, currency: "USD" });
    expect(issued.value.vesTotalEquivalent).toEqual({ minorUnits: 207536, currency: "VES" });

    // Rate is frozen and can no longer be corrected
    const correctRateRes = await testApp.app.request("/api/exchange-rates/2026-11-17", {
      method: "PATCH",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ rate: "37.0000" }),
    });
    expect(correctRateRes.status).toBe(409);
    expect(await correctRateRes.json()).toMatchObject({ code: "RATE_ALREADY_FROZEN" });

    // Immutability (AC #3): edit, delete, and re-issue all return DOCUMENT_NOT_DRAFT
    const updateRes = await updateSalesOrderUseCase(
      repository,
      lookups,
      created.value.order.id,
      { customerId: customer.id, documentDate: "2026-11-17", lines: [] },
      TODAY,
    );
    expect(updateRes).toEqual({ ok: false, error: "DOCUMENT_NOT_DRAFT" });

    const deleteRes = await deleteSalesOrderUseCase(repository, created.value.order.id);
    expect(deleteRes).toEqual({ ok: false, error: "DOCUMENT_NOT_DRAFT" });

    const reIssueRes = await issueSalesOrderUseCase(
      { db, repository, lookups, exchangeRates },
      created.value.order.id,
      TODAY,
    );
    expect(reIssueRes).toEqual({ ok: false, error: "DOCUMENT_NOT_DRAFT" });

    // No stock movements or on-hand change
    const harinaBalance = await inventory.getStockBalance(harina.id);
    const aceiteBalance = await inventory.getStockBalance(aceite.id);
    expect(harinaBalance.onHandScaled).toBe(0n);
    expect(aceiteBalance.onHandScaled).toBe(0n);
  });

  it("falls back to the latest exchange rate dated on or before DocumentDate", async () => {
    const { testApp, sessions, repository, lookups, exchangeRates, customer, harina } =
      await setupFixtures();

    await testApp.app.request("/api/exchange-rates", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ date: "2026-11-17", rate: "36.5123" }),
    });

    const created = await createSalesOrderUseCase(
      repository,
      lookups,
      {
        customerId: customer.id,
        documentDate: "2026-11-18",
        lines: [
          {
            productId: harina.id,
            quantity: "10",
            unitPrice: { minorUnits: 145, currency: "USD" },
          },
        ],
      },
      TODAY,
    );
    if (!created.ok) throw new Error("expected draft");

    const issued = await issueSalesOrderUseCase(
      { db, repository, lookups, exchangeRates },
      created.value.order.id,
      TODAY,
    );
    expect(issued.ok).toBe(true);
    if (!issued.ok || issued.value.order.frozenRate === null) return;
    expect(rateToString(issued.value.order.frozenRate)).toBe("36.51230000");
  });

  it("returns MISSING_EXCHANGE_RATE and keeps order DRAFT in DB when no rate exists on or before DocumentDate (AC #2)", async () => {
    const { repository, lookups, exchangeRates, customer, harina } = await setupFixtures();

    const created = await createSalesOrderUseCase(
      repository,
      lookups,
      {
        customerId: customer.id,
        documentDate: "2026-11-17",
        lines: [
          {
            productId: harina.id,
            quantity: "10",
            unitPrice: { minorUnits: 145, currency: "USD" },
          },
        ],
      },
      TODAY,
    );
    if (!created.ok) throw new Error("expected draft");

    const res = await issueSalesOrderUseCase(
      { db, repository, lookups, exchangeRates },
      created.value.order.id,
      TODAY,
    );
    expect(res).toEqual({
      ok: false,
      error: "MISSING_EXCHANGE_RATE",
      date: "2026-11-17",
    });

    const stored = await repository.findById(created.value.order.id);
    expect(stored?.status).toBe("DRAFT");
    expect(stored?.frozenRate).toBeNull();
  });

  it("returns EMPTY_DOCUMENT for 0-line draft, keeps order DRAFT in DB, and does not freeze the rate (AC #4)", async () => {
    const { testApp, sessions, repository, lookups, exchangeRates, customer } =
      await setupFixtures();

    await testApp.app.request("/api/exchange-rates", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ date: "2026-11-17", rate: "36.5123" }),
    });

    const created = await createSalesOrderUseCase(
      repository,
      lookups,
      {
        customerId: customer.id,
        documentDate: "2026-11-17",
        lines: [],
      },
      TODAY,
    );
    if (!created.ok) throw new Error("expected draft");

    const res = await issueSalesOrderUseCase(
      { db, repository, lookups, exchangeRates },
      created.value.order.id,
      TODAY,
    );
    expect(res).toEqual({ ok: false, error: "EMPTY_DOCUMENT" });

    const stored = await repository.findById(created.value.order.id);
    expect(stored?.status).toBe("DRAFT");
    expect(stored?.frozenRate).toBeNull();

    // Rate was NOT frozen because transaction rolled back
    const correctRateRes = await testApp.app.request("/api/exchange-rates/2026-11-17", {
      method: "PATCH",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ rate: "37.0000" }),
    });
    expect(correctRateRes.status).toBe(200);
  });
});
