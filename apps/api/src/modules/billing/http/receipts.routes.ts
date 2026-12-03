import {
  ApiError,
  CreateReceiptRequest,
  ListReceiptsQuery,
  ListReceiptsResponse,
  RECEIPT_ROLES,
  RECEIPTS_PAGE_SIZE,
  Receipt,
  ReceiptIdParam,
  type ReceiptSummary,
  UpdateReceiptRequest,
} from "@cuadre/contracts";
import { type CalendarDate, rateToString } from "@cuadre/shared-kernel";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { allowRoles } from "../../../auth/roles.ts";
import type { Db } from "../../../db/client.ts";
import {
  errorBody,
  forbiddenResponse,
  openApiOptions,
  unauthorizedResponse,
} from "../../../http/api-error.ts";
import { createReceiptUseCase } from "../application/create-receipt.ts";
import { deleteReceiptUseCase } from "../application/delete-receipt.ts";
import { getReceiptUseCase } from "../application/get-receipt.ts";
import { issueReceiptUseCase } from "../application/issue-receipt.ts";
import { listReceiptsUseCase } from "../application/list-receipts.ts";
import type {
  EnrichedReceipt,
  ReceiptDeps,
  ReceiptExchangeRatesPort,
} from "../application/receipt-repository.ts";
import { updateReceiptUseCase } from "../application/update-receipt.ts";
import {
  CREATE_RECEIPT_ERROR_STATUS,
  DELETE_RECEIPT_ERROR_STATUS,
  GET_RECEIPT_ERROR_STATUS,
  ISSUE_RECEIPT_ERROR_STATUS,
  UPDATE_RECEIPT_ERROR_STATUS,
} from "./error-status.ts";

function toReceiptDto(enriched: EnrichedReceipt): Receipt {
  const { receipt, invoice } = enriched;
  return {
    id: receipt.id,
    invoice: {
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      currency: invoice.currency,
      outstandingBalance:
        invoice.outstandingBalance === null
          ? null
          : {
              minorUnits: invoice.outstandingBalance.minorUnits,
              currency: invoice.outstandingBalance.currency,
            },
    },
    customer: {
      id: invoice.customerId,
      rif: invoice.customerRif ?? "",
      name: invoice.customerLegalName ?? "",
    },
    documentDate: receipt.documentDate,
    currency: receipt.currency,
    amount: { minorUnits: receipt.amount.minorUnits, currency: receipt.amount.currency },
    status: receipt.status,
    frozenRate: receipt.frozenRate === null ? null : rateToString(receipt.frozenRate),
    appliedAmount:
      receipt.appliedAmountMinor === null
        ? null
        : { minorUnits: receipt.appliedAmountMinor, currency: invoice.currency },
    igtfRatePercent: receipt.igtfRatePercent,
    igtf:
      receipt.igtf === null
        ? null
        : { minorUnits: receipt.igtf.minorUnits, currency: receipt.igtf.currency },
    totalPaid:
      receipt.totalPaid === null
        ? null
        : { minorUnits: receipt.totalPaid.minorUnits, currency: receipt.totalPaid.currency },
  };
}

function toReceiptSummaryDto(enriched: EnrichedReceipt): ReceiptSummary {
  const { receipt, invoice } = enriched;
  return {
    id: receipt.id,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    invoiceCurrency: invoice.currency,
    customer: {
      id: invoice.customerId,
      rif: invoice.customerRif ?? "",
      name: invoice.customerLegalName ?? "",
    },
    documentDate: receipt.documentDate,
    currency: receipt.currency,
    amount: { minorUnits: receipt.amount.minorUnits, currency: receipt.amount.currency },
    status: receipt.status,
    appliedAmount:
      receipt.appliedAmountMinor === null
        ? null
        : { minorUnits: receipt.appliedAmountMinor, currency: invoice.currency },
    igtf:
      receipt.igtf === null
        ? null
        : { minorUnits: receipt.igtf.minorUnits, currency: receipt.igtf.currency },
    totalPaid:
      receipt.totalPaid === null
        ? null
        : { minorUnits: receipt.totalPaid.minorUnits, currency: receipt.totalPaid.currency },
  };
}

const TAGS = ["Billing"];

const listReceiptsRoute = createRoute({
  method: "get",
  path: "/receipts",
  tags: TAGS,
  middleware: [allowRoles(RECEIPT_ROLES.read)] as const,
  request: { query: ListReceiptsQuery },
  responses: {
    200: {
      description: "Paged list of receipts, newest first.",
      content: { "application/json": { schema: ListReceiptsResponse } },
    },
    400: {
      description: "Invalid query parameters.",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const createReceiptRoute = createRoute({
  method: "post",
  path: "/receipts",
  tags: TAGS,
  middleware: [allowRoles(RECEIPT_ROLES.write)] as const,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: CreateReceiptRequest } },
    },
  },
  responses: {
    201: {
      description: "Draft receipt created.",
      content: { "application/json": { schema: Receipt } },
    },
    400: {
      description: "Invalid receipt fields.",
      content: { "application/json": { schema: ApiError } },
    },
    409: {
      description: "The invoice is not issued (`INVOICE_NOT_ISSUED`).",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const getReceiptRoute = createRoute({
  method: "get",
  path: "/receipts/{id}",
  tags: TAGS,
  middleware: [allowRoles(RECEIPT_ROLES.read)] as const,
  request: { params: ReceiptIdParam },
  responses: {
    200: {
      description: "Receipt detail.",
      content: { "application/json": { schema: Receipt } },
    },
    404: {
      description: "Receipt not found.",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const updateReceiptRoute = createRoute({
  method: "put",
  path: "/receipts/{id}",
  tags: TAGS,
  middleware: [allowRoles(RECEIPT_ROLES.write)] as const,
  request: {
    params: ReceiptIdParam,
    body: {
      required: true,
      content: { "application/json": { schema: UpdateReceiptRequest } },
    },
  },
  responses: {
    200: {
      description: "Draft receipt updated.",
      content: { "application/json": { schema: Receipt } },
    },
    400: {
      description: "Invalid receipt fields.",
      content: { "application/json": { schema: ApiError } },
    },
    404: {
      description: "Receipt not found.",
      content: { "application/json": { schema: ApiError } },
    },
    409: {
      description: "Issued receipts are immutable (`DOCUMENT_NOT_DRAFT`).",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const deleteReceiptRoute = createRoute({
  method: "delete",
  path: "/receipts/{id}",
  tags: TAGS,
  middleware: [allowRoles(RECEIPT_ROLES.write)] as const,
  request: { params: ReceiptIdParam },
  responses: {
    204: { description: "Draft receipt deleted." },
    404: {
      description: "Receipt not found.",
      content: { "application/json": { schema: ApiError } },
    },
    409: {
      description: "Issued receipts cannot be deleted (`DOCUMENT_NOT_DRAFT`).",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const issueReceiptRoute = createRoute({
  method: "post",
  path: "/receipts/{id}/issue",
  tags: TAGS,
  middleware: [allowRoles(RECEIPT_ROLES.write)] as const,
  request: { params: ReceiptIdParam },
  responses: {
    200: {
      description:
        "Receipt issued: BCV rate frozen, IGTF computed on USD receipts, and invoice outstanding balance updated.",
      content: { "application/json": { schema: Receipt } },
    },
    400: {
      description: "Receipt cannot be issued (e.g. future documentDate).",
      content: { "application/json": { schema: ApiError } },
    },
    404: {
      description: "Receipt not found.",
      content: { "application/json": { schema: ApiError } },
    },
    409: {
      description:
        "Receipt is already issued (`DOCUMENT_NOT_DRAFT`), invoice is not issued (`INVOICE_NOT_ISSUED`), missing BCV rate (`MISSING_EXCHANGE_RATE`), or exceeds balance (`RECEIPT_EXCEEDS_BALANCE`).",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

function toReceiptErrorBody(result: {
  readonly error: ApiError["code"];
  readonly issues?: readonly { field: string; code: string }[];
  readonly date?: string;
}) {
  if (result.error === "VALIDATION_ERROR") {
    return errorBody("VALIDATION_ERROR", { issues: [...(result.issues ?? [])] });
  }
  if (result.error === "MISSING_EXCHANGE_RATE" && result.date !== undefined) {
    return errorBody("MISSING_EXCHANGE_RATE", { date: result.date });
  }
  return errorBody(result.error);
}

export function createReceiptRoutes(
  db: Db,
  deps: ReceiptDeps,
  exchangeRates: ReceiptExchangeRatesPort,
  igtfRatePercent: number,
  today: () => CalendarDate,
): OpenAPIHono {
  const app = new OpenAPIHono(openApiOptions);

  app.openapi(listReceiptsRoute, async (c) => {
    const { page, invoiceId } = c.req.valid("query");
    const result = await listReceiptsUseCase(deps, {
      page,
      pageSize: RECEIPTS_PAGE_SIZE,
      ...(invoiceId === undefined ? {} : { invoiceId }),
    });
    return c.json(
      {
        items: result.items.map(toReceiptSummaryDto),
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
      },
      200,
    );
  });

  app.openapi(createReceiptRoute, async (c) => {
    const body = c.req.valid("json");
    const result = await createReceiptUseCase(deps, body, today());
    if (!result.ok) {
      return c.json(toReceiptErrorBody(result), CREATE_RECEIPT_ERROR_STATUS[result.error]);
    }
    return c.json(toReceiptDto(result.value), 201);
  });

  app.openapi(getReceiptRoute, async (c) => {
    const { id } = c.req.valid("param");
    const result = await getReceiptUseCase(deps, id);
    if (!result.ok) {
      return c.json(toReceiptErrorBody(result), GET_RECEIPT_ERROR_STATUS[result.error]);
    }
    return c.json(toReceiptDto(result.value), 200);
  });

  app.openapi(updateReceiptRoute, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const result = await updateReceiptUseCase(deps, id, body, today());
    if (!result.ok) {
      return c.json(toReceiptErrorBody(result), UPDATE_RECEIPT_ERROR_STATUS[result.error]);
    }
    return c.json(toReceiptDto(result.value), 200);
  });

  app.openapi(deleteReceiptRoute, async (c) => {
    const { id } = c.req.valid("param");
    const result = await deleteReceiptUseCase(deps.repository, id);
    if (!result.ok) {
      return c.json(toReceiptErrorBody(result), DELETE_RECEIPT_ERROR_STATUS[result.error]);
    }
    return c.body(null, 204);
  });

  app.openapi(issueReceiptRoute, async (c) => {
    const { id } = c.req.valid("param");
    const result = await issueReceiptUseCase(
      { ...deps, db, exchangeRates, igtfRatePercent },
      id,
      today(),
    );
    if (!result.ok) {
      return c.json(toReceiptErrorBody(result), ISSUE_RECEIPT_ERROR_STATUS[result.error]);
    }
    return c.json(toReceiptDto(result.value), 200);
  });

  return app;
}
