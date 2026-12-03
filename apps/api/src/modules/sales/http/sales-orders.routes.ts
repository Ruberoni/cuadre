import {
  ApiError,
  ListSalesOrdersQuery,
  ListSalesOrdersResponse,
  SALES_ORDER_ROLES,
  SalesOrder,
  SalesOrderIdParam,
  type SalesOrderSummary,
  type SalesOrderTotals,
  SaveSalesOrderRequest,
} from "@cuadre/contracts";
import { type CalendarDate, quantityToString, rateToString } from "@cuadre/shared-kernel";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { allowRoles } from "../../../auth/roles.ts";
import type { Db } from "../../../db/client.ts";
import {
  errorBody,
  forbiddenResponse,
  openApiOptions,
  unauthorizedResponse,
} from "../../../http/api-error.ts";
import { toDocumentTotalsDto } from "../../../http/document-totals-dto.ts";
import { createSalesOrderUseCase } from "../application/create-sales-order.ts";
import { deleteSalesOrderUseCase } from "../application/delete-sales-order.ts";
import { getSalesOrderUseCase } from "../application/get-sales-order.ts";
import type { InvoiceRepository } from "../application/invoice-repository.ts";
import {
  type IssueSalesOrderExchangeRates,
  issueSalesOrderUseCase,
} from "../application/issue-sales-order.ts";
import { listSalesOrdersUseCase } from "../application/list-sales-orders.ts";
import type {
  EnrichedSalesOrder,
  SalesLookups,
  SalesOrderRepository,
} from "../application/sales-order-repository.ts";
import { updateSalesOrderUseCase } from "../application/update-sales-order.ts";
import {
  CREATE_SALES_ORDER_ERROR_STATUS,
  DELETE_SALES_ORDER_ERROR_STATUS,
  GET_SALES_ORDER_ERROR_STATUS,
  ISSUE_SALES_ORDER_ERROR_STATUS,
  UPDATE_SALES_ORDER_ERROR_STATUS,
} from "./error-status.ts";

function toTotalsDto(enriched: EnrichedSalesOrder): SalesOrderTotals {
  return toDocumentTotalsDto(enriched.totals);
}

function toSalesOrderDto(enriched: EnrichedSalesOrder): SalesOrder {
  return {
    id: enriched.order.id,
    customer: {
      id: enriched.customer.id,
      rif: enriched.customer.rif,
      name: enriched.customer.name,
    },
    documentDate: enriched.order.documentDate,
    status: enriched.order.status,
    frozenRate: enriched.order.frozenRate === null ? null : rateToString(enriched.order.frozenRate),
    lines: enriched.order.lines.map((line, index) => {
      const product = enriched.productsById.get(line.productId);
      const lineTotal = enriched.totals.lineTotals[index];
      if (product === undefined || lineTotal === undefined) {
        throw new Error(`Missing product or line total for line ${line.id}`);
      }
      return {
        id: line.id,
        productId: line.productId,
        productSku: product.sku,
        productName: product.name,
        unitOfMeasure: product.unitOfMeasure,
        taxRate: product.taxRate,
        quantity: quantityToString(line.quantity),
        unitPrice: { minorUnits: line.unitPrice.minorUnits, currency: line.unitPrice.currency },
        lineTotal: { minorUnits: lineTotal.minorUnits, currency: lineTotal.currency },
      };
    }),
    totals: toTotalsDto(enriched),
    vesTotalEquivalent:
      enriched.vesTotalEquivalent === null
        ? null
        : {
            minorUnits: enriched.vesTotalEquivalent.minorUnits,
            currency: enriched.vesTotalEquivalent.currency,
          },
    invoice: enriched.invoice,
  };
}

function toSalesOrderSummaryDto(enriched: EnrichedSalesOrder): SalesOrderSummary {
  return {
    id: enriched.order.id,
    customer: {
      id: enriched.customer.id,
      rif: enriched.customer.rif,
      name: enriched.customer.name,
    },
    documentDate: enriched.order.documentDate,
    status: enriched.order.status,
    frozenRate: enriched.order.frozenRate === null ? null : rateToString(enriched.order.frozenRate),
    lineCount: enriched.order.lines.length,
    totals: toTotalsDto(enriched),
    vesTotalEquivalent:
      enriched.vesTotalEquivalent === null
        ? null
        : {
            minorUnits: enriched.vesTotalEquivalent.minorUnits,
            currency: enriched.vesTotalEquivalent.currency,
          },
    invoice: enriched.invoice,
  };
}

const listSalesOrdersRoute = createRoute({
  method: "get",
  path: "/sales-orders",
  tags: ["Sales"],
  middleware: [allowRoles(SALES_ORDER_ROLES.read)] as const,
  request: { query: ListSalesOrdersQuery },
  responses: {
    200: {
      description: "A page of sales orders.",
      content: { "application/json": { schema: ListSalesOrdersResponse } },
    },
    400: {
      description: "Invalid query parameters.",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const getSalesOrderRoute = createRoute({
  method: "get",
  path: "/sales-orders/{id}",
  tags: ["Sales"],
  middleware: [allowRoles(SALES_ORDER_ROLES.read)] as const,
  request: { params: SalesOrderIdParam },
  responses: {
    200: {
      description: "Sales order details.",
      content: { "application/json": { schema: SalesOrder } },
    },
    404: {
      description: "Sales order not found.",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const createSalesOrderRoute = createRoute({
  method: "post",
  path: "/sales-orders",
  tags: ["Sales"],
  middleware: [allowRoles(SALES_ORDER_ROLES.write)] as const,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: SaveSalesOrderRequest } },
    },
  },
  responses: {
    201: {
      description: "Draft sales order created.",
      content: { "application/json": { schema: SalesOrder } },
    },
    400: {
      description: "Invalid sales order fields.",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const updateSalesOrderRoute = createRoute({
  method: "put",
  path: "/sales-orders/{id}",
  tags: ["Sales"],
  middleware: [allowRoles(SALES_ORDER_ROLES.write)] as const,
  request: {
    params: SalesOrderIdParam,
    body: {
      required: true,
      content: { "application/json": { schema: SaveSalesOrderRequest } },
    },
  },
  responses: {
    200: {
      description: "Draft sales order updated.",
      content: { "application/json": { schema: SalesOrder } },
    },
    400: {
      description: "Invalid sales order fields.",
      content: { "application/json": { schema: ApiError } },
    },
    404: {
      description: "Sales order not found.",
      content: { "application/json": { schema: ApiError } },
    },
    409: {
      description: "Sales order is no longer a draft.",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const deleteSalesOrderRoute = createRoute({
  method: "delete",
  path: "/sales-orders/{id}",
  tags: ["Sales"],
  middleware: [allowRoles(SALES_ORDER_ROLES.write)] as const,
  request: { params: SalesOrderIdParam },
  responses: {
    204: { description: "Draft sales order deleted." },
    404: {
      description: "Sales order not found.",
      content: { "application/json": { schema: ApiError } },
    },
    409: {
      description: "Sales order is no longer a draft.",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const issueSalesOrderRoute = createRoute({
  method: "post",
  path: "/sales-orders/{id}/issue",
  tags: ["Sales"],
  middleware: [allowRoles(SALES_ORDER_ROLES.write)] as const,
  request: { params: SalesOrderIdParam },
  responses: {
    200: {
      description: "Sales order issued and exchange rate frozen.",
      content: { "application/json": { schema: SalesOrder } },
    },
    400: {
      description: "Document date is in the future or VES equivalent is out of range.",
      content: { "application/json": { schema: ApiError } },
    },
    404: {
      description: "Sales order not found.",
      content: { "application/json": { schema: ApiError } },
    },
    409: {
      description:
        "Sales order cannot be issued (`DOCUMENT_NOT_DRAFT`, `EMPTY_DOCUMENT`, or `MISSING_EXCHANGE_RATE`).",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

export function createSalesOrderRoutes(
  db: Db,
  repository: SalesOrderRepository,
  lookups: SalesLookups,
  exchangeRates: IssueSalesOrderExchangeRates,
  today: () => CalendarDate,
  invoices?: Pick<InvoiceRepository, "findBySalesOrderIds">,
): OpenAPIHono {
  const routes = new OpenAPIHono(openApiOptions);

  routes.openapi(listSalesOrdersRoute, async (c) => {
    const query = c.req.valid("query");
    const result = await listSalesOrdersUseCase(
      repository,
      lookups,
      { page: query.page },
      invoices,
    );
    return c.json(
      {
        items: result.items.map(toSalesOrderSummaryDto),
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
      },
      200,
    );
  });

  routes.openapi(getSalesOrderRoute, async (c) => {
    const { id } = c.req.valid("param");
    const result = await getSalesOrderUseCase(repository, lookups, id, invoices);
    if (!result.ok) {
      return c.json(errorBody(result.error), GET_SALES_ORDER_ERROR_STATUS[result.error]);
    }
    return c.json(toSalesOrderDto(result.value), 200);
  });

  routes.openapi(createSalesOrderRoute, async (c) => {
    const body = c.req.valid("json");
    const result = await createSalesOrderUseCase(repository, lookups, body, today());
    if (!result.ok) {
      return c.json(
        errorBody(result.error, { issues: result.issues }),
        CREATE_SALES_ORDER_ERROR_STATUS[result.error],
      );
    }
    return c.json(toSalesOrderDto(result.value), 201);
  });

  routes.openapi(updateSalesOrderRoute, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const result = await updateSalesOrderUseCase(repository, lookups, id, body, today());
    if (!result.ok) {
      if (result.error === "VALIDATION_ERROR") {
        return c.json(
          errorBody(result.error, { issues: result.issues }),
          UPDATE_SALES_ORDER_ERROR_STATUS[result.error],
        );
      }
      return c.json(errorBody(result.error), UPDATE_SALES_ORDER_ERROR_STATUS[result.error]);
    }
    return c.json(toSalesOrderDto(result.value), 200);
  });

  routes.openapi(deleteSalesOrderRoute, async (c) => {
    const { id } = c.req.valid("param");
    const result = await deleteSalesOrderUseCase(repository, id);
    if (!result.ok) {
      return c.json(errorBody(result.error), DELETE_SALES_ORDER_ERROR_STATUS[result.error]);
    }
    return c.body(null, 204);
  });

  routes.openapi(issueSalesOrderRoute, async (c) => {
    const { id } = c.req.valid("param");
    const result = await issueSalesOrderUseCase(
      { db, repository, lookups, exchangeRates },
      id,
      today(),
    );
    if (!result.ok) {
      if (result.error === "VALIDATION_ERROR") {
        return c.json(
          errorBody(result.error, { issues: result.issues }),
          ISSUE_SALES_ORDER_ERROR_STATUS[result.error],
        );
      }
      if (result.error === "MISSING_EXCHANGE_RATE") {
        return c.json(
          errorBody(result.error, { date: result.date }),
          ISSUE_SALES_ORDER_ERROR_STATUS[result.error],
        );
      }
      return c.json(errorBody(result.error), ISSUE_SALES_ORDER_ERROR_STATUS[result.error]);
    }
    return c.json(toSalesOrderDto(result.value), 200);
  });

  return routes;
}
