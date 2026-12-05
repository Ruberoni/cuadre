// The only public API of the billing module (ADR-001): other code imports from here, never from
// domain/, application/, infrastructure/ or http/.
import { parseCalendarDate, todayCaracas } from "@cuadre/shared-kernel";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { Db, DbTransaction } from "../../db/client.ts";
import { openApiOptions } from "../../http/api-error.ts";
import type { ExchangeRatesModule } from "../exchange-rates/index.ts";
import type { PurchasingModule } from "../purchasing/index.ts";
import type { SalesModule } from "../sales/index.ts";
import type { PaymentDeps, PaymentGoodsReceiptPort } from "./application/payment-repository.ts";
import type {
  ReceiptDeps,
  ReceiptExchangeRatesPort,
  ReceiptInvoicePort,
} from "./application/receipt-repository.ts";
import { createOutstandingBalanceRoutes } from "./http/outstanding-balances.routes.ts";
import { createPaymentRoutes } from "./http/payments.routes.ts";
import { createReceiptRoutes } from "./http/receipts.routes.ts";
import { createDrizzleOutstandingBalanceRepository } from "./infrastructure/drizzle-outstanding-balance-repository.ts";
import { createDrizzlePaymentRepository } from "./infrastructure/drizzle-payment-repository.ts";
import { createDrizzleReceiptRepository } from "./infrastructure/drizzle-receipt-repository.ts";
import { seedPayments } from "./infrastructure/seed-payments.ts";
import { seedReceipts } from "./infrastructure/seed-receipts.ts";

export function createBillingModule({
  db,
  sales,
  purchasing,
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
  purchasing: Pick<
    PurchasingModule,
    | "findGoodsReceiptForPayment"
    | "findGoodsReceiptsForPaymentsByIds"
    | "listIssuedGoodsReceiptsForPayments"
    | "lockGoodsReceiptForPayment"
    | "updateGoodsReceiptOutstandingBalance"
  >;
  exchangeRates: Pick<ExchangeRatesModule, "lookupAndFreezeForDate">;
  igtfRatePercent: number;
  today?: () => string;
}) {
  const repository = createDrizzleReceiptRepository(db);
  const paymentRepository = createDrizzlePaymentRepository(db);
  const outstandingBalanceRepository = createDrizzleOutstandingBalanceRepository(db);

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

  const goodsReceiptsPort: PaymentGoodsReceiptPort = {
    findGoodsReceiptForPayment: (id, tx) => purchasing.findGoodsReceiptForPayment(id, tx),
    findGoodsReceiptsForPaymentsByIds: (ids) => purchasing.findGoodsReceiptsForPaymentsByIds(ids),
    listIssuedGoodsReceiptsForPayments: () => purchasing.listIssuedGoodsReceiptsForPayments(),
    lockGoodsReceiptForPayment: (id, tx) => purchasing.lockGoodsReceiptForPayment(id, tx),
    updateGoodsReceiptOutstandingBalance: (id, newBalanceMinor, tx) =>
      purchasing.updateGoodsReceiptOutstandingBalance(id, newBalanceMinor, tx),
  };

  const exchangeRatesPort: ReceiptExchangeRatesPort = {
    lookupAndFreezeForDate: (date, tx: DbTransaction) =>
      exchangeRates.lookupAndFreezeForDate(date, tx),
  };

  const deps: ReceiptDeps = {
    repository,
    invoices: invoicesPort,
  };

  const paymentDeps: PaymentDeps = {
    repository: paymentRepository,
    goodsReceipts: goodsReceiptsPort,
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
  routes.route("/", createPaymentRoutes(db, paymentDeps, exchangeRatesPort, resolvedToday));
  routes.route(
    "/",
    createOutstandingBalanceRoutes({
      repository: outstandingBalanceRepository,
      invoices: invoicesPort,
      goodsReceipts: goodsReceiptsPort,
    }),
  );

  return {
    /** Mounted by the app under `/api`. */
    routes,
    /** Loads one realistic demo receipt and payment; safe to run again. */
    seed: async () => {
      const receipts = await seedReceipts(
        {
          db,
          repository,
          invoices: invoicesPort,
          exchangeRates: exchangeRatesPort,
          igtfRatePercent,
        },
        resolvedToday(),
      );
      const payments = await seedPayments(
        {
          db,
          repository: paymentRepository,
          goodsReceipts: goodsReceiptsPort,
          exchangeRates: exchangeRatesPort,
        },
        resolvedToday(),
      );
      return { receipts, payments };
    },
  };
}
