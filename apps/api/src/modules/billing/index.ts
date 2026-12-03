// The only public API of the billing module (ADR-001): other code imports from here, never from
// domain/, application/, infrastructure/ or http/.
import { parseCalendarDate, todayCaracas } from "@cuadre/shared-kernel";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { Db, DbTransaction } from "../../db/client.ts";
import { openApiOptions } from "../../http/api-error.ts";
import type { ExchangeRatesModule } from "../exchange-rates/index.ts";
import type { SalesModule } from "../sales/index.ts";
import type {
  ReceiptDeps,
  ReceiptExchangeRatesPort,
  ReceiptInvoicePort,
} from "./application/receipt-repository.ts";
import { createReceiptRoutes } from "./http/receipts.routes.ts";
import { createDrizzleReceiptRepository } from "./infrastructure/drizzle-receipt-repository.ts";
import { seedReceipts } from "./infrastructure/seed-receipts.ts";

export function createBillingModule({
  db,
  sales,
  exchangeRates,
  igtfRatePercent,
  today = todayCaracas,
}: {
  db: Db;
  sales: Pick<
    SalesModule,
    | "findInvoiceForReceipt"
    | "findInvoicesForReceiptsByIds"
    | "listIssuedInvoicesForReceipts"
    | "lockInvoiceForReceipt"
    | "updateInvoiceOutstandingBalance"
  >;
  exchangeRates: Pick<ExchangeRatesModule, "lookupAndFreezeForDate">;
  igtfRatePercent: number;
  today?: () => string;
}) {
  const repository = createDrizzleReceiptRepository(db);

  const invoicesPort: ReceiptInvoicePort & {
    listIssuedInvoicesForReceipts: SalesModule["listIssuedInvoicesForReceipts"];
  } = {
    findInvoiceForReceipt: (id, tx) => sales.findInvoiceForReceipt(id, tx),
    findInvoicesForReceiptsByIds: (ids) => sales.findInvoicesForReceiptsByIds(ids),
    listIssuedInvoicesForReceipts: () => sales.listIssuedInvoicesForReceipts(),
    lockInvoiceForReceipt: (id, tx) => sales.lockInvoiceForReceipt(id, tx),
    updateInvoiceOutstandingBalance: (id, newBalanceMinor, tx) =>
      sales.updateInvoiceOutstandingBalance(id, newBalanceMinor, tx),
  };

  const exchangeRatesPort: ReceiptExchangeRatesPort = {
    lookupAndFreezeForDate: (date, tx: DbTransaction) =>
      exchangeRates.lookupAndFreezeForDate(date, tx),
  };

  const deps: ReceiptDeps = {
    repository,
    invoices: invoicesPort,
  };

  const resolvedToday = () => {
    const parsed = parseCalendarDate(today());
    if (!parsed.ok) throw new Error(`Invalid today() date: ${today()}`);
    return parsed.value;
  };

  const routes = new OpenAPIHono(openApiOptions);
  routes.route(
    "/",
    createReceiptRoutes(db, deps, exchangeRatesPort, igtfRatePercent, resolvedToday),
  );

  return {
    /** Mounted by the app under `/api`. */
    routes,
    /** Loads a realistic demo receipt; safe to run again. */
    seed: () =>
      seedReceipts(
        {
          db,
          repository,
          invoices: invoicesPort,
          exchangeRates: exchangeRatesPort,
          igtfRatePercent,
        },
        resolvedToday(),
      ),
  };
}
