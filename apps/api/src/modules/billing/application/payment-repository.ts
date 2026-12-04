import type { Money, Rate, Result } from "@cuadre/shared-kernel";
import type { DbExecutor, DbTransaction } from "../../../db/client.ts";
import type { GoodsReceiptForPayment } from "../../purchasing/index.ts";
import type {
  StoredPayment,
  ValidatedDraftPayment,
  ValidatedPaymentUpdate,
} from "../domain/payment.ts";

export type PaymentListParams = {
  readonly page: number;
  readonly pageSize: number;
  readonly goodsReceiptId?: string;
};

export type EnrichedPayment = {
  readonly payment: StoredPayment;
  readonly goodsReceipt: GoodsReceiptForPayment;
};

export type PaymentGoodsReceiptPort = {
  findGoodsReceiptForPayment(id: string, tx?: DbExecutor): Promise<GoodsReceiptForPayment | null>;
  findGoodsReceiptsForPaymentsByIds(
    ids: readonly string[],
  ): Promise<Map<string, GoodsReceiptForPayment>>;
  listIssuedGoodsReceiptsForPayments(): Promise<readonly GoodsReceiptForPayment[]>;
  lockGoodsReceiptForPayment(id: string, tx: DbTransaction): Promise<GoodsReceiptForPayment | null>;
  updateGoodsReceiptOutstandingBalance(
    id: string,
    newBalanceMinor: number,
    tx: DbTransaction,
  ): Promise<void>;
};

export type PaymentRepository = {
  insert(payment: ValidatedDraftPayment): Promise<StoredPayment>;
  updateDraft(
    id: string,
    payment: ValidatedPaymentUpdate,
  ): Promise<Result<StoredPayment, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">>;
  deleteDraft(id: string): Promise<Result<true, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">>;
  lockForIssue(id: string, tx: DbTransaction): Promise<StoredPayment | null>;
  markIssued(
    params: {
      readonly id: string;
      readonly frozenRate: Rate;
      readonly appliedAmount: Money;
    },
    tx: DbTransaction,
  ): Promise<StoredPayment>;
  findById(id: string): Promise<StoredPayment | null>;
  list(params: PaymentListParams): Promise<{ items: StoredPayment[]; total: number }>;
  count(): Promise<number>;
};

export type PaymentDeps = {
  readonly repository: PaymentRepository;
  readonly goodsReceipts: PaymentGoodsReceiptPort;
};
