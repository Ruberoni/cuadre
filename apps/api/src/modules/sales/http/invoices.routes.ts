import {
  ApiError,
  type BusinessInfo,
  CreateInvoiceRequest,
  INVOICE_ROLES,
  Invoice,
  InvoiceIdParam,
  type InvoiceSummary,
  ListInvoicesQuery,
  ListInvoicesResponse,
  UpdateInvoiceRequest,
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
import type { InventoryModule } from "../../inventory/index.ts";
import { createInvoiceUseCase } from "../application/create-invoice.ts";
import { deleteInvoiceUseCase } from "../application/delete-invoice.ts";
import { getInvoiceUseCase } from "../application/get-invoice.ts";
import type {
  EnrichedInvoice,
  EnrichedInvoiceSummary,
  InvoiceDeps,
} from "../application/invoice-repository.ts";
import { issueInvoiceUseCase } from "../application/issue-invoice.ts";
import type { IssueSalesOrderExchangeRates } from "../application/issue-sales-order.ts";
import { listInvoicesUseCase } from "../application/list-invoices.ts";
import { updateInvoiceUseCase } from "../application/update-invoice.ts";
import {
  CREATE_INVOICE_ERROR_STATUS,
  DELETE_INVOICE_ERROR_STATUS,
  GET_INVOICE_ERROR_STATUS,
  ISSUE_INVOICE_ERROR_STATUS,
  UPDATE_INVOICE_ERROR_STATUS,
} from "./error-status.ts";

function toInvoiceDto(enriched: EnrichedInvoice, business: BusinessInfo): Invoice {
  const { invoice, order, customer } = enriched;
  const sourceLines = invoice.status === "ISSUED" ? invoice.lines : order.lines;

  return {
    id: invoice.id,
    invoiceNumber: enriched.formattedNumber,
    business,
    salesOrder: { id: order.id, documentDate: order.documentDate },
    customer: { id: customer.id, rif: customer.rif, name: customer.name },
    currency: invoice.currency,
    documentDate: invoice.documentDate,
    status: invoice.status,
    frozenRate: invoice.frozenRate === null ? null : rateToString(invoice.frozenRate),
    lines: sourceLines.map((line, index) => {
      const product = enriched.productsById.get(line.productId);
      const lineTotal = enriched.totals.lineTotals[index];
      if (product === undefined || lineTotal === undefined) {
        throw new Error(`Missing product or line total for invoice line ${line.id}`);
      }
      return {
        id: line.id,
        productId: line.productId,
        productSku: product.sku,
        productName: product.name,
        unitOfMeasure: product.unitOfMeasure,
        taxRate:
          "taxRate" in line
            ? (line as { readonly taxRate: typeof product.taxRate }).taxRate
            : product.taxRate,
        quantity: quantityToString(line.quantity),
        unitPrice: { minorUnits: line.unitPrice.minorUnits, currency: line.unitPrice.currency },
        lineTotal: { minorUnits: lineTotal.minorUnits, currency: lineTotal.currency },
      };
    }),
    totals: toDocumentTotalsDto(enriched.totals),
    vesTotalEquivalent:
      enriched.vesTotalEquivalent === null
        ? null
        : {
            minorUnits: enriched.vesTotalEquivalent.minorUnits,
            currency: enriched.vesTotalEquivalent.currency,
          },
    outstandingBalance:
      invoice.outstandingBalance === null
        ? null
        : {
            minorUnits: invoice.outstandingBalance.minorUnits,
            currency: invoice.outstandingBalance.currency,
          },
  };
}

function toInvoiceSummaryDto(enriched: EnrichedInvoiceSummary): InvoiceSummary {
  const { invoice, customer } = enriched;
  return {
    id: invoice.id,
    invoiceNumber: enriched.formattedNumber,
    salesOrderId: invoice.salesOrderId,
    customer: { id: customer.id, rif: customer.rif, name: customer.name },
    currency: invoice.currency,
    documentDate: invoice.documentDate,
    status: invoice.status,
    lineCount: enriched.lineCount,
    totals: toDocumentTotalsDto(enriched.totals),
    outstandingBalance:
      invoice.outstandingBalance === null
        ? null
        : {
            minorUnits: invoice.outstandingBalance.minorUnits,
            currency: invoice.outstandingBalance.currency,
          },
  };
}

const TAGS = ["Sales"];

const listInvoicesRoute = createRoute({
  method: "get",
  path: "/invoices",
  tags: TAGS,
  middleware: [allowRoles(INVOICE_ROLES.read)] as const,
  request: { query: ListInvoicesQuery },
  responses: {
    200: {
      description: "A page of invoices.",
      content: { "application/json": { schema: ListInvoicesResponse } },
    },
    400: {
      description: "Invalid query parameters.",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const getInvoiceRoute = createRoute({
  method: "get",
  path: "/invoices/{id}",
  tags: TAGS,
  middleware: [allowRoles(INVOICE_ROLES.read)] as const,
  request: { params: InvoiceIdParam },
  responses: {
    200: {
      description: "Invoice details.",
      content: { "application/json": { schema: Invoice } },
    },
    404: {
      description: "Invoice not found.",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const createInvoiceRoute = createRoute({
  method: "post",
  path: "/invoices",
  tags: TAGS,
  middleware: [allowRoles(INVOICE_ROLES.write)] as const,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: CreateInvoiceRequest } },
    },
  },
  responses: {
    201: {
      description: "Draft invoice created.",
      content: { "application/json": { schema: Invoice } },
    },
    400: {
      description: "Invalid invoice fields.",
      content: { "application/json": { schema: ApiError } },
    },
    409: {
      description:
        "The sales order is not issued (`SALES_ORDER_NOT_ISSUED`) or already has an invoice (`INVOICE_ALREADY_EXISTS`).",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const updateInvoiceRoute = createRoute({
  method: "put",
  path: "/invoices/{id}",
  tags: TAGS,
  middleware: [allowRoles(INVOICE_ROLES.write)] as const,
  request: {
    params: InvoiceIdParam,
    body: {
      required: true,
      content: { "application/json": { schema: UpdateInvoiceRequest } },
    },
  },
  responses: {
    200: {
      description: "Draft invoice updated.",
      content: { "application/json": { schema: Invoice } },
    },
    400: {
      description: "Invalid invoice fields.",
      content: { "application/json": { schema: ApiError } },
    },
    404: {
      description: "Invoice not found.",
      content: { "application/json": { schema: ApiError } },
    },
    409: {
      description: "The invoice is no longer a draft.",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const deleteInvoiceRoute = createRoute({
  method: "delete",
  path: "/invoices/{id}",
  tags: TAGS,
  middleware: [allowRoles(INVOICE_ROLES.write)] as const,
  request: { params: InvoiceIdParam },
  responses: {
    204: { description: "Draft invoice deleted." },
    404: {
      description: "Invoice not found.",
      content: { "application/json": { schema: ApiError } },
    },
    409: {
      description: "The invoice is no longer a draft.",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const issueInvoiceRoute = createRoute({
  method: "post",
  path: "/invoices/{id}/issue",
  tags: TAGS,
  middleware: [allowRoles(INVOICE_ROLES.write)] as const,
  request: { params: InvoiceIdParam },
  responses: {
    200: {
      description:
        "Invoice issued: number assigned, rate frozen, stock lowered, receivable balance opened.",
      content: { "application/json": { schema: Invoice } },
    },
    400: {
      description: "Document date is in the future or an amount is out of range.",
      content: { "application/json": { schema: ApiError } },
    },
    404: {
      description: "Invoice not found.",
      content: { "application/json": { schema: ApiError } },
    },
    409: {
      description:
        "Cannot be issued (`DOCUMENT_NOT_DRAFT`, `EMPTY_DOCUMENT`, `SALES_ORDER_NOT_ISSUED`, `MISSING_EXCHANGE_RATE`, or `INSUFFICIENT_STOCK`).",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

export function createInvoiceRoutes(
  db: Db,
  deps: InvoiceDeps,
  exchangeRates: IssueSalesOrderExchangeRates,
  inventory: Pick<InventoryModule, "recordOutboundMovements">,
  business: BusinessInfo,
  today: () => CalendarDate,
): OpenAPIHono {
  const routes = new OpenAPIHono(openApiOptions);

  routes.openapi(listInvoicesRoute, async (c) => {
    const query = c.req.valid("query");
    const result = await listInvoicesUseCase(deps, { page: query.page });
    return c.json(
      {
        items: result.items.map(toInvoiceSummaryDto),
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
      },
      200,
    );
  });

  routes.openapi(getInvoiceRoute, async (c) => {
    const { id } = c.req.valid("param");
    const result = await getInvoiceUseCase(deps, id);
    if (!result.ok) {
      return c.json(errorBody(result.error), GET_INVOICE_ERROR_STATUS[result.error]);
    }
    return c.json(toInvoiceDto(result.value, business), 200);
  });

  routes.openapi(createInvoiceRoute, async (c) => {
    const body = c.req.valid("json");
    const result = await createInvoiceUseCase(deps, body, today());
    if (!result.ok) {
      if (result.error === "VALIDATION_ERROR") {
        return c.json(
          errorBody(result.error, { issues: result.issues }),
          CREATE_INVOICE_ERROR_STATUS[result.error],
        );
      }
      return c.json(errorBody(result.error), CREATE_INVOICE_ERROR_STATUS[result.error]);
    }
    return c.json(toInvoiceDto(result.value, business), 201);
  });

  routes.openapi(updateInvoiceRoute, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const result = await updateInvoiceUseCase(deps, id, body, today());
    if (!result.ok) {
      if (result.error === "VALIDATION_ERROR") {
        return c.json(
          errorBody(result.error, { issues: result.issues }),
          UPDATE_INVOICE_ERROR_STATUS[result.error],
        );
      }
      return c.json(errorBody(result.error), UPDATE_INVOICE_ERROR_STATUS[result.error]);
    }
    return c.json(toInvoiceDto(result.value, business), 200);
  });

  routes.openapi(deleteInvoiceRoute, async (c) => {
    const { id } = c.req.valid("param");
    const result = await deleteInvoiceUseCase(deps.repository, id);
    if (!result.ok) {
      return c.json(errorBody(result.error), DELETE_INVOICE_ERROR_STATUS[result.error]);
    }
    return c.body(null, 204);
  });

  routes.openapi(issueInvoiceRoute, async (c) => {
    const { id } = c.req.valid("param");
    const result = await issueInvoiceUseCase(
      { ...deps, db, exchangeRates, inventory },
      id,
      today(),
    );
    if (!result.ok) {
      if (result.error === "VALIDATION_ERROR") {
        return c.json(
          errorBody(result.error, { issues: result.issues }),
          ISSUE_INVOICE_ERROR_STATUS[result.error],
        );
      }
      if (result.error === "MISSING_EXCHANGE_RATE") {
        return c.json(
          errorBody(result.error, { date: result.date }),
          ISSUE_INVOICE_ERROR_STATUS[result.error],
        );
      }
      if (result.error === "INSUFFICIENT_STOCK") {
        return c.json(
          errorBody(result.error, result.sku === undefined ? undefined : { sku: result.sku }),
          ISSUE_INVOICE_ERROR_STATUS[result.error],
        );
      }
      return c.json(errorBody(result.error), ISSUE_INVOICE_ERROR_STATUS[result.error]);
    }
    return c.json(toInvoiceDto(result.value, business), 200);
  });

  return routes;
}
