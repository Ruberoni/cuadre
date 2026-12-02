// The only public API of the sales module (ADR-001): other code imports from here, never from
// domain/, application/, infrastructure/ or http/.
import { parseCalendarDate, todayCaracas } from "@cuadre/shared-kernel";
import type { Db } from "../../db/client.ts";
import type { CatalogModule } from "../catalog/index.ts";
import type { PartnersModule } from "../partners/index.ts";
import type { SalesLookups } from "./application/sales-order-repository.ts";
import { createSalesOrderRoutes } from "./http/sales-orders.routes.ts";
import { createDrizzleSalesOrderRepository } from "./infrastructure/drizzle-sales-order-repository.ts";
import { seedSalesOrders } from "./infrastructure/seed-sales-orders.ts";

export function createSalesModule({
  db,
  partners,
  catalog,
  today = todayCaracas,
}: {
  db: Db;
  partners: PartnersModule;
  catalog: CatalogModule;
  today?: () => string;
}) {
  const repository = createDrizzleSalesOrderRepository(db);
  const lookups: SalesLookups = {
    findCustomerById: (id) => partners.findCustomerById(id),
    findCustomersByIds: (ids) => partners.findCustomersByIds(ids),
    findProductsByIds: (ids, tx) => catalog.findProductsByIds(ids, tx),
  };
  const resolvedToday = () => {
    const parsed = parseCalendarDate(today());
    if (!parsed.ok) throw new Error(`Invalid today() date: ${today()}`);
    return parsed.value;
  };

  return {
    /** Mounted by the app under `/api`. */
    routes: createSalesOrderRoutes(repository, lookups, resolvedToday),
    /** Loads realistic demo sales orders; safe to run again. */
    seed: () =>
      seedSalesOrders(
        repository,
        lookups,
        {
          listCustomers: () => partners.listAllCustomers(),
          listProducts: () => catalog.listAllProducts(),
        },
        resolvedToday(),
      ),
  };
}

export type SalesModule = ReturnType<typeof createSalesModule>;
