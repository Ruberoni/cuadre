import type { CalendarDate, Money, Rate, Result, ValidationFailure } from "@cuadre/shared-kernel";
import type { DbExecutor, DbTransaction } from "../../../db/client.ts";
import type { InvoiceForReceipt } from "../../sales/index.ts";
import type {
  StoredReceipt,
  ValidatedDraftReceipt,
  ValidatedReceiptUpdate,
} from "../domain/receipt.ts";

export type ReceiptListParams = {
  readonly page: number;
  readonly pageSize: number;
  readonly invoiceId?: string;
};

export type EnrichedReceipt = {
  readonly receipt: StoredReceipt;
  readonly invoice: InvoiceForReceipt;
};

export type ReceiptInvoicePort = {
  findInvoiceForReceipt(id: string, tx?: DbExecutor): Promise<InvoiceForReceipt | null>;
  findInvoicesForReceiptsByIds(ids: readonly string[]): Promise<Map<string, InvoiceForReceipt>>;
  lockInvoiceForReceipt(id: string, tx: DbTransaction): Promise<InvoiceForReceipt | null>;
  updateInvoiceOutstandingBalance(
    id: string,
    newBalanceMinor: number,
    tx: DbTransaction,
  ): Promise<void>;
};

export type ReceiptExchangeRatesPort = {
  lookupAndFreezeForDate(
    date: CalendarDate,
    tx: DbTransaction,
  ): Promise<
    Result<{ readonly rate: Rate }, "MISSING_EXCHANGE_RATE"> | ValidationFailure<string, string>
  >;
};

export type ReceiptRepository = {
  insert(receipt: ValidatedDraftReceipt, customerId: string): Promise<StoredReceipt>;
  updateDraft(
    id: string,
    receipt: ValidatedReceiptUpdate,
  ): Promise<Result<StoredReceipt, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">>;
  deleteDraft(id: string): Promise<Result<true, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">>;
  lockForIssue(id: string, tx: DbTransaction): Promise<StoredReceipt | null>;
  markIssued(
    params: {
      readonly id: string;
      readonly frozenRate: Rate;
      readonly appliedAmount: Money;
      readonly igtfRatePercent: number;
      readonly igtf: Money;
      readonly totalPaid: Money;
    },
    tx: DbTransaction,
  ): Promise<StoredReceipt>;
  findById(id: string): Promise<StoredReceipt | null>;
  list(params: ReceiptListParams): Promise<{ items: StoredReceipt[]; total: number }>;
  count(): Promise<number>;
};

export type ReceiptDeps = {
  readonly repository: ReceiptRepository;
  readonly invoices: ReceiptInvoicePort;
};
