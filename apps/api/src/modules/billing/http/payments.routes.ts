import {
  ApiError,
  CreatePaymentRequest,
  ListPaymentsQuery,
  ListPaymentsResponse,
  PAYMENT_ROLES,
  PAYMENTS_PAGE_SIZE,
  Payment,
  PaymentIdParam,
  type PaymentSummary,
  UpdatePaymentRequest,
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
import { createPaymentUseCase } from "../application/create-payment.ts";
import { deletePaymentUseCase } from "../application/delete-payment.ts";
import { getPaymentUseCase } from "../application/get-payment.ts";
import {
  issuePaymentUseCase,
  type PaymentExchangeRatesPort,
} from "../application/issue-payment.ts";
import { listPaymentsUseCase } from "../application/list-payments.ts";
import type { EnrichedPayment, PaymentDeps } from "../application/payment-repository.ts";
import { updatePaymentUseCase } from "../application/update-payment.ts";
import {
  CREATE_PAYMENT_ERROR_STATUS,
  DELETE_PAYMENT_ERROR_STATUS,
  GET_PAYMENT_ERROR_STATUS,
  ISSUE_PAYMENT_ERROR_STATUS,
  UPDATE_PAYMENT_ERROR_STATUS,
} from "./error-status.ts";

function toPaymentDto(enriched: EnrichedPayment): Payment {
  const { payment, goodsReceipt } = enriched;
  return {
    id: payment.id,
    goodsReceipt: {
      id: goodsReceipt.id,
      documentDate: goodsReceipt.documentDate,
      supplierInvoiceNumber: goodsReceipt.supplierInvoiceNumber,
      controlNumber: goodsReceipt.controlNumber,
      currency: goodsReceipt.currency,
      outstandingBalance:
        goodsReceipt.outstandingBalance === null
          ? null
          : {
              minorUnits: goodsReceipt.outstandingBalance.minorUnits,
              currency: goodsReceipt.outstandingBalance.currency,
            },
    },
    supplier: {
      id: goodsReceipt.supplierId,
      rif: goodsReceipt.supplierRif,
      name: goodsReceipt.supplierName,
    },
    documentDate: payment.documentDate,
    currency: payment.currency,
    amount: { minorUnits: payment.amount.minorUnits, currency: payment.amount.currency },
    status: payment.status,
    frozenRate: payment.frozenRate === null ? null : rateToString(payment.frozenRate),
    appliedAmount:
      payment.appliedAmountMinor === null
        ? null
        : { minorUnits: payment.appliedAmountMinor, currency: goodsReceipt.currency },
  };
}

function toPaymentSummaryDto(enriched: EnrichedPayment): PaymentSummary {
  const { payment, goodsReceipt } = enriched;
  return {
    id: payment.id,
    goodsReceiptId: goodsReceipt.id,
    supplierInvoiceNumber: goodsReceipt.supplierInvoiceNumber,
    supplier: {
      id: goodsReceipt.supplierId,
      rif: goodsReceipt.supplierRif,
      name: goodsReceipt.supplierName,
    },
    documentDate: payment.documentDate,
    currency: payment.currency,
    amount: { minorUnits: payment.amount.minorUnits, currency: payment.amount.currency },
    status: payment.status,
    appliedAmount:
      payment.appliedAmountMinor === null
        ? null
        : { minorUnits: payment.appliedAmountMinor, currency: goodsReceipt.currency },
  };
}

const TAGS = ["Billing"];

const listPaymentsRoute = createRoute({
  method: "get",
  path: "/payments",
  tags: TAGS,
  middleware: [allowRoles(PAYMENT_ROLES.read)] as const,
  request: { query: ListPaymentsQuery },
  responses: {
    200: {
      description: "Paged list of payments, newest first.",
      content: { "application/json": { schema: ListPaymentsResponse } },
    },
    400: {
      description: "Invalid query parameters.",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const createPaymentRoute = createRoute({
  method: "post",
  path: "/payments",
  tags: TAGS,
  middleware: [allowRoles(PAYMENT_ROLES.write)] as const,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: CreatePaymentRequest } },
    },
  },
  responses: {
    201: {
      description: "Draft payment created.",
      content: { "application/json": { schema: Payment } },
    },
    400: {
      description: "Invalid payment fields.",
      content: { "application/json": { schema: ApiError } },
    },
    409: {
      description: "The goods receipt is not issued (`GOODS_RECEIPT_NOT_ISSUED`).",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const getPaymentRoute = createRoute({
  method: "get",
  path: "/payments/{id}",
  tags: TAGS,
  middleware: [allowRoles(PAYMENT_ROLES.read)] as const,
  request: { params: PaymentIdParam },
  responses: {
    200: {
      description: "Payment detail.",
      content: { "application/json": { schema: Payment } },
    },
    404: {
      description: "Payment not found.",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const updatePaymentRoute = createRoute({
  method: "put",
  path: "/payments/{id}",
  tags: TAGS,
  middleware: [allowRoles(PAYMENT_ROLES.write)] as const,
  request: {
    params: PaymentIdParam,
    body: {
      required: true,
      content: { "application/json": { schema: UpdatePaymentRequest } },
    },
  },
  responses: {
    200: {
      description: "Draft payment updated.",
      content: { "application/json": { schema: Payment } },
    },
    400: {
      description: "Invalid payment fields.",
      content: { "application/json": { schema: ApiError } },
    },
    404: {
      description: "Payment not found.",
      content: { "application/json": { schema: ApiError } },
    },
    409: {
      description: "Issued payments are immutable (`DOCUMENT_NOT_DRAFT`).",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const deletePaymentRoute = createRoute({
  method: "delete",
  path: "/payments/{id}",
  tags: TAGS,
  middleware: [allowRoles(PAYMENT_ROLES.write)] as const,
  request: { params: PaymentIdParam },
  responses: {
    204: { description: "Draft payment deleted." },
    404: {
      description: "Payment not found.",
      content: { "application/json": { schema: ApiError } },
    },
    409: {
      description: "Issued payments cannot be deleted (`DOCUMENT_NOT_DRAFT`).",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

const issuePaymentRoute = createRoute({
  method: "post",
  path: "/payments/{id}/issue",
  tags: TAGS,
  middleware: [allowRoles(PAYMENT_ROLES.write)] as const,
  request: { params: PaymentIdParam },
  responses: {
    200: {
      description:
        "Payment issued: BCV rate frozen, amount applied to the goods receipt's outstanding balance.",
      content: { "application/json": { schema: Payment } },
    },
    400: {
      description: "Payment cannot be issued (e.g. future documentDate).",
      content: { "application/json": { schema: ApiError } },
    },
    404: {
      description: "Payment not found.",
      content: { "application/json": { schema: ApiError } },
    },
    409: {
      description:
        "Payment is already issued (`DOCUMENT_NOT_DRAFT`), goods receipt is not issued (`GOODS_RECEIPT_NOT_ISSUED`), missing BCV rate (`MISSING_EXCHANGE_RATE`), or exceeds balance (`PAYMENT_EXCEEDS_BALANCE`).",
      content: { "application/json": { schema: ApiError } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

function toPaymentErrorBody(result: {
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

export function createPaymentRoutes(
  db: Db,
  deps: PaymentDeps,
  exchangeRates: PaymentExchangeRatesPort,
  today: () => CalendarDate,
): OpenAPIHono {
  const app = new OpenAPIHono(openApiOptions);

  app.openapi(listPaymentsRoute, async (c) => {
    const { page, goodsReceiptId } = c.req.valid("query");
    const result = await listPaymentsUseCase(deps, {
      page,
      pageSize: PAYMENTS_PAGE_SIZE,
      ...(goodsReceiptId === undefined ? {} : { goodsReceiptId }),
    });
    return c.json(
      {
        items: result.items.map(toPaymentSummaryDto),
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
      },
      200,
    );
  });

  app.openapi(createPaymentRoute, async (c) => {
    const body = c.req.valid("json");
    const result = await createPaymentUseCase(deps, body, today());
    if (!result.ok) {
      return c.json(toPaymentErrorBody(result), CREATE_PAYMENT_ERROR_STATUS[result.error]);
    }
    return c.json(toPaymentDto(result.value), 201);
  });

  app.openapi(getPaymentRoute, async (c) => {
    const { id } = c.req.valid("param");
    const result = await getPaymentUseCase(deps, id);
    if (!result.ok) {
      return c.json(toPaymentErrorBody(result), GET_PAYMENT_ERROR_STATUS[result.error]);
    }
    return c.json(toPaymentDto(result.value), 200);
  });

  app.openapi(updatePaymentRoute, async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const result = await updatePaymentUseCase(deps, id, body, today());
    if (!result.ok) {
      return c.json(toPaymentErrorBody(result), UPDATE_PAYMENT_ERROR_STATUS[result.error]);
    }
    return c.json(toPaymentDto(result.value), 200);
  });

  app.openapi(deletePaymentRoute, async (c) => {
    const { id } = c.req.valid("param");
    const result = await deletePaymentUseCase(deps.repository, id);
    if (!result.ok) {
      return c.json(toPaymentErrorBody(result), DELETE_PAYMENT_ERROR_STATUS[result.error]);
    }
    return c.body(null, 204);
  });

  app.openapi(issuePaymentRoute, async (c) => {
    const { id } = c.req.valid("param");
    const result = await issuePaymentUseCase({ ...deps, db, exchangeRates }, id, today());
    if (!result.ok) {
      return c.json(toPaymentErrorBody(result), ISSUE_PAYMENT_ERROR_STATUS[result.error]);
    }
    return c.json(toPaymentDto(result.value), 200);
  });

  return app;
}
