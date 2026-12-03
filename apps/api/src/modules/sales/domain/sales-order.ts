import {
  type DocumentStatus,
  type SalesOrderIssueCode,
  UNIT_ALLOWS_DECIMALS,
  type UnitOfMeasure,
} from "@cuadre/contracts";
import {
  type CalendarDate,
  compareCalendarDates,
  computeDocumentTotals,
  computeVesEquivalent,
  type DocumentTotals,
  err,
  type FieldIssue,
  type IssuePreconditionFailure,
  invalid,
  isUuid,
  type Money,
  money,
  ok,
  parseCalendarDate,
  parseQuantity,
  parseRate,
  type Quantity,
  type Rate,
  type Result,
  type TaxRate,
  type ValidationFailure,
  validateDocumentIssuePreconditions,
} from "@cuadre/shared-kernel";

export type SalesOrderProductRef = {
  readonly id: string;
  readonly sku: string;
  readonly name: string;
  readonly unitOfMeasure: UnitOfMeasure;
  readonly taxRate: TaxRate;
};

export type SalesOrderCustomerRef = {
  readonly id: string;
  readonly rif: string;
  readonly name: string;
};

type DraftSalesOrderLineInput = {
  readonly productId: string;
  readonly quantity: string;
  readonly unitPrice: { readonly minorUnits: number; readonly currency: string };
};

export type DraftSalesOrderInput = {
  readonly customerId: string;
  readonly documentDate: string;
  readonly lines: readonly DraftSalesOrderLineInput[];
};

type ValidatedSalesOrderLine = {
  readonly position: number;
  readonly productId: string;
  readonly quantity: Quantity;
  readonly unitPrice: Money;
};

export type ValidatedDraftSalesOrder = {
  readonly customerId: string;
  readonly documentDate: CalendarDate;
  readonly status: "DRAFT";
  readonly lines: readonly ValidatedSalesOrderLine[];
};

export type StoredSalesOrderLine = {
  readonly id: string;
  readonly position: number;
  readonly productId: string;
  readonly quantity: Quantity;
  readonly unitPrice: Money;
};

export type StoredSalesOrder = {
  readonly id: string;
  readonly customerId: string;
  readonly documentDate: CalendarDate;
  readonly status: DocumentStatus;
  readonly frozenRate: Rate | null;
  readonly lines: readonly StoredSalesOrderLine[];
};

export type SalesOrderValidationFailure = ValidationFailure<string, SalesOrderIssueCode>;

/**
 * Validates a draft sales order against all domain rules (ADR-005 as amended 2026-11-17, ADR-013)
 * and collects every field/line issue at once. Sales orders are always priced in USD; empty `lines`
 * is allowed in Draft and stock is never checked in Draft.
 */
export function validateDraftSalesOrder(
  input: DraftSalesOrderInput,
  context: {
    readonly customerExists: boolean;
    readonly productsById: ReadonlyMap<string, SalesOrderProductRef>;
    readonly today: CalendarDate;
  },
): { ok: true; value: ValidatedDraftSalesOrder } | SalesOrderValidationFailure {
  const issues: FieldIssue<string, SalesOrderIssueCode>[] = [];

  const customerId = input.customerId.trim();
  if (customerId === "") {
    issues.push({ field: "customerId", code: "REQUIRED" });
  } else if (!isUuid(customerId) || !context.customerExists) {
    issues.push({ field: "customerId", code: "NOT_FOUND" });
  }

  let parsedDate: CalendarDate | undefined;
  const dateResult = parseCalendarDate(input.documentDate);
  if (!dateResult.ok) {
    issues.push({ field: "documentDate", code: dateResult.error });
  } else if (compareCalendarDates(dateResult.value, context.today) > 0) {
    issues.push({ field: "documentDate", code: "DOCUMENT_DATE_IN_FUTURE" });
  } else {
    parsedDate = dateResult.value;
  }

  const validatedLines: ValidatedSalesOrderLine[] = [];
  for (let index = 0; index < input.lines.length; index++) {
    const line = input.lines[index];
    if (line === undefined) continue;
    const prefix = `lines.${index}`;

    const productId = line.productId.trim();
    const product = productId === "" ? undefined : context.productsById.get(productId);
    if (productId === "") {
      issues.push({ field: `${prefix}.productId`, code: "REQUIRED" });
    } else if (!isUuid(productId) || product === undefined) {
      issues.push({ field: `${prefix}.productId`, code: "NOT_FOUND" });
    }

    const allowDecimals =
      product === undefined ? true : UNIT_ALLOWS_DECIMALS[product.unitOfMeasure];
    const quantityResult = parseQuantity(line.quantity, { allowDecimals });
    if (!quantityResult.ok) {
      issues.push({ field: `${prefix}.quantity`, code: quantityResult.error });
    }

    let validUnitPrice: Money | undefined;
    if (line.unitPrice.currency !== "USD") {
      issues.push({ field: `${prefix}.unitPrice`, code: "CURRENCY_MISMATCH" });
    } else if (line.unitPrice.minorUnits <= 0) {
      issues.push({ field: `${prefix}.unitPrice`, code: "NOT_POSITIVE" });
    } else {
      const priceResult = money(line.unitPrice.minorUnits, "USD");
      if (!priceResult.ok) {
        issues.push({
          field: `${prefix}.unitPrice`,
          code: priceResult.error === "AMOUNT_OUT_OF_RANGE" ? "OUT_OF_RANGE" : "INVALID",
        });
      } else {
        validUnitPrice = priceResult.value;
      }
    }

    if (product !== undefined && quantityResult.ok && validUnitPrice !== undefined) {
      validatedLines.push({
        position: index,
        productId: product.id,
        quantity: quantityResult.value,
        unitPrice: validUnitPrice,
      });
    }
  }

  if (issues.length > 0 || parsedDate === undefined) {
    return invalid(issues);
  }

  const totalsCheck = computeDocumentTotals(
    validatedLines.map((line) => {
      const product = context.productsById.get(line.productId);
      if (product === undefined) throw new Error(`Missing product ${line.productId}`);
      return { quantity: line.quantity, unitPrice: line.unitPrice, taxRate: product.taxRate };
    }),
    "USD",
  );
  if (!totalsCheck.ok) {
    return invalid([{ field: "lines", code: "OUT_OF_RANGE" }]);
  }

  return ok({
    customerId,
    documentDate: parsedDate,
    status: "DRAFT",
    lines: validatedLines,
  });
}

export function calculateSalesOrderTotals(
  order: {
    readonly lines: readonly {
      readonly productId: string;
      readonly quantity: Quantity;
      readonly unitPrice: Money;
    }[];
  },
  productsById: ReadonlyMap<string, SalesOrderProductRef>,
): DocumentTotals {
  const result = computeDocumentTotals(
    order.lines.map((line) => {
      const product = productsById.get(line.productId);
      if (product === undefined) {
        throw new Error(`Product ${line.productId} referenced by sales order not found`);
      }
      return {
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        taxRate: product.taxRate,
      };
    }),
    "USD",
  );
  if (!result.ok) {
    throw new Error(`Failed to compute sales order totals: ${result.error}`);
  }
  return result.value;
}

export function reconstituteSalesOrder(input: {
  readonly id: string;
  readonly customerId: string;
  readonly documentDate: string;
  readonly status: DocumentStatus;
  readonly frozenRate: string | null;
  readonly lines: readonly StoredSalesOrderLine[];
}): Result<StoredSalesOrder, "INVALID_STORED_SALES_ORDER"> {
  const documentDate = parseCalendarDate(input.documentDate);
  if (!documentDate.ok) return err("INVALID_STORED_SALES_ORDER");

  let frozenRate: Rate | null = null;
  if (input.frozenRate !== null) {
    const parsedRate = parseRate(input.frozenRate);
    if (!parsedRate.ok) return err("INVALID_STORED_SALES_ORDER");
    frozenRate = parsedRate.value;
  }

  if (input.status === "DRAFT" && frozenRate !== null) {
    return err("INVALID_STORED_SALES_ORDER");
  }
  if (input.status === "ISSUED" && frozenRate === null) {
    return err("INVALID_STORED_SALES_ORDER");
  }

  return ok({
    id: input.id,
    customerId: input.customerId,
    documentDate: documentDate.value,
    status: input.status,
    frozenRate,
    lines: input.lines,
  });
}

export { isUuid };

export function validateIssueSalesOrder(
  order: StoredSalesOrder,
  today: CalendarDate,
): { readonly ok: true; readonly value: StoredSalesOrder } | IssuePreconditionFailure {
  const check = validateDocumentIssuePreconditions({
    status: order.status,
    documentDate: order.documentDate,
    lineCount: order.lines.length,
    today,
  });
  if (!check.ok) return check;
  return ok(order);
}

export function validateSalesOrderVesEquivalent(
  total: Money,
  frozenRate: Rate,
): { readonly ok: true; readonly value: Money | null } | SalesOrderValidationFailure {
  const result = computeVesEquivalent(total, frozenRate);
  if (!result.ok) {
    return invalid([{ field: "lines", code: result.error }]);
  }
  return result;
}

export function calculateSalesOrderVesEquivalent(
  order: Pick<StoredSalesOrder, "frozenRate">,
  total: Money,
): Money | null {
  if (order.frozenRate === null) return null;
  const result = computeVesEquivalent(total, order.frozenRate);
  if (!result.ok) {
    throw new Error(`Failed to compute VES equivalent for sales order: ${result.error}`);
  }
  return result.value;
}
