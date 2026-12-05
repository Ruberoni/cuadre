// The only public API of the sales module (ADR-001): other code imports from here, never from
// domain/, application/, infrastructure/ or http/.
import type { BusinessInfo } from "@cuadre/contracts";
import { parseCalendarDate, todayCaracas } from "@cuadre/shared-kernel";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { Db, DbExecutor, DbTransaction } from "../../db/client.ts";
import { openApiOptions } from "../../http/api-error.ts";
import type { CatalogModule } from "../catalog/index.ts";
import type { ExchangeRatesModule } from "../exchange-rates/index.ts";
import type { InventoryModule } from "../inventory/index.ts";
import type { PartnersModule } from "../partners/index.ts";
import type { InvoiceDeps } from "./application/invoice-repository.ts";
import type { IssueSalesOrderExchangeRates } from "./application/issue-sales-order.ts";
import type { SalesLookups } from "./application/sales-order-repository.ts";
import { createInvoiceRoutes } from "./http/invoices.routes.ts";
import { createSalesOrderRoutes } from "./http/sales-orders.routes.ts";
import { createDrizzleInvoiceRepository } from "./infrastructure/drizzle-invoice-repository.ts";
import { createDrizzleSalesOrderRepository } from "./infrastructure/drizzle-sales-order-repository.ts";
import { seedInvoices } from "./infrastructure/seed-invoices.ts";
import { seedSalesOrders } from "./infrastructure/seed-sales-orders.ts";

export function createSalesModule({
  db,
  partners,
  catalog,
  exchangeRates,
  inventory,
  business,
  today = todayCaracas,
}: {
  db: Db;
  partners: PartnersModule;
  catalog: CatalogModule;
  exchangeRates: ExchangeRatesModule;
  inventory: Pick<InventoryModule, "recordOutboundMovements">;
  business: BusinessInfo;
  today?: () => string;
}) {
  const orderRepository = createDrizzleSalesOrderRepository(db);
  const invoiceRepository = createDrizzleInvoiceRepository(db);

  const lookups: SalesLookups = {
    findCustomerById: (id) => partners.findCustomerById(id),
    findCustomersByIds: (ids) => partners.findCustomersByIds(ids),
    findProductsByIds: (ids, tx) => catalog.findProductsByIds(ids, tx),
  };
  const exchangeRatesPort: IssueSalesOrderExchangeRates = {
    lookupAndFreezeForDate: (date: string, tx: DbTransaction) =>
      exchangeRates.lookupAndFreezeForDate(date, tx),
  };
  const invoiceDeps: InvoiceDeps = {
    repository: invoiceRepository,
    orders: orderRepository,
    lookups,
  };
  const resolvedToday = () => {
    const parsed = parseCalendarDate(today());
    if (!parsed.ok) throw new Error(`Invalid today() date: ${today()}`);
    return parsed.value;
  };

  const routes = new OpenAPIHono(openApiOptions);
  routes.route(
    "/",
    createSalesOrderRoutes(
      db,
      orderRepository,
      lookups,
      exchangeRatesPort,
      resolvedToday,
      invoiceRepository,
    ),
  );
  routes.route(
    "/",
    createInvoiceRoutes(db, invoiceDeps, exchangeRatesPort, inventory, business, resolvedToday),
  );

  return {
    /** Mounted by the app under `/api`. */
    routes,
    /** Read-only invoice number lookup for the inventory kardex (ADR-001). */
    findInvoiceNumbersByIds: (ids: readonly string[]) =>
      invoiceRepository.findInvoiceNumbersByIds(ids),
    /** Invoice lookup for billing receipts (ADR-001). */
    findInvoiceForReceipt: (id: string, tx?: DbExecutor) =>
      invoiceRepository.findInvoiceForReceipt(id, tx),
    /** Batch invoice lookup for billing receipt lists (ADR-001). */
    findInvoicesForReceiptsByIds: (ids: readonly string[]) =>
      invoiceRepository.findInvoicesForReceiptsByIds(ids),
    /** Issued invoice list for billing seed (ADR-001). */
    listIssuedInvoicesForReceipts: () => invoiceRepository.listIssuedInvoicesForReceipts(),
    /** Issued invoices with a positive balance, for billing outstanding balances (ADR-001). */
    listOutstandingInvoices: () => invoiceRepository.listOutstandingInvoices(),
    /** Lock invoice row for receipt issuing inside caller transaction (ADR-008). */
    lockInvoiceForReceipt: (id: string, tx: DbTransaction) =>
      invoiceRepository.lockInvoiceForReceipt(id, tx),
    /** Update invoice outstanding balance inside caller transaction (ADR-008). */
    updateInvoiceOutstandingBalance: (id: string, newBalanceMinor: number, tx: DbTransaction) =>
      invoiceRepository.updateInvoiceOutstandingBalance(id, newBalanceMinor, tx),
    /** Loads realistic demo sales orders and invoices; safe to run again. */
    seed: async () => {
      const currentToday = resolvedToday();
      const salesOrders = await seedSalesOrders(
        db,
        orderRepository,
        lookups,
        exchangeRatesPort,
        {
          listCustomers: () => partners.listAllCustomers(),
          listProducts: () => catalog.listAllProducts(),
        },
        currentToday,
      );
      const invoices = await seedInvoices(
        {
          ...invoiceDeps,
          db,
          exchangeRates: exchangeRatesPort,
          inventory,
          orderRepository,
        },
        currentToday,
      );
      return { salesOrders, invoices };
    },
  };
}

export type { InvoiceForReceipt } from "./application/invoice-repository.ts";
export type SalesModule = ReturnType<typeof createSalesModule>;
