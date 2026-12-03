import {
  type CalendarDate,
  money,
  parseCalendarDate,
  parseQuantity,
  parseRate,
} from "@cuadre/shared-kernel";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetDatabase } from "../../../../test/reset-database.ts";
import { createTestApp, signIn } from "../../../../test/sign-in.ts";
import { testDatabaseUrl } from "../../../../test/test-database.ts";
import { createDb } from "../../../db/client.ts";
import { createCatalogModule } from "../../catalog/index.ts";
import { createExchangeRatesModule } from "../../exchange-rates/index.ts";
import { createInventoryModule } from "../../inventory/index.ts";
import { createPartnersModule } from "../../partners/index.ts";
import { createDrizzleInvoiceRepository } from "../infrastructure/drizzle-invoice-repository.ts";
import { createDrizzleSalesOrderRepository } from "../infrastructure/drizzle-sales-order-repository.ts";
import { createInvoiceUseCase } from "./create-invoice.ts";
import { createSalesOrderUseCase } from "./create-sales-order.ts";
import { deleteInvoiceUseCase } from "./delete-invoice.ts";
import { getInvoiceUseCase } from "./get-invoice.ts";
import type { InvoiceDeps } from "./invoice-repository.ts";
import { issueInvoiceUseCase } from "./issue-invoice.ts";
import { issueSalesOrderUseCase } from "./issue-sales-order.ts";
import { updateInvoiceUseCase } from "./update-invoice.ts";

const { db, close } = createDb(testDatabaseUrl());
const TODAY_STR = "2026-11-17";
const TODAY: CalendarDate = (() => {
  const parsed = parseCalendarDate(TODAY_STR);
  if (!parsed.ok) throw new Error("bad TODAY");
  return parsed.value;
})();

const testApp = createTestApp(db, { today: () => TODAY_STR });
let sessions: { admin: Record<string, string> };

beforeAll(async () => {
  sessions = { admin: await signIn(db, testApp, "admin") };
});
beforeEach(() => resetDatabase(db));
afterAll(close);

async function setupContext() {
  const catalog = createCatalogModule({ db });
  const exchangeRates = createExchangeRatesModule({ db, today: () => TODAY_STR });
  const inventory = createInventoryModule({ db });
  const partners = createPartnersModule({ db });
  const orderRepository = createDrizzleSalesOrderRepository(db);
  const invoiceRepository = createDrizzleInvoiceRepository(db);

  const lookups = {
    findCustomerById: (id: string) => partners.findCustomerById(id),
    findCustomersByIds: (ids: readonly string[]) => partners.findCustomersByIds(ids),
    findProductsByIds: (
      ids: readonly string[],
      tx?: Parameters<typeof catalog.findProductsByIds>[1],
    ) => catalog.findProductsByIds(ids, tx),
  };
  const invoiceDeps: InvoiceDeps = {
    repository: invoiceRepository,
    orders: orderRepository,
    lookups,
  };
  const exchangeRatesPort = {
    lookupAndFreezeForDate: (
      date: string,
      tx: Parameters<typeof exchangeRates.lookupAndFreezeForDate>[1],
    ) => exchangeRates.lookupAndFreezeForDate(date, tx),
  };

  async function recordRate(date: string, rate: string) {
    const res = await testApp.app.request("/api/exchange-rates", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ date, rate }),
    });
    if (res.status !== 201) throw new Error(`recordRate failed: ${res.status}`);
  }

  async function setupCustomer(rif = "J-40987654-3", name = "Abastos La Esquina, C.A.") {
    const res = await testApp.app.request("/api/customers", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ rif, name }),
    });
    if (res.status !== 201) throw new Error(`setupCustomer failed: ${res.status}`);
    return (await res.json()) as { id: string };
  }

  async function setupProduct(
    sku: string,
    name: string,
    taxRate: "EXEMPT" | "GENERAL" | "REDUCED",
    salePriceMinor: number,
  ) {
    const res = await testApp.app.request("/api/products", {
      method: "POST",
      headers: { ...sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({
        sku,
        name,
        unitOfMeasure: "UNIT",
        salePrice: { minorUnits: salePriceMinor, currency: "USD" },
        taxRate,
      }),
    });
    if (res.status !== 201) throw new Error(`setupProduct failed: ${res.status}`);
    return (await res.json()) as { id: string };
  }

  async function addStock(productId: string, quantity: string, totalCostMinor: number) {
    const qty = parseQuantity(quantity, { allowDecimals: true });
    const rate = parseRate("36.51230000");
    if (!qty.ok || !rate.ok) throw new Error("bad stock fixture");
    const unitMinor = Math.round(totalCostMinor / Number(quantity));
    const unitCost = money(unitMinor, "USD");
    if (!unitCost.ok) throw new Error("bad unitCost");
    const res = await db.transaction((tx) =>
      inventory.recordInboundMovements(
        [
          {
            productId,
            quantity: qty.value,
            unitCost: unitCost.value,
            frozenRate: rate.value,
            referenceType: "GOODS_RECEIPT",
            referenceId: "11111111-1111-4111-8111-111111111111",
            documentDate: TODAY_STR,
          },
        ],
        tx,
      ),
    );
    if (!res.ok) throw new Error(`addStock failed: ${res.error}`);
  }

  async function createIssuedSalesOrder(
    customerId: string,
    lines: { productId: string; quantity: string; unitPriceMinor: number }[],
    documentDate = TODAY_STR,
  ) {
    const draft = await createSalesOrderUseCase(
      orderRepository,
      lookups,
      {
        customerId,
        documentDate,
        lines: lines.map((l) => ({
          productId: l.productId,
          quantity: l.quantity,
          unitPrice: { minorUnits: l.unitPriceMinor, currency: "USD" },
        })),
      },
      TODAY,
    );
    if (!draft.ok) throw new Error(`createSalesOrder failed: ${JSON.stringify(draft)}`);
    const issued = await issueSalesOrderUseCase(
      { db, repository: orderRepository, lookups, exchangeRates: exchangeRatesPort },
      draft.value.order.id,
      TODAY,
    );
    if (!issued.ok) throw new Error(`issueSalesOrder failed: ${JSON.stringify(issued)}`);
    return issued.value.order;
  }

  return {
    testApp,
    sessions,
    inventory,
    orderRepository,
    invoiceRepository,
    lookups,
    invoiceDeps,
    exchangeRatesPort,
    recordRate,
    setupCustomer,
    setupProduct,
    addStock,
    createIssuedSalesOrder,
  };
}

describe("invoices use cases (integration)", () => {
  it("issues USD invoice ($56,84) with VES equivalent (Bs. 2.075,36), opens balance and lowers stock", async () => {
    const ctx = await setupContext();
    await ctx.recordRate(TODAY_STR, "36.51230000");
    const customer = await ctx.setupCustomer();
    const harina = await ctx.setupProduct("HAR-PAN-1K", "Harina", "EXEMPT", 145);
    const aceite = await ctx.setupProduct("ACE-GIR-1L", "Aceite", "GENERAL", 240);
    await ctx.addStock(harina.id, "50", 5000);
    await ctx.addStock(aceite.id, "30", 6000);

    const order = await ctx.createIssuedSalesOrder(customer.id, [
      { productId: harina.id, quantity: "20", unitPriceMinor: 145 },
      { productId: aceite.id, quantity: "10", unitPriceMinor: 240 },
    ]);

    const draft = await createInvoiceUseCase(
      ctx.invoiceDeps,
      { salesOrderId: order.id, currency: "USD", documentDate: TODAY_STR },
      TODAY,
    );
    expect(draft.ok).toBe(true);
    if (!draft.ok) return;
    expect(draft.value.invoice.status).toBe("DRAFT");
    expect(draft.value.invoice.invoiceNumber).toBeNull();
    expect(draft.value.invoice.outstandingBalance).toBeNull();

    const issued = await issueInvoiceUseCase(
      {
        ...ctx.invoiceDeps,
        db,
        exchangeRates: ctx.exchangeRatesPort,
        inventory: ctx.inventory,
      },
      draft.value.invoice.id,
      TODAY,
    );
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    expect(issued.value.formattedNumber).toBe("00000001");
    expect(issued.value.totals.total.minorUnits).toBe(5684);
    expect(issued.value.totals.total.currency).toBe("USD");
    expect(issued.value.vesTotalEquivalent?.minorUnits).toBe(207536);
    expect(issued.value.vesTotalEquivalent?.currency).toBe("VES");
    expect(issued.value.invoice.outstandingBalance?.minorUnits).toBe(5684);
    expect(issued.value.invoice.outstandingBalance?.currency).toBe("USD");

    const harinaBal = await ctx.inventory.getStockBalance(harina.id);
    const aceiteBal = await ctx.inventory.getStockBalance(aceite.id);
    expect(harinaBal.onHandScaled).toBe(30_000n);
    expect(aceiteBal.onHandScaled).toBe(20_000n);
  });

  it("issues VES invoice (Bs. 2.075,31) converting unit prices per line and opening VES balance", async () => {
    const ctx = await setupContext();
    await ctx.recordRate(TODAY_STR, "36.51230000");
    const customer = await ctx.setupCustomer();
    const harina = await ctx.setupProduct("HAR-PAN-1K", "Harina", "EXEMPT", 145);
    const aceite = await ctx.setupProduct("ACE-GIR-1L", "Aceite", "GENERAL", 240);
    await ctx.addStock(harina.id, "50", 5000);
    await ctx.addStock(aceite.id, "30", 6000);

    const order = await ctx.createIssuedSalesOrder(customer.id, [
      { productId: harina.id, quantity: "20", unitPriceMinor: 145 },
      { productId: aceite.id, quantity: "10", unitPriceMinor: 240 },
    ]);

    const draft = await createInvoiceUseCase(
      ctx.invoiceDeps,
      { salesOrderId: order.id, currency: "VES", documentDate: TODAY_STR },
      TODAY,
    );
    expect(draft.ok).toBe(true);
    if (!draft.ok) return;

    const issued = await issueInvoiceUseCase(
      {
        ...ctx.invoiceDeps,
        db,
        exchangeRates: ctx.exchangeRatesPort,
        inventory: ctx.inventory,
      },
      draft.value.invoice.id,
      TODAY,
    );
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    expect(issued.value.invoice.lines[0]?.unitPrice.minorUnits).toBe(5294);
    expect(issued.value.invoice.lines[1]?.unitPrice.minorUnits).toBe(8763);
    expect(issued.value.totals.subtotal.minorUnits).toBe(193510);
    expect(issued.value.totals.ivaByRate.general.minorUnits).toBe(14021);
    expect(issued.value.totals.total.minorUnits).toBe(207531);
    expect(issued.value.totals.total.currency).toBe("VES");
    expect(issued.value.vesTotalEquivalent).toBeNull();
    expect(issued.value.invoice.outstandingBalance?.minorUnits).toBe(207531);
    expect(issued.value.invoice.outstandingBalance?.currency).toBe("VES");
  });

  it("3 units @ $10,00 emptied across 3 invoices value outbound movements $3,33, $3,34, $3,33 and end at $0,00", async () => {
    const ctx = await setupContext();
    await ctx.recordRate(TODAY_STR, "36.51230000");
    const customer = await ctx.setupCustomer();
    const harina = await ctx.setupProduct("HAR-PAN-1K", "Harina", "EXEMPT", 500);
    const rate = parseRate("36.51230000");
    const u334 = money(334, "USD");
    const u333 = money(333, "USD");
    const q1 = parseQuantity("1", { allowDecimals: true });
    const q2 = parseQuantity("2", { allowDecimals: true });
    if (!rate.ok || !u334.ok || !u333.ok || !q1.ok || !q2.ok) throw new Error("bad");
    await db.transaction((tx) =>
      ctx.inventory.recordInboundMovements(
        [
          {
            productId: harina.id,
            quantity: q1.value,
            unitCost: u334.value,
            frozenRate: rate.value,
            referenceType: "GOODS_RECEIPT",
            referenceId: "11111111-1111-4111-8111-111111111111",
            documentDate: TODAY_STR,
          },
          {
            productId: harina.id,
            quantity: q2.value,
            unitCost: u333.value,
            frozenRate: rate.value,
            referenceType: "GOODS_RECEIPT",
            referenceId: "11111111-1111-4111-8111-111111111111",
            documentDate: TODAY_STR,
          },
        ],
        tx,
      ),
    );

    for (let i = 0; i < 3; i++) {
      const order = await ctx.createIssuedSalesOrder(customer.id, [
        { productId: harina.id, quantity: "1", unitPriceMinor: 500 },
      ]);
      const draft = await createInvoiceUseCase(
        ctx.invoiceDeps,
        { salesOrderId: order.id, currency: "USD", documentDate: TODAY_STR },
        TODAY,
      );
      if (!draft.ok) throw new Error("draft failed");
      const issued = await issueInvoiceUseCase(
        {
          ...ctx.invoiceDeps,
          db,
          exchangeRates: ctx.exchangeRatesPort,
          inventory: ctx.inventory,
        },
        draft.value.invoice.id,
        TODAY,
      );
      expect(issued.ok).toBe(true);
    }

    const movements = await db.execute<{ direction: string; total_cost_usd_minor: number }>(
      sql`select direction, total_cost_usd_minor from inventory.stock_movements order by created_at asc, id asc`,
    );
    const outbounds = movements
      .filter((m) => m.direction === "OUTBOUND")
      .map((m) => Number(m.total_cost_usd_minor));
    expect(outbounds).toEqual([333, 334, 333]);

    const finalBal = await ctx.inventory.getStockBalance(harina.id);
    expect(finalBal.onHandScaled).toBe(0n);
    expect(finalBal.totalValueUsd.minorUnits).toBe(0);
  });

  it("keeps numbering gapless across out-of-order issuing, deleting drafts, and concurrent issuing", async () => {
    const ctx = await setupContext();
    await ctx.recordRate(TODAY_STR, "36.51230000");
    const customer = await ctx.setupCustomer();
    const harina = await ctx.setupProduct("HAR-PAN-1K", "Harina", "EXEMPT", 145);
    await ctx.addStock(harina.id, "100", 10000);

    const orders = await Promise.all(
      Array.from({ length: 6 }, () =>
        ctx.createIssuedSalesOrder(customer.id, [
          { productId: harina.id, quantity: "1", unitPriceMinor: 145 },
        ]),
      ),
    );

    const drafts = await Promise.all(
      orders.map((order) =>
        createInvoiceUseCase(
          ctx.invoiceDeps,
          { salesOrderId: order.id, currency: "USD", documentDate: TODAY_STR },
          TODAY,
        ),
      ),
    );
    const ids = drafts.map((d) => {
      if (!d.ok) throw new Error("draft failed");
      return d.value.invoice.id;
    });

    const [id0, id1, id2, id3, id4, id5] = ids;
    if (!id0 || !id1 || !id2 || !id3 || !id4 || !id5) throw new Error("missing draft ids");

    const first = await issueInvoiceUseCase(
      {
        ...ctx.invoiceDeps,
        db,
        exchangeRates: ctx.exchangeRatesPort,
        inventory: ctx.inventory,
      },
      id1,
      TODAY,
    );
    expect(first.ok && first.value.formattedNumber).toBe("00000001");

    const deleted = await deleteInvoiceUseCase(ctx.invoiceRepository, id2);
    expect(deleted).toEqual({ ok: true, value: true });

    const concurrent = await Promise.all(
      [id0, id3, id4, id5].map((id) =>
        issueInvoiceUseCase(
          {
            ...ctx.invoiceDeps,
            db,
            exchangeRates: ctx.exchangeRatesPort,
            inventory: ctx.inventory,
          },
          id,
          TODAY,
        ),
      ),
    );
    const issuedNumbers = concurrent
      .map((r) => {
        if (!r.ok) throw new Error(`concurrent issue failed: ${JSON.stringify(r)}`);
        return r.value.formattedNumber;
      })
      .sort();
    expect(issuedNumbers).toEqual(["00000002", "00000003", "00000004", "00000005"]);
  });

  it("INSUFFICIENT_STOCK rolls back stock, movements, rate freeze and consumes no invoice number", async () => {
    const ctx = await setupContext();
    const yesterday = "2026-11-16";
    await ctx.recordRate(yesterday, "36.00000000");
    await ctx.recordRate(TODAY_STR, "36.51230000");

    const customer = await ctx.setupCustomer();
    const aceite = await ctx.setupProduct("ACE-GIR-1L", "Aceite", "GENERAL", 240);
    await ctx.addStock(aceite.id, "5", 1000);

    const issuedOrder = await ctx.createIssuedSalesOrder(
      customer.id,
      [{ productId: aceite.id, quantity: "10", unitPriceMinor: 240 }],
      yesterday,
    );

    const invDraft = await createInvoiceUseCase(
      ctx.invoiceDeps,
      { salesOrderId: issuedOrder.id, currency: "USD", documentDate: TODAY_STR },
      TODAY,
    );
    if (!invDraft.ok) throw new Error("bad invoice draft");

    const failed = await issueInvoiceUseCase(
      {
        ...ctx.invoiceDeps,
        db,
        exchangeRates: ctx.exchangeRatesPort,
        inventory: ctx.inventory,
      },
      invDraft.value.invoice.id,
      TODAY,
    );
    expect(failed).toEqual({ ok: false, error: "INSUFFICIENT_STOCK", sku: "ACE-GIR-1L" });

    // 1. Stock balance unchanged (5 units)
    expect((await ctx.inventory.getStockBalance(aceite.id)).onHandScaled).toBe(5000n);
    // 2. Zero outbound movements inserted
    const movements = await db.execute<{ direction: string }>(
      sql`select direction from inventory.stock_movements`,
    );
    expect(movements.filter((m) => m.direction === "OUTBOUND")).toHaveLength(0);
    // 3. TODAY's rate was NOT frozen (can still be corrected)
    const correctRes = await ctx.testApp.app.request(`/api/exchange-rates/${TODAY_STR}`, {
      method: "PATCH",
      headers: { ...ctx.sessions.admin, "content-type": "application/json" },
      body: JSON.stringify({ rate: "36.60000000" }),
    });
    expect(correctRes.status).toBe(200);

    // 4. Next successful issue still receives 00000001
    const okOrder = await ctx.createIssuedSalesOrder(customer.id, [
      { productId: aceite.id, quantity: "2", unitPriceMinor: 240 },
    ]);
    const okDraft = await createInvoiceUseCase(
      ctx.invoiceDeps,
      { salesOrderId: okOrder.id, currency: "USD", documentDate: TODAY_STR },
      TODAY,
    );
    if (!okDraft.ok) throw new Error("okDraft failed");
    const okIssued = await issueInvoiceUseCase(
      {
        ...ctx.invoiceDeps,
        db,
        exchangeRates: ctx.exchangeRatesPort,
        inventory: ctx.inventory,
      },
      okDraft.value.invoice.id,
      TODAY,
    );
    expect(okIssued.ok && okIssued.value.formattedNumber).toBe("00000001");
  });

  it("snapshots customer name and RIF on issue while drafts show live customer updates", async () => {
    const ctx = await setupContext();
    await ctx.recordRate(TODAY_STR, "36.51230000");
    const customer = await ctx.setupCustomer("J-40987654-3", "Abastos La Esquina, C.A.");
    const harina = await ctx.setupProduct("HAR-PAN-1K", "Harina", "EXEMPT", 145);
    await ctx.addStock(harina.id, "50", 5000);

    const order1 = await ctx.createIssuedSalesOrder(customer.id, [
      { productId: harina.id, quantity: "5", unitPriceMinor: 145 },
    ]);
    const order2 = await ctx.createIssuedSalesOrder(customer.id, [
      { productId: harina.id, quantity: "5", unitPriceMinor: 145 },
    ]);

    const inv1 = await createInvoiceUseCase(
      ctx.invoiceDeps,
      { salesOrderId: order1.id, currency: "USD", documentDate: TODAY_STR },
      TODAY,
    );
    const inv2 = await createInvoiceUseCase(
      ctx.invoiceDeps,
      { salesOrderId: order2.id, currency: "USD", documentDate: TODAY_STR },
      TODAY,
    );
    if (!inv1.ok || !inv2.ok) throw new Error("drafts failed");

    await issueInvoiceUseCase(
      {
        ...ctx.invoiceDeps,
        db,
        exchangeRates: ctx.exchangeRatesPort,
        inventory: ctx.inventory,
      },
      inv1.value.invoice.id,
      TODAY,
    );

    await db.execute(
      sql`update partners.partners set name = 'Abastos La Esquina Renombrado, C.A.' where id = ${customer.id}`,
    );

    const fetchedIssued = await getInvoiceUseCase(ctx.invoiceDeps, inv1.value.invoice.id);
    const fetchedDraft = await getInvoiceUseCase(ctx.invoiceDeps, inv2.value.invoice.id);
    expect(fetchedIssued.ok && fetchedIssued.value.customer.name).toBe("Abastos La Esquina, C.A.");
    expect(fetchedIssued.ok && fetchedIssued.value.customer.rif).toBe("J-40987654-3");
    expect(fetchedDraft.ok && fetchedDraft.value.customer.name).toBe(
      "Abastos La Esquina Renombrado, C.A.",
    );
  });

  it("enforces SALES_ORDER_NOT_ISSUED, INVOICE_ALREADY_EXISTS, MISSING_EXCHANGE_RATE, and issued immutability", async () => {
    const ctx = await setupContext();
    const customer = await ctx.setupCustomer();
    const harina = await ctx.setupProduct("HAR-PAN-1K", "Harina", "EXEMPT", 145);
    await ctx.addStock(harina.id, "50", 5000);

    const draftOrder = await createSalesOrderUseCase(
      ctx.orderRepository,
      ctx.lookups,
      {
        customerId: customer.id,
        documentDate: TODAY_STR,
        lines: [
          {
            productId: harina.id,
            quantity: "5",
            unitPrice: { minorUnits: 145, currency: "USD" },
          },
        ],
      },
      TODAY,
    );
    if (!draftOrder.ok) throw new Error("draftOrder failed");

    expect(
      await createInvoiceUseCase(
        ctx.invoiceDeps,
        { salesOrderId: draftOrder.value.order.id, currency: "USD", documentDate: TODAY_STR },
        TODAY,
      ),
    ).toEqual({ ok: false, error: "SALES_ORDER_NOT_ISSUED" });

    await ctx.recordRate(TODAY_STR, "36.51230000");
    const issuedOrder = await ctx.createIssuedSalesOrder(customer.id, [
      { productId: harina.id, quantity: "5", unitPriceMinor: 145 },
    ]);

    const inv = await createInvoiceUseCase(
      ctx.invoiceDeps,
      { salesOrderId: issuedOrder.id, currency: "USD", documentDate: "2026-11-10" },
      TODAY,
    );
    expect(inv.ok).toBe(true);
    if (!inv.ok) return;

    expect(
      await createInvoiceUseCase(
        ctx.invoiceDeps,
        { salesOrderId: issuedOrder.id, currency: "USD", documentDate: TODAY_STR },
        TODAY,
      ),
    ).toEqual({ ok: false, error: "INVOICE_ALREADY_EXISTS" });

    expect(
      await issueInvoiceUseCase(
        {
          ...ctx.invoiceDeps,
          db,
          exchangeRates: ctx.exchangeRatesPort,
          inventory: ctx.inventory,
        },
        inv.value.invoice.id,
        TODAY,
      ),
    ).toEqual({ ok: false, error: "MISSING_EXCHANGE_RATE", date: "2026-11-10" });

    const updated = await updateInvoiceUseCase(
      ctx.invoiceDeps,
      inv.value.invoice.id,
      { currency: "USD", documentDate: TODAY_STR },
      TODAY,
    );
    expect(updated.ok).toBe(true);
    const issued = await issueInvoiceUseCase(
      {
        ...ctx.invoiceDeps,
        db,
        exchangeRates: ctx.exchangeRatesPort,
        inventory: ctx.inventory,
      },
      inv.value.invoice.id,
      TODAY,
    );
    expect(issued.ok).toBe(true);

    expect(
      await updateInvoiceUseCase(
        ctx.invoiceDeps,
        inv.value.invoice.id,
        { currency: "VES", documentDate: TODAY_STR },
        TODAY,
      ),
    ).toEqual({ ok: false, error: "DOCUMENT_NOT_DRAFT" });
    expect(await deleteInvoiceUseCase(ctx.invoiceRepository, inv.value.invoice.id)).toEqual({
      ok: false,
      error: "DOCUMENT_NOT_DRAFT",
    });
    expect(
      await issueInvoiceUseCase(
        {
          ...ctx.invoiceDeps,
          db,
          exchangeRates: ctx.exchangeRatesPort,
          inventory: ctx.inventory,
        },
        inv.value.invoice.id,
        TODAY,
      ),
    ).toEqual({ ok: false, error: "DOCUMENT_NOT_DRAFT" });
  });
});
