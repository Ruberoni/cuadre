import {
  ListPayablesResponse,
  ListReceivablesResponse,
  type MoneyDto,
  PAYMENT_ROLES,
  RECEIPT_ROLES,
} from "@cuadre/contracts";
import type { Money } from "@cuadre/shared-kernel";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { allowRoles } from "../../../auth/roles.ts";
import {
  forbiddenResponse,
  openApiOptions,
  unauthorizedResponse,
} from "../../../http/api-error.ts";
import { listPayablesUseCase } from "../application/list-payables.ts";
import { listReceivablesUseCase } from "../application/list-receivables.ts";
import type {
  OutstandingBalanceDeps,
  PayableBalanceRow,
  ReceivableBalanceRow,
} from "../application/outstanding-balances.ts";

const TAGS = ["Billing"];

function toMoneyDto(amount: Money): MoneyDto {
  return { minorUnits: amount.minorUnits, currency: amount.currency };
}

function toReceivableDto(row: ReceivableBalanceRow): ListReceivablesResponse["items"][number] {
  return {
    invoiceId: row.invoiceId,
    invoiceNumber: row.invoiceNumber,
    documentDate: row.documentDate,
    customerName: row.customerName,
    customerRif: row.customerRif,
    currency: row.currency,
    total: toMoneyDto(row.total),
    outstandingBalance: toMoneyDto(row.outstandingBalance),
  };
}

function toPayableDto(row: PayableBalanceRow): ListPayablesResponse["items"][number] {
  return {
    goodsReceiptId: row.goodsReceiptId,
    supplierInvoiceNumber: row.supplierInvoiceNumber,
    documentDate: row.documentDate,
    supplierName: row.supplierName,
    supplierRif: row.supplierRif,
    currency: row.currency,
    total: toMoneyDto(row.total),
    outstandingBalance: toMoneyDto(row.outstandingBalance),
  };
}

export function createOutstandingBalanceRoutes(deps: OutstandingBalanceDeps): OpenAPIHono {
  const app = new OpenAPIHono(openApiOptions);

  const listReceivablesRoute = createRoute({
    method: "get",
    path: "/receivables",
    tags: TAGS,
    middleware: [allowRoles(RECEIPT_ROLES.read)] as const,
    responses: {
      200: {
        description:
          "Issued invoices with an outstanding balance, oldest first, with totals per currency.",
        content: { "application/json": { schema: ListReceivablesResponse } },
      },
      ...unauthorizedResponse,
      ...forbiddenResponse,
    },
  });

  const listPayablesRoute = createRoute({
    method: "get",
    path: "/payables",
    tags: TAGS,
    middleware: [allowRoles(PAYMENT_ROLES.read)] as const,
    responses: {
      200: {
        description:
          "Issued goods receipts with an outstanding balance, oldest first, with totals per currency.",
        content: { "application/json": { schema: ListPayablesResponse } },
      },
      ...unauthorizedResponse,
      ...forbiddenResponse,
    },
  });

  app.openapi(listReceivablesRoute, async (c) => {
    const result = await listReceivablesUseCase(deps);
    return c.json(
      {
        items: result.items.map(toReceivableDto),
        outstandingByCurrency: result.outstandingByCurrency.map(toMoneyDto),
      },
      200,
    );
  });

  app.openapi(listPayablesRoute, async (c) => {
    const result = await listPayablesUseCase(deps);
    return c.json(
      {
        items: result.items.map(toPayableDto),
        outstandingByCurrency: result.outstandingByCurrency.map(toMoneyDto),
      },
      200,
    );
  });

  return app;
}
