import { type CalendarDate, money } from "@cuadre/shared-kernel";
import type { Db } from "../../../db/client.ts";
import { createPaymentUseCase } from "../application/create-payment.ts";
import {
  issuePaymentUseCase,
  type PaymentExchangeRatesPort,
} from "../application/issue-payment.ts";
import type {
  PaymentDeps,
  PaymentGoodsReceiptPort,
  PaymentRepository,
} from "../application/payment-repository.ts";

/**
 * Seeds a realistic partial payment against the first issued goods receipt with an outstanding
 * balance. Idempotent: skips if any payments already exist.
 */
export async function seedPayments(
  deps: {
    readonly db: Db;
    readonly repository: PaymentRepository;
    readonly goodsReceipts: PaymentGoodsReceiptPort;
    readonly exchangeRates: PaymentExchangeRatesPort;
  },
  today: CalendarDate,
): Promise<number> {
  if ((await deps.repository.count()) > 0) return 0;

  const issuedGoodsReceipts = await deps.goodsReceipts.listIssuedGoodsReceiptsForPayments();
  const target = issuedGoodsReceipts.find(
    (receipt) =>
      receipt.outstandingBalance !== null && receipt.outstandingBalance.minorUnits >= 200,
  );
  if (target === undefined || target.outstandingBalance === null) return 0;

  const paymentDeps: PaymentDeps = {
    repository: deps.repository,
    goodsReceipts: deps.goodsReceipts,
  };

  // Record a partial payment for half of the receipt's balance in its currency.
  const partial = money(Math.floor(target.outstandingBalance.minorUnits / 2), target.currency);
  if (!partial.ok || partial.value.minorUnits <= 0) return 0;

  const created = await createPaymentUseCase(
    paymentDeps,
    {
      goodsReceiptId: target.id,
      documentDate: today,
      currency: target.currency,
      amountMinor: partial.value.minorUnits,
    },
    today,
  );
  if (!created.ok) return 0;

  const issued = await issuePaymentUseCase(
    {
      ...paymentDeps,
      db: deps.db,
      exchangeRates: deps.exchangeRates,
    },
    created.value.payment.id,
    today,
  );
  if (!issued.ok) {
    // Do not leave a draft behind: `count() > 0` would stop the next seed from retrying.
    await deps.repository.deleteDraft(created.value.payment.id);
    return 0;
  }
  return 1;
}
