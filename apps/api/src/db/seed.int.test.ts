import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetDatabase } from "../../test/reset-database.ts";
import { testDatabaseUrl } from "../../test/test-database.ts";
import { loadConfig } from "../config.ts";
import { createDb, type Db } from "./client.ts";
import { runSeed } from "./seed.ts";

const FIXED_TODAY = "2026-12-05";

/**
 * Reads a deterministic, UUID-free snapshot of every seeded domain table via raw SQL so the test
 * verifies both idempotency and repeatability without crossing module table imports (ADR-001/004).
 */
async function readCanonicalSeedSnapshot(db: Db) {
  const [
    users,
    products,
    exchangeRates,
    partners,
    stockBalances,
    stockMovements,
    purchaseOrders,
    goodsReceipts,
    salesOrders,
    invoices,
    receipts,
    payments,
  ] = await Promise.all([
    db.execute(sql`
      select email, name, role, email_verified
      from auth.users
      order by email asc
    `),
    db.execute(sql`
      select sku, name, unit_of_measure, sale_price_minor, tax_rate
      from catalog.products
      order by sku asc
    `),
    db.execute(sql`
      select date, rate, frozen
      from exchange_rates.rates
      order by date asc
    `),
    db.execute(sql`
      select rif, name, phone, email, address, is_supplier, is_customer
      from partners.partners
      order by rif asc
    `),
    db.execute(sql`
      select p.sku, sb.on_hand, sb.total_value_usd_minor
      from inventory.stock_balances sb
      join catalog.products p on p.id = sb.product_id
      order by p.sku asc
    `),
    db.execute(sql`
      select p.sku, sm.document_date, sm.direction, sm.quantity, sm.total_cost_usd_minor, sm.reference_type
      from inventory.stock_movements sm
      join catalog.products p on p.id = sm.product_id
      order by p.sku asc, sm.document_date asc, sm.direction asc, sm.quantity asc, sm.total_cost_usd_minor asc
    `),
    db.execute(sql`
      select p.rif as supplier_rif, po.document_date, po.currency, po.status, po.frozen_rate
      from purchasing.purchase_orders po
      join partners.partners p on p.id = po.supplier_id
      order by po.document_date asc, po.currency asc, po.status asc, p.rif asc
    `),
    db.execute(sql`
      select p.rif as supplier_rif, gr.document_date, gr.currency, gr.supplier_invoice_number,
             gr.control_number, gr.status, gr.frozen_rate, gr.outstanding_balance_minor
      from purchasing.goods_receipts gr
      join partners.partners p on p.id = gr.supplier_id
      order by gr.supplier_invoice_number asc
    `),
    db.execute(sql`
      select p.rif as customer_rif, so.document_date, so.status, so.frozen_rate
      from sales.sales_orders so
      join partners.partners p on p.id = so.customer_id
      order by so.document_date asc, so.status asc, p.rif asc
    `),
    db.execute(sql`
      select inv.invoice_number, inv.document_date, inv.currency, inv.status, inv.frozen_rate,
             inv.customer_legal_name, inv.customer_rif, inv.outstanding_balance_minor
      from sales.invoices inv
      order by inv.invoice_number asc nulls last, inv.document_date asc
    `),
    db.execute(sql`
      select inv.invoice_number, r.document_date, r.currency, r.amount_minor, r.status,
             r.frozen_rate, r.applied_amount_minor, r.igtf_rate_percent, r.igtf_minor, r.total_paid_minor
      from billing.receipts r
      join sales.invoices inv on inv.id = r.invoice_id
      order by inv.invoice_number asc, r.document_date asc, r.amount_minor asc
    `),
    db.execute(sql`
      select gr.supplier_invoice_number, pay.document_date, pay.currency, pay.amount_minor,
             pay.status, pay.frozen_rate, pay.applied_amount_minor
      from billing.payments pay
      join purchasing.goods_receipts gr on gr.id = pay.goods_receipt_id
      order by gr.supplier_invoice_number asc, pay.document_date asc, pay.amount_minor asc
    `),
  ]);

  return {
    users: [...users],
    products: [...products],
    exchangeRates: [...exchangeRates],
    partners: [...partners],
    stockBalances: [...stockBalances],
    stockMovements: [...stockMovements],
    purchaseOrders: [...purchaseOrders],
    goodsReceipts: [...goodsReceipts],
    salesOrders: [...salesOrders],
    invoices: [...invoices],
    receipts: [...receipts],
    payments: [...payments],
  };
}

describe("database seed", () => {
  const databaseUrl = testDatabaseUrl();
  const config = loadConfig({ DATABASE_URL: databaseUrl });
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ db, close } = createDb(databaseUrl));
  });

  afterAll(async () => {
    await close();
  });

  beforeEach(async () => {
    await resetDatabase(db, { includeAuth: true });
  });

  it("populates a realistic dataset on an empty database and is idempotent and repeatable", async () => {
    const firstCounts = await runSeed(config, { today: () => FIXED_TODAY });
    const firstSnapshot = await readCanonicalSeedSnapshot(db);

    // One user per role
    expect(firstCounts.users).toBe(4);
    expect(firstSnapshot.users.map((u) => u.role)).toEqual([
      "admin",
      "warehouse",
      "purchasing",
      "sales",
    ]);

    // 30 daily BCV rates ending yesterday (leaving today unrecorded for E2E)
    expect(firstCounts.exchangeRates).toBe(30);
    expect(firstSnapshot.exchangeRates).toHaveLength(30);
    expect(firstSnapshot.exchangeRates[0]?.date).toBe("2026-11-05");
    expect(firstSnapshot.exchangeRates[29]?.date).toBe("2026-12-04");
    expect(firstSnapshot.exchangeRates.some((r) => r.date === FIXED_TODAY)).toBe(false);

    // Realistic product catalog (~30+, mixed IVA rates and all 5 units)
    expect(firstSnapshot.products.length).toBeGreaterThanOrEqual(30);
    expect(new Set(firstSnapshot.products.map((p) => p.tax_rate))).toEqual(
      new Set(["EXEMPT", "REDUCED", "GENERAL"]),
    );
    expect(new Set(firstSnapshot.products.map((p) => p.unit_of_measure))).toEqual(
      new Set(["UNIT", "BOX", "BULK", "KILOGRAM", "LITER"]),
    );

    // Suppliers and customers, with some partners being both
    const bothRoles = firstSnapshot.partners.filter((p) => p.is_supplier && p.is_customer);
    expect(bothRoles.length).toBeGreaterThanOrEqual(2);
    expect(firstSnapshot.partners.some((p) => p.is_supplier && !p.is_customer)).toBe(true);
    expect(firstSnapshot.partners.some((p) => !p.is_supplier && p.is_customer)).toBe(true);

    // Opening stock across products, including ACE-GIR-1L at 20 units × $2,50 ($50,00 total)
    expect(firstSnapshot.stockBalances.length).toBeGreaterThanOrEqual(15);
    expect(firstSnapshot.stockBalances).toContainEqual({
      sku: "ACE-GIR-1L",
      on_hand: "20.000",
      total_value_usd_minor: "5000",
    });

    // Issued documents across purchasing, sales and billing, with both currencies represented
    expect(firstSnapshot.goodsReceipts).toHaveLength(3);
    expect(new Set(firstSnapshot.goodsReceipts.map((gr) => gr.currency))).toEqual(
      new Set(["USD", "VES"]),
    );
    expect(firstSnapshot.invoices).toHaveLength(2);
    expect(new Set(firstSnapshot.invoices.map((inv) => inv.currency))).toEqual(
      new Set(["USD", "VES"]),
    );
    expect(firstSnapshot.receipts).toHaveLength(1);
    expect(Number(firstSnapshot.receipts[0]?.igtf_minor)).toBeGreaterThan(0);
    expect(firstSnapshot.payments).toHaveLength(1);

    // Positive outstanding balances on both receivables and payables
    expect(
      firstSnapshot.invoices.filter((inv) => Number(inv.outstanding_balance_minor) > 0),
    ).toHaveLength(2);
    expect(
      firstSnapshot.goodsReceipts.filter((gr) => Number(gr.outstanding_balance_minor) > 0),
    ).toHaveLength(3);

    // Idempotency: running the seed again on the already-seeded DB inserts nothing and changes nothing
    const repeatCounts = await runSeed(config, { today: () => FIXED_TODAY });
    expect(repeatCounts).toEqual({
      users: 0,
      products: 0,
      exchangeRates: 0,
      partners: 0,
      purchaseOrders: 0,
      goodsReceipts: 0,
      salesOrders: 0,
      invoices: 0,
      receipts: 0,
      payments: 0,
    });
    expect(await readCanonicalSeedSnapshot(db)).toEqual(firstSnapshot);

    // Repeatability: running the seed again on an empty DB produces the exact same data
    await resetDatabase(db, { includeAuth: true });
    const rerunCounts = await runSeed(config, { today: () => FIXED_TODAY });
    expect(rerunCounts).toEqual(firstCounts);
    expect(await readCanonicalSeedSnapshot(db)).toEqual(firstSnapshot);
  });
});
