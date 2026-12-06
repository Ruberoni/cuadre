import { fileURLToPath } from "node:url";
import { todayCaracas } from "@cuadre/shared-kernel";
import { createAuthFromConfig, seedUsers } from "../auth/index.ts";
import { type Config, loadConfig } from "../config.ts";
import { createBillingModule } from "../modules/billing/index.ts";
import { createCatalogModule } from "../modules/catalog/index.ts";
import { createExchangeRatesModule } from "../modules/exchange-rates/index.ts";
import { createInventoryModule } from "../modules/inventory/index.ts";
import { createPartnersModule } from "../modules/partners/index.ts";
import { createPurchasingModule } from "../modules/purchasing/index.ts";
import { createSalesModule } from "../modules/sales/index.ts";
import { createDb } from "./client.ts";

/**
 * Loads the seeded users (one per role) and, unless `usersOnly`, the fictitious demo data of every
 * module. Safe to run more than once.
 */
export async function runSeed(
  config: Config,
  { usersOnly = false, today }: { usersOnly?: boolean; today?: () => string } = {},
): Promise<{
  users: number;
  products: number;
  exchangeRates: number;
  partners: number;
  purchaseOrders: number;
  goodsReceipts: number;
  salesOrders: number;
  invoices: number;
  receipts: number;
  payments: number;
}> {
  // The seeded users have a published test password: never on a production database.
  if (config.NODE_ENV === "production") throw new Error("Refusing to seed in production.");
  // Pin one calendar date for the entire seed run so modules stay consistent even across midnight.
  const seedToday = today ? today() : todayCaracas();
  const fixedToday = () => seedToday;
  const { db, close } = createDb(config.DATABASE_URL);
  try {
    const users = await seedUsers(db, createAuthFromConfig(db, config));
    const catalog = createCatalogModule({ db });
    const exchangeRatesModule = createExchangeRatesModule({ db, today: fixedToday });
    const partnersModule = createPartnersModule({ db });
    const inventoryModule = createInventoryModule({ db });
    const purchasing = createPurchasingModule({
      db,
      partners: partnersModule,
      catalog,
      exchangeRates: exchangeRatesModule,
      inventory: inventoryModule,
      today: fixedToday,
    });
    const sales = createSalesModule({
      db,
      partners: partnersModule,
      catalog,
      exchangeRates: exchangeRatesModule,
      inventory: inventoryModule,
      business: config.business,
      today: fixedToday,
    });
    const billing = createBillingModule({
      db,
      sales,
      purchasing,
      exchangeRates: exchangeRatesModule,
      igtfRatePercent: config.IGTF_RATE_PERCENT,
      today: fixedToday,
    });

    const products = usersOnly ? 0 : await catalog.seed();
    const exchangeRates = usersOnly ? 0 : await exchangeRatesModule.seed();
    const partners = usersOnly ? 0 : await partnersModule.seed();
    const { purchaseOrders, goodsReceipts } = usersOnly
      ? { purchaseOrders: 0, goodsReceipts: 0 }
      : await purchasing.seed();
    const { salesOrders, invoices } = usersOnly
      ? { salesOrders: 0, invoices: 0 }
      : await sales.seed();
    const { receipts, payments } = usersOnly ? { receipts: 0, payments: 0 } : await billing.seed();
    return {
      users,
      products,
      exchangeRates,
      partners,
      purchaseOrders,
      goodsReceipts,
      salesOrders,
      invoices,
      receipts,
      payments,
    };
  } finally {
    await close();
  }
}

// Run as a script: `pnpm db:seed` (everything) or `pnpm db:seed:users` (`--users-only`).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const usersOnly = process.argv.includes("--users-only");
  const {
    users,
    products,
    exchangeRates,
    partners,
    purchaseOrders,
    goodsReceipts,
    salesOrders,
    invoices,
    receipts,
    payments,
  } = await runSeed(loadConfig(), { usersOnly });
  console.log(
    `Seeded ${users} new users${usersOnly ? "" : `, ${products} new products, ${exchangeRates} new exchange rates, ${partners} new partners, ${purchaseOrders} new purchase orders, ${goodsReceipts} new goods receipts, ${salesOrders} new sales orders, ${invoices} new invoices, ${receipts} new receipts, and ${payments} new payments`}.`,
  );
}
