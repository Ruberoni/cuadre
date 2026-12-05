import {
  ApiError,
  OutstandingBalancesResponse,
  PAYABLE_ROLES,
  RECEIVABLE_ROLES,
} from "@cuadre/contracts";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { allowRoles } from "../../../auth/roles.ts";
import {
  errorBody,
  forbiddenResponse,
  openApiOptions,
  unauthorizedResponse,
} from "../../../http/api-error.ts";
import { listPayableBalancesUseCase } from "../application/list-payable-balances.ts";
import { listReceivableBalancesUseCase } from "../application/list-receivable-balances.ts";
import type {
  PayableBalancesPort,
  ReceivableBalancesPort,
} from "../application/outstanding-balance-ports.ts";
import type { OutstandingBalancesSummary } from "../domain/outstanding-balance.ts";

function toOutstandingBalancesDto(
  summary: OutstandingBalancesSummary,
): OutstandingBalancesResponse {
  return {
    items: summary.items.map((item) => ({
      id: item.id,
      documentNumber: item.documentNumber,
      documentDate: item.documentDate,
      partner: {
        id: item.partner.id,
        rif: item.partner.rif,
        name: item.partner.name,
      },
      currency: item.currency,
      total: { minorUnits: item.total.minorUnits, currency: item.total.currency },
      outstandingBalance: {
        minorUnits: item.outstandingBalance.minorUnits,
        currency: item.outstandingBalance.currency,
      },
    })),
    totals: {
      usd: { minorUnits: summary.totals.usd.minorUnits, currency: summary.totals.usd.currency },
      ves: { minorUnits: summary.totals.ves.minorUnits, currency: summary.totals.ves.currency },
    },
  };
}

const TAGS = ["Billing"];

const listReceivableBalancesRoute = createRoute({
  method: "get",
  path: "/outstanding-balances/receivable",
  tags: TAGS,
  middleware: [allowRoles(RECEIVABLE_ROLES.read)] as const,
  responses: {
    200: {
      description:
        "Issued invoices with a positive receivable balance and separate USD/VES totals.",
      content: { "application/json": { schema: OutstandingBalancesResponse } },
    },
    500: {
      description: "Unexpected internal error (e.g. persisted total overflow).",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const listPayableBalancesRoute = createRoute({
  method: "get",
  path: "/outstanding-balances/payable",
  tags: TAGS,
  middleware: [allowRoles(PAYABLE_ROLES.read)] as const,
  responses: {
    200: {
      description:
        "Issued goods receipts with a positive payable balance and separate USD/VES totals.",
      content: { "application/json": { schema: OutstandingBalancesResponse } },
    },
    500: {
      description: "Unexpected internal error (e.g. persisted total overflow).",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

export function createOutstandingBalanceRoutes(
  receivablePort: ReceivableBalancesPort,
  payablePort: PayableBalancesPort,
) {
  const routes = new OpenAPIHono(openApiOptions);

  routes.openapi(listReceivableBalancesRoute, async (c) => {
    const result = await listReceivableBalancesUseCase(receivablePort);
    if (!result.ok) {
      return c.json(errorBody("INTERNAL_ERROR"), 500);
    }
    return c.json(toOutstandingBalancesDto(result.value), 200);
  });

  routes.openapi(listPayableBalancesRoute, async (c) => {
    const result = await listPayableBalancesUseCase(payablePort);
    if (!result.ok) {
      return c.json(errorBody("INTERNAL_ERROR"), 500);
    }
    return c.json(toOutstandingBalancesDto(result.value), 200);
  });

  return routes;
}
