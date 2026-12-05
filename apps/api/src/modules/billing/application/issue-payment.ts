import {
  type CalendarDate,
  err,
  type IssuePreconditionFailure,
  isUuid,
  ok,
} from "@cuadre/shared-kernel";
import type { Db, DbTransaction } from "../../../db/client.ts";
import { issueDocument, type LookupAndFreezeRateResult } from "../../../shared/issue-document.ts";
import type { GoodsReceiptForPayment } from "../../purchasing/index.ts";
import {
  applyPaymentToBalance,
  calculatePaymentSettlement,
  type PaymentValidationFailure,
  type StoredPayment,
  validatePaymentIssuePreconditions,
} from "../domain/payment.ts";
import type { EnrichedPayment, PaymentDeps } from "./payment-repository.ts";

export type IssuePaymentResult =
  | { readonly ok: true; readonly value: EnrichedPayment }
  | {
      readonly ok: false;
      readonly error:
        | "NOT_FOUND"
        | "DOCUMENT_NOT_DRAFT"
        | "EMPTY_DOCUMENT"
        | "GOODS_RECEIPT_NOT_ISSUED";
    }
  | {
      readonly ok: false;
      readonly error: "MISSING_EXCHANGE_RATE";
      readonly date: CalendarDate;
    }
  | {
      readonly ok: false;
      readonly error: "VALIDATION_ERROR";
      readonly issues: readonly { field: string; code: string }[];
    }
  | { readonly ok: false; readonly error: "PAYMENT_EXCEEDS_BALANCE" };

type GoodsReceiptWithBalance = GoodsReceiptForPayment & {
  readonly outstandingBalance: NonNullable<GoodsReceiptForPayment["outstandingBalance"]>;
};

/**
 * Issues a payment in one transaction (ADR-005, ADR-008, ADR-013):
 * 1. Locks the payment `FOR UPDATE`, validates preconditions, and locks the goods receipt `FOR UPDATE`.
 * 2. Freezes the BCV rate for `DocumentDate`.
 * 3. Converts the amount into the receipt's currency at that rate (payments never carry IGTF, ADR-006).
 * 4. Checks `appliedAmount <= outstandingBalance` (`PAYMENT_EXCEEDS_BALANCE` aborts tx and rolls back).
 * 5. Updates the receipt's `outstandingBalanceMinor` and marks the payment `ISSUED`.
 */
export async function issuePaymentUseCase(
  deps: PaymentDeps & {
    readonly db: Db;
    readonly exchangeRates: PaymentExchangeRatesPort;
  },
  id: string,
  today: CalendarDate,
): Promise<IssuePaymentResult> {
  if (!isUuid(id)) return err("NOT_FOUND");

  const issued = await issueDocument<
    {
      readonly documentDate: CalendarDate;
      readonly payment: StoredPayment;
      readonly goodsReceipt: GoodsReceiptWithBalance;
    },
    EnrichedPayment,
    | { readonly ok: false; readonly error: "NOT_FOUND" | "GOODS_RECEIPT_NOT_ISSUED" }
    | IssuePreconditionFailure,
    { readonly ok: false; readonly error: "PAYMENT_EXCEEDS_BALANCE" } | PaymentValidationFailure
  >({
    db: deps.db,
    today,
    lookupAndFreezeForDate: deps.exchangeRates.lookupAndFreezeForDate,
    lockAndValidate: async (tx, currentToday) => {
      const payment = await deps.repository.lockForIssue(id, tx);
      if (payment === null) return err("NOT_FOUND");

      const preconditions = validatePaymentIssuePreconditions(payment, currentToday);
      if (!preconditions.ok) return preconditions;

      const goodsReceipt = await deps.goodsReceipts.lockGoodsReceiptForPayment(
        payment.goodsReceiptId,
        tx,
      );
      if (goodsReceipt === null) return err("NOT_FOUND");
      if (goodsReceipt.status !== "ISSUED" || goodsReceipt.outstandingBalance === null) {
        return err("GOODS_RECEIPT_NOT_ISSUED");
      }

      return ok({
        documentDate: payment.documentDate,
        payment,
        goodsReceipt: {
          ...goodsReceipt,
          outstandingBalance: goodsReceipt.outstandingBalance,
        },
      });
    },
    persistIssued: async (locked, frozenRate, tx) => {
      const settlement = calculatePaymentSettlement({
        amount: locked.payment.amount,
        goodsReceiptCurrency: locked.goodsReceipt.currency,
        frozenRate,
      });
      if (!settlement.ok) {
        return {
          ok: false,
          error: "VALIDATION_ERROR",
          issues: [{ field: "amountMinor", code: "OUT_OF_RANGE" }],
        };
      }

      const nextBalance = applyPaymentToBalance({
        outstandingBalance: locked.goodsReceipt.outstandingBalance,
        appliedAmount: settlement.value.appliedAmount,
      });
      if (!nextBalance.ok) {
        if (nextBalance.error === "PAYMENT_EXCEEDS_BALANCE") {
          return err("PAYMENT_EXCEEDS_BALANCE");
        }
        return {
          ok: false,
          error: "VALIDATION_ERROR",
          issues: [{ field: "amountMinor", code: "OUT_OF_RANGE" }],
        };
      }

      await deps.goodsReceipts.updateGoodsReceiptOutstandingBalance(
        locked.goodsReceipt.id,
        nextBalance.value.minorUnits,
        tx,
      );

      const stored = await deps.repository.markIssued(
        {
          id: locked.payment.id,
          frozenRate,
          appliedAmount: settlement.value.appliedAmount,
        },
        tx,
      );

      return ok({
        payment: stored,
        goodsReceipt: {
          ...locked.goodsReceipt,
          outstandingBalance: nextBalance.value,
        },
      });
    },
  });

  if (!issued.ok) {
    return issued as IssuePaymentResult;
  }
  return ok(issued.value);
}

export type PaymentExchangeRatesPort = {
  lookupAndFreezeForDate: (
    date: CalendarDate,
    tx: DbTransaction,
  ) => Promise<LookupAndFreezeRateResult>;
};
