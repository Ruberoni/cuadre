import type { DocumentTotals, Money, Rate, Result } from "@cuadre/shared-kernel";
import type { DbExecutor, DbTransaction } from "../../../db/client.ts";
import {
  calculateGoodsReceiptTotals,
  calculateGoodsReceiptVesEquivalent,
  type StoredGoodsReceipt,
  type ValidatedDraftGoodsReceipt,
} from "../domain/goods-receipt.ts";
import type {
  PurchaseOrderProductRef,
  PurchaseOrderSupplierRef,
  StoredPurchaseOrder,
} from "../domain/purchase-order.ts";
import type { PurchaseOrderRepository, PurchasingLookups } from "./purchase-order-repository.ts";

type GoodsReceiptListParams = { readonly page: number; readonly pageSize: number };

export type EnrichedGoodsReceipt = {
  readonly receipt: StoredGoodsReceipt;
  readonly order: StoredPurchaseOrder;
  readonly supplier: PurchaseOrderSupplierRef;
  readonly productsById: ReadonlyMap<string, PurchaseOrderProductRef>;
  readonly totals: DocumentTotals;
  readonly vesTotalEquivalent: Money | null;
};

export type EnrichedGoodsReceiptSummary = {
  readonly receipt: StoredGoodsReceipt;
  readonly supplier: PurchaseOrderSupplierRef;
  readonly totals: DocumentTotals;
};

/** The header-only read of a goods receipt that billing needs to settle a payment. */
export type GoodsReceiptPaymentRef = Pick<
  StoredGoodsReceipt,
  | "id"
  | "purchaseOrderId"
  | "supplierId"
  | "currency"
  | "documentDate"
  | "supplierInvoiceNumber"
  | "controlNumber"
  | "status"
  | "outstandingBalance"
>;

export type GoodsReceiptForPayment = GoodsReceiptPaymentRef & {
  readonly supplierName: string;
  readonly supplierRif: string;
};

/** Read-only projection of an issued goods receipt with a positive balance, for billing balances (ADR-001). */
export type OutstandingGoodsReceipt = {
  readonly id: string;
  readonly supplierInvoiceNumber: string;
  readonly documentDate: StoredGoodsReceipt["documentDate"];
  readonly supplierId: string;
  readonly supplierName: string;
  readonly supplierRif: string;
  readonly currency: StoredGoodsReceipt["currency"];
  readonly total: Money;
  readonly outstandingBalance: Money;
};

export function enrichGoodsReceipt(
  receipt: StoredGoodsReceipt,
  order: StoredPurchaseOrder,
  supplier: PurchaseOrderSupplierRef,
  productsById: ReadonlyMap<string, PurchaseOrderProductRef>,
): EnrichedGoodsReceipt {
  const totals = calculateGoodsReceiptTotals(receipt, productsById);
  return {
    receipt,
    order,
    supplier,
    productsById,
    totals,
    vesTotalEquivalent: calculateGoodsReceiptVesEquivalent(receipt, totals.total),
  };
}

export type GoodsReceiptRepository = {
  /** `GOODS_RECEIPT_ALREADY_EXISTS` when the order already has one (unique index, so races lose too). */
  insert(
    receipt: ValidatedDraftGoodsReceipt,
  ): Promise<Result<StoredGoodsReceipt, "GOODS_RECEIPT_ALREADY_EXISTS">>;
  updateDraft(
    id: string,
    receipt: ValidatedDraftGoodsReceipt,
  ): Promise<Result<StoredGoodsReceipt, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">>;
  deleteDraft(id: string): Promise<Result<true, "NOT_FOUND" | "DOCUMENT_NOT_DRAFT">>;
  lockForIssue(id: string, tx: DbTransaction): Promise<StoredGoodsReceipt | null>;
  markIssued(
    id: string,
    frozenRate: Rate,
    outstandingBalance: Money,
    tx: DbTransaction,
  ): Promise<StoredGoodsReceipt>;
  findById(id: string): Promise<StoredGoodsReceipt | null>;
  findByPurchaseOrderId(purchaseOrderId: string): Promise<StoredGoodsReceipt | null>;
  findInvoiceNumbersByIds(ids: readonly string[]): Promise<Map<string, string>>;
  list(params: GoodsReceiptListParams): Promise<{ items: StoredGoodsReceipt[]; total: number }>;
  findPaymentRef(id: string, tx?: DbExecutor): Promise<GoodsReceiptPaymentRef | null>;
  findPaymentRefsByIds(ids: readonly string[]): Promise<GoodsReceiptPaymentRef[]>;
  listIssuedPaymentRefs(): Promise<GoodsReceiptPaymentRef[]>;
  listOutstanding(): Promise<StoredGoodsReceipt[]>;
  lockPaymentRef(id: string, tx: DbTransaction): Promise<GoodsReceiptPaymentRef | null>;
  updateOutstandingBalance(id: string, newBalanceMinor: number, tx: DbTransaction): Promise<void>;
};

/** What the goods-receipt use cases need from the purchasing module itself. */
export type GoodsReceiptDeps = {
  readonly repository: GoodsReceiptRepository;
  readonly orders: Pick<PurchaseOrderRepository, "findById">;
  readonly lookups: PurchasingLookups;
};
