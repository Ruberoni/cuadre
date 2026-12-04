import type { DocumentStatus, ReceiptIssueCode } from "@cuadre/contracts";
import {
  add,
  applyPercentage,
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

export type DraftReceiptInput = {
  readonly invoiceId: string;
  readonly documentDate: string;
  readonly currency: string;
  readonly amountMinor: number;
};

export type UpdateDraftReceiptInput = {
  readonly documentDate: string;
  readonly currency: string;
  readonly amountMinor: number;
};

export type ValidatedDraftReceipt = {
  readonly invoiceId: string;
  readonly documentDate: CalendarDate;
  readonly currency: Currency;
  readonly amount: Money;
  readonly status: "DRAFT";
};

export type ValidatedReceiptUpdate = {
  readonly documentDate: CalendarDate;
  readonly currency: Currency;
  readonly amount: Money;
};

export type StoredReceipt = {
  readonly id: string;
  readonly invoiceId: string;
  readonly customerId: string;
  readonly documentDate: CalendarDate;
  readonly currency: Currency;
  readonly amount: Money;
  readonly status: DocumentStatus;
  readonly frozenRate: Rate | null;
  readonly appliedAmountMinor: number | null;
  readonly igtfRatePercent: number | null;
  readonly igtf: Money | null;
  readonly totalPaid: Money | null;
};

export type ReceiptValidationFailure = ValidationFailure<string, ReceiptIssueCode>;

export type ReceiptSettlement = {
  readonly appliedAmount: Money;
  readonly igtfRatePercent: number;
  readonly igtf: Money;
  readonly totalPaid: Money;
};

function parseCurrency(raw: string): Currency | undefined {
  if (raw === "USD" || raw === "VES") return raw;
  return undefined;
}

function validateReceiptFields(
  input: UpdateDraftReceiptInput,
  today: CalendarDate,
  issues: FieldIssue<string, ReceiptIssueCode>[],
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

export function validateDraftReceipt(
  input: DraftReceiptInput,
  today: CalendarDate,
): { readonly ok: true; readonly value: ValidatedDraftReceipt } | ReceiptValidationFailure {
  const issues: FieldIssue<string, ReceiptIssueCode>[] = [];
  if (input.invoiceId.trim() === "") {
    issues.push({ field: "invoiceId", code: "REQUIRED" });
  } else if (!isUuid(input.invoiceId)) {
    issues.push({ field: "invoiceId", code: "INVALID" });
  }

  const validated = validateReceiptFields(input, today, issues);
  if (issues.length > 0 || !validated) {
    return invalid(issues);
  }

  return ok({
    invoiceId: input.invoiceId,
    documentDate: validated.documentDate,
    currency: validated.currency,
    amount: validated.amount,
    status: "DRAFT",
  });
}

export function validateReceiptUpdate(
  input: UpdateDraftReceiptInput,
  today: CalendarDate,
): { readonly ok: true; readonly value: ValidatedReceiptUpdate } | ReceiptValidationFailure {
  const issues: FieldIssue<string, ReceiptIssueCode>[] = [];
  const validated = validateReceiptFields(input, today, issues);
  if (issues.length > 0 || !validated) {
    return invalid(issues);
  }
  return ok(validated);
}

/**
 * Reuses `validateDocumentIssuePreconditions` from `@cuadre/shared-kernel` (ADR-013).
 * A receipt is a single-amount document, so `lineCount` is always `1`.
 */
export function validateReceiptIssuePreconditions(
  receipt: { readonly status: DocumentStatus; readonly documentDate: CalendarDate },
  today: CalendarDate,
): { readonly ok: true; readonly value: true } | IssuePreconditionFailure {
  return validateDocumentIssuePreconditions({
    status: receipt.status,
    documentDate: receipt.documentDate,
    lineCount: 1,
    today,
  });
}

/**
 * Computes how much of the invoice's outstanding balance is settled, plus IGTF (ADR-005, ADR-006):
 * - Foreign currency (`USD`) receipts incur `igtfRatePercent` (default 3%) **on top**.
 * - Local currency (`VES`) receipts have 0% IGTF.
 */
export function calculateReceiptSettlement({
  amount,
  invoiceCurrency,
  frozenRate,
  igtfRatePercent,
}: {
  readonly amount: Money;
  readonly invoiceCurrency: Currency;
  readonly frozenRate: Rate;
  readonly igtfRatePercent: number;
}): Result<
  ReceiptSettlement,
  "AMOUNT_OUT_OF_RANGE" | "INVALID_PERCENTAGE" | "INVALID_AMOUNT" | "CURRENCY_MISMATCH"
> {
  const appliedResult = convert(amount, invoiceCurrency, frozenRate);
  if (!appliedResult.ok) return appliedResult;
  if (appliedResult.value.minorUnits <= 0) {
    return err("AMOUNT_OUT_OF_RANGE");
  }

  const appliedIgtfRatePercent = amount.currency === "USD" ? igtfRatePercent : 0;
  const igtfResult =
    amount.currency === "USD"
      ? applyPercentage(amount, igtfRatePercent)
      : money(0, amount.currency);
  if (!igtfResult.ok) return igtfResult;

  const totalPaidResult = add(amount, igtfResult.value);
  if (!totalPaidResult.ok) return totalPaidResult;

  return ok({
    appliedAmount: appliedResult.value,
    igtfRatePercent: appliedIgtfRatePercent,
    igtf: igtfResult.value,
    totalPaid: totalPaidResult.value,
  });
}

/**
 * Applies `appliedAmount` to `outstandingBalance` in the invoice's currency.
 * Returns `RECEIPT_EXCEEDS_BALANCE` if `appliedAmount > outstandingBalance`.
 */
export function applyReceiptToBalance({
  outstandingBalance,
  appliedAmount,
}: {
  readonly outstandingBalance: Money;
  readonly appliedAmount: Money;
}): Result<
  Money,
  "CURRENCY_MISMATCH" | "RECEIPT_EXCEEDS_BALANCE" | "INVALID_AMOUNT" | "AMOUNT_OUT_OF_RANGE"
> {
  if (outstandingBalance.currency !== appliedAmount.currency) {
    return err("CURRENCY_MISMATCH");
  }
  if (appliedAmount.minorUnits > outstandingBalance.minorUnits) {
    return err("RECEIPT_EXCEEDS_BALANCE");
  }
  return money(
    outstandingBalance.minorUnits - appliedAmount.minorUnits,
    outstandingBalance.currency,
  );
}
