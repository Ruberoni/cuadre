import type { DocumentStatus, PaymentIssueCode } from "@cuadre/contracts";
import {
  type CalendarDate,
  type Currency,
  compareCalendarDates,
  convert,
  err,
  type FieldIssue,
  type IssuePreconditionFailure,
  invalid,
  isUuid,
  type Money,
  money,
  ok,
  parseCalendarDate,
  type Rate,
  type Result,
  type ValidationFailure,
  validateDocumentIssuePreconditions,
} from "@cuadre/shared-kernel";

export type DraftPaymentInput = {
  readonly goodsReceiptId: string;
  readonly documentDate: string;
  readonly currency: string;
  readonly amountMinor: number;
};

export type UpdateDraftPaymentInput = {
  readonly documentDate: string;
  readonly currency: string;
  readonly amountMinor: number;
};

export type ValidatedDraftPayment = {
  readonly goodsReceiptId: string;
  readonly documentDate: CalendarDate;
  readonly currency: Currency;
  readonly amount: Money;
  readonly status: "DRAFT";
};

export type ValidatedPaymentUpdate = {
  readonly documentDate: CalendarDate;
  readonly currency: Currency;
  readonly amount: Money;
};

export type StoredPayment = {
  readonly id: string;
  readonly goodsReceiptId: string;
  readonly documentDate: CalendarDate;
  readonly currency: Currency;
  readonly amount: Money;
  readonly status: DocumentStatus;
  readonly frozenRate: Rate | null;
  /** Amount applied to the goods receipt's balance, in the receipt's currency; null while Draft. */
  readonly appliedAmountMinor: number | null;
};

export type PaymentValidationFailure = ValidationFailure<string, PaymentIssueCode>;

export type PaymentSettlement = {
  readonly appliedAmount: Money;
};

function parseCurrency(raw: string): Currency | undefined {
  if (raw === "USD" || raw === "VES") return raw;
  return undefined;
}

function validatePaymentFields(
  input: UpdateDraftPaymentInput,
  today: CalendarDate,
  issues: FieldIssue<string, PaymentIssueCode>[],
): { documentDate: CalendarDate; currency: Currency; amount: Money } | null {
  let documentDate: CalendarDate | undefined;
  if (input.documentDate.trim() === "") {
    issues.push({ field: "documentDate", code: "REQUIRED" });
  } else {
    const parsedDate = parseCalendarDate(input.documentDate);
    if (!parsedDate.ok) {
      issues.push({ field: "documentDate", code: "INVALID_DATE" });
    } else if (compareCalendarDates(parsedDate.value, today) > 0) {
      issues.push({ field: "documentDate", code: "DOCUMENT_DATE_IN_FUTURE" });
    } else {
      documentDate = parsedDate.value;
    }
  }

  const currency = parseCurrency(input.currency);
  if (currency === undefined) {
    issues.push({ field: "currency", code: "INVALID" });
  }

  let amount: Money | undefined;
  if (!Number.isInteger(input.amountMinor)) {
    issues.push({ field: "amountMinor", code: "INVALID" });
  } else if (input.amountMinor <= 0) {
    issues.push({ field: "amountMinor", code: "NOT_POSITIVE" });
  } else if (currency !== undefined) {
    const parsedMoney = money(input.amountMinor, currency);
    if (!parsedMoney.ok) {
      issues.push({ field: "amountMinor", code: "OUT_OF_RANGE" });
    } else {
      amount = parsedMoney.value;
    }
  }

  if (issues.length > 0 || !documentDate || !currency || !amount) {
    return null;
  }
  return { documentDate, currency, amount };
}

export function validateDraftPayment(
  input: DraftPaymentInput,
  today: CalendarDate,
): { readonly ok: true; readonly value: ValidatedDraftPayment } | PaymentValidationFailure {
  const issues: FieldIssue<string, PaymentIssueCode>[] = [];
  if (input.goodsReceiptId.trim() === "") {
    issues.push({ field: "goodsReceiptId", code: "REQUIRED" });
  } else if (!isUuid(input.goodsReceiptId)) {
    issues.push({ field: "goodsReceiptId", code: "INVALID" });
  }

  const validated = validatePaymentFields(input, today, issues);
  if (issues.length > 0 || !validated) {
    return invalid(issues);
  }

  return ok({
    goodsReceiptId: input.goodsReceiptId,
    documentDate: validated.documentDate,
    currency: validated.currency,
    amount: validated.amount,
    status: "DRAFT",
  });
}

export function validatePaymentUpdate(
  input: UpdateDraftPaymentInput,
  today: CalendarDate,
): { readonly ok: true; readonly value: ValidatedPaymentUpdate } | PaymentValidationFailure {
  const issues: FieldIssue<string, PaymentIssueCode>[] = [];
  const validated = validatePaymentFields(input, today, issues);
  if (issues.length > 0 || !validated) {
    return invalid(issues);
  }
  return ok(validated);
}

/**
 * Reuses `validateDocumentIssuePreconditions` from `@cuadre/shared-kernel` (ADR-013).
 * A payment is a single-amount document, so `lineCount` is always `1`.
 */
export function validatePaymentIssuePreconditions(
  payment: { readonly status: DocumentStatus; readonly documentDate: CalendarDate },
  today: CalendarDate,
): { readonly ok: true; readonly value: true } | IssuePreconditionFailure {
  return validateDocumentIssuePreconditions({
    status: payment.status,
    documentDate: payment.documentDate,
    lineCount: 1,
    today,
  });
}

/**
 * Converts the paid amount into the goods receipt's currency at the payment's frozen rate
 * (ADR-005). Payments never carry IGTF (ADR-006).
 */
export function calculatePaymentSettlement({
  amount,
  goodsReceiptCurrency,
  frozenRate,
}: {
  readonly amount: Money;
  readonly goodsReceiptCurrency: Currency;
  readonly frozenRate: Rate;
}): Result<PaymentSettlement, "AMOUNT_OUT_OF_RANGE"> {
  const appliedResult = convert(amount, goodsReceiptCurrency, frozenRate);
  if (!appliedResult.ok) return appliedResult;
  if (appliedResult.value.minorUnits <= 0) {
    return err("AMOUNT_OUT_OF_RANGE");
  }
  return ok({ appliedAmount: appliedResult.value });
}

/**
 * Applies `appliedAmount` to `outstandingBalance` in the goods receipt's currency.
 * Returns `PAYMENT_EXCEEDS_BALANCE` if `appliedAmount > outstandingBalance`.
 */
export function applyPaymentToBalance({
  outstandingBalance,
  appliedAmount,
}: {
  readonly outstandingBalance: Money;
  readonly appliedAmount: Money;
}): Result<
  Money,
  "CURRENCY_MISMATCH" | "PAYMENT_EXCEEDS_BALANCE" | "INVALID_AMOUNT" | "AMOUNT_OUT_OF_RANGE"
> {
  if (outstandingBalance.currency !== appliedAmount.currency) {
    return err("CURRENCY_MISMATCH");
  }
  if (appliedAmount.minorUnits > outstandingBalance.minorUnits) {
    return err("PAYMENT_EXCEEDS_BALANCE");
  }
  return money(
    outstandingBalance.minorUnits - appliedAmount.minorUnits,
    outstandingBalance.currency,
  );
}
