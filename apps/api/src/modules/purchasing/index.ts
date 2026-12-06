// The only public API of the purchasing module (ADR-001): other code imports from here, never from
// domain/, application/, infrastructure/ or http/.
import { type CalendarDate, parseCalendarDate, todayCaracas } from "@cuadre/shared-kernel";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { Db, DbExecutor, DbTransaction } from "../../db/client.ts";
import { openApiOptions } from "../../http/api-error.ts";
import type { CatalogModule } from "../catalog/index.ts";
import type { ExchangeRatesModule } from "../exchange-rates/index.ts";
import type { InventoryModule } from "../inventory/index.ts";
import type { PartnersModule } from "../partners/index.ts";
import type {
  GoodsReceiptForPayment,
  GoodsReceiptPaymentRef,
  OutstandingGoodsReceipt,
} from "./application/goods-receipt-repository.ts";
import type { PurchasingLookups } from "./application/purchase-order-repository.ts";
import { calculateGoodsReceiptTotals } from "./domain/goods-receipt.ts";
import { createGoodsReceiptRoutes } from "./http/goods-receipts.routes.ts";
import { createPurchaseOrderRoutes } from "./http/purchase-orders.routes.ts";
import { createDrizzleGoodsReceiptRepository } from "./infrastructure/drizzle-goods-receipt-repository.ts";
import { createDrizzlePurchaseOrderRepository } from "./infrastructure/drizzle-purchase-order-repository.ts";
import { seedGoodsReceipts } from "./infrastructure/seed-goods-receipts.ts";
import { seedPurchaseOrders } from "./infrastructure/seed-purchase-orders.ts";

export function createPurchasingModule({
  db,
  partners,
  catalog,
  exchangeRates,
  inventory,
  today = todayCaracas,
}: {
  db: Db;
  partners: Pick<PartnersModule, "findSupplierById" | "findSuppliersByIds" | "listAllSuppliers">;
  catalog: Pick<CatalogModule, "findProductsByIds" | "listAllProducts">;
  exchangeRates: Pick<ExchangeRatesModule, "lookupAndFreezeForDate">;
  inventory: Pick<InventoryModule, "recordInboundMovements">;
  today?: () => string;
}) {
  const repository = createDrizzlePurchaseOrderRepository(db);
  const goodsReceiptRepository = createDrizzleGoodsReceiptRepository(db);
  const lookups: PurchasingLookups = {
    findSupplierById: (id) => partners.findSupplierById(id),
    findSuppliersByIds: (ids) => partners.findSuppliersByIds(ids),
    findProductsByIds: (ids, tx) => catalog.findProductsByIds(ids, tx),
  };
  const goodsReceiptDeps = { repository: goodsReceiptRepository, orders: repository, lookups };

  const toGoodsReceiptForPayment = async (
    ref: GoodsReceiptPaymentRef,
  ): Promise<GoodsReceiptForPayment> => {
    const supplier = await partners.findSupplierById(ref.supplierId);
    if (supplier === null) {
      throw new Error(`Supplier ${ref.supplierId} of goods receipt ${ref.id} not found`);
    }
    return { ...ref, supplierName: supplier.name, supplierRif: supplier.rif };
  };

  const toGoodsReceiptsForPayments = async (
    refs: readonly GoodsReceiptPaymentRef[],
  ): Promise<GoodsReceiptForPayment[]> => {
    if (refs.length === 0) return [];
    const suppliersById = await partners.findSuppliersByIds(refs.map((ref) => ref.supplierId));
    return refs.map((ref) => {
      const supplier = suppliersById.get(ref.supplierId);
      if (supplier === undefined) {
        throw new Error(`Supplier ${ref.supplierId} of goods receipt ${ref.id} not found`);
      }
      return { ...ref, supplierName: supplier.name, supplierRif: supplier.rif };
    });
  };

  const currentToday = (): CalendarDate => {
    const parsed = parseCalendarDate(today());
    if (!parsed.ok) throw new Error("today() must return a YYYY-MM-DD calendar date");
    return parsed.value;
  };

  const routes = new OpenAPIHono(openApiOptions);
  routes.route(
    "/",
    createPurchaseOrderRoutes(db, repository, lookups, exchangeRates, currentToday),
  );
  routes.route(
    "/",
    createGoodsReceiptRoutes(db, goodsReceiptDeps, exchangeRates, inventory, currentToday),
  );

  const sources = {
    listSuppliers: () => partners.listAllSuppliers(),
    listProducts: () => catalog.listAllProducts(),
  };

  return {
    /** Mounted by the app under `/api`. */
    routes,
    /** Read-only batch lookup of goods-receipt supplier invoice numbers for other modules (ADR-001). */
    findGoodsReceiptInvoiceNumbersByIds: (ids: readonly string[]) =>
      goodsReceiptRepository.findInvoiceNumbersByIds(ids),
    /** Goods receipt lookup for billing payments (ADR-001). */
    findGoodsReceiptForPayment: async (id: string, tx?: DbExecutor) => {
      const ref = await goodsReceiptRepository.findPaymentRef(id, tx);
      return ref === null ? null : toGoodsReceiptForPayment(ref);
    },
    /** Batch goods receipt lookup for billing payment lists (ADR-001). */
    findGoodsReceiptsForPaymentsByIds: async (ids: readonly string[]) => {
      const refs = await goodsReceiptRepository.findPaymentRefsByIds(ids);
      const receipts = await toGoodsReceiptsForPayments(refs);
      return new Map(receipts.map((receipt) => [receipt.id, receipt]));
    },
    /** Issued goods receipts with their payable balance, for the billing seed (ADR-001). */
    listIssuedGoodsReceiptsForPayments: async () =>
      toGoodsReceiptsForPayments(await goodsReceiptRepository.listIssuedPaymentRefs()),
    /** Issued goods receipts with a positive balance, for billing outstanding balances (ADR-001). */
    listOutstandingGoodsReceipts: async (): Promise<readonly OutstandingGoodsReceipt[]> => {
      const receipts = await goodsReceiptRepository.listOutstanding();
      if (receipts.length === 0) return [];
      const [suppliersById, productsById] = await Promise.all([
        partners.findSuppliersByIds(receipts.map((receipt) => receipt.supplierId)),
        catalog.findProductsByIds(
          receipts.flatMap((receipt) => receipt.lines.map((line) => line.productId)),
        ),
      ]);
      return receipts.map((receipt) => {
        const supplier = suppliersById.get(receipt.supplierId);
        if (supplier === undefined) {
          throw new Error(
            `Supplier ${receipt.supplierId} of goods receipt ${receipt.id} not found`,
          );
        }
        if (receipt.outstandingBalance === null) {
          throw new Error(`Issued goods receipt ${receipt.id} is missing outstanding balance`);
        }
        const totals = calculateGoodsReceiptTotals(receipt, productsById);
        return {
          id: receipt.id,
          supplierInvoiceNumber: receipt.supplierInvoiceNumber,
          documentDate: receipt.documentDate,
          supplierId: receipt.supplierId,
          supplierName: supplier.name,
          supplierRif: supplier.rif,
          currency: receipt.currency,
          total: totals.total,
          outstandingBalance: receipt.outstandingBalance,
        };
      });
    },
    /** Lock a goods receipt row for payment issuing inside the caller transaction (ADR-008). */
    lockGoodsReceiptForPayment: async (id: string, tx: DbTransaction) => {
      const ref = await goodsReceiptRepository.lockPaymentRef(id, tx);
      return ref === null ? null : toGoodsReceiptForPayment(ref);
    },
    /** Update a goods receipt's payable balance inside the caller transaction (ADR-008). */
    updateGoodsReceiptOutstandingBalance: (
      id: string,
      newBalanceMinor: number,
      tx: DbTransaction,
    ) => goodsReceiptRepository.updateOutstandingBalance(id, newBalanceMinor, tx),
    /**
     * Loads the fictitious demo purchase orders (2 drafts + 4 issued, three of them received
     * through issued goods receipts); safe to run again.
     */
    seed: async () => {
      const purchaseOrders = await seedPurchaseOrders(
        db,
        repository,
        lookups,
        exchangeRates,
        sources,
        currentToday(),
      );
      const goodsReceipts = await seedGoodsReceipts(
        { ...goodsReceiptDeps, db, exchangeRates, inventory, orderRepository: repository },
        sources,
        currentToday(),
      );
      return { purchaseOrders: purchaseOrders + goodsReceipts, goodsReceipts };
    },
  };
}

export type PurchasingModule = ReturnType<typeof createPurchasingModule>;
export type { GoodsReceiptForPayment };
