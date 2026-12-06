import { addDays, type CalendarDate } from "@cuadre/shared-kernel";
import type { Db } from "../../../db/client.ts";
import type { InventoryModule } from "../../inventory/index.ts";
import { createGoodsReceiptUseCase } from "../application/create-goods-receipt.ts";
import { createPurchaseOrderUseCase } from "../application/create-purchase-order.ts";
import type { GoodsReceiptDeps } from "../application/goods-receipt-repository.ts";
import { issueGoodsReceiptUseCase } from "../application/issue-goods-receipt.ts";
import {
  type IssuePurchaseOrderExchangeRates,
  issuePurchaseOrderUseCase,
} from "../application/issue-purchase-order.ts";
import type { SeedPurchasingSources } from "./seed-purchase-orders.ts";

type SeedReceiptPlan = {
  readonly supplierRif: string;
  readonly currency: "USD" | "VES";
  readonly daysAgo: number;
  readonly supplierInvoiceNumber: string;
  readonly controlNumber: string;
  readonly lines: readonly {
    readonly sku: string;
    readonly orderedQuantity: string;
    readonly orderedUnitCostMinor: number;
    readonly receivedQuantity?: string;
    readonly receivedUnitCostMinor?: number;
  }[];
};

/**
 * Three realistic opening-stock purchases (2 USD, 1 VES) across 18 products covering all 5 units
 * and all 3 IVA rates. Every product sold by the demo invoices is received by `today - 18`, so the
 * seeded Kardex is chronologically coherent (ADR-013). `ACE-GIR-1L` enters at 20 units × $2,50 and
 * is left untouched by seeded invoices so the full-flow E2E verifies the updated average cost.
 */
const OPENING_RECEIPTS: readonly SeedReceiptPlan[] = [
  {
    supplierRif: "J-30123456-1",
    currency: "USD",
    daysAgo: 25,
    supplierInvoiceNumber: "F-00012345",
    controlNumber: "00-00012345",
    lines: [
      // Partial receipt with edited unit cost ($1,12 invoiced vs $1,10 ordered).
      {
        sku: "HAR-PAN-1K",
        orderedQuantity: "120",
        orderedUnitCostMinor: 110,
        receivedQuantity: "100",
        receivedUnitCostMinor: 112,
      },
      { sku: "HAR-TRI-1K", orderedQuantity: "80", orderedUnitCostMinor: 125 },
      { sku: "ARR-BLA-1K", orderedQuantity: "90", orderedUnitCostMinor: 105 },
      { sku: "PAS-LAR-500", orderedQuantity: "60", orderedUnitCostMinor: 72 },
      { sku: "ACE-GIR-1L", orderedQuantity: "20", orderedUnitCostMinor: 250 },
      { sku: "AZU-BLA-1K", orderedQuantity: "70", orderedUnitCostMinor: 115 },
      { sku: "CAR-NEG-500", orderedQuantity: "50", orderedUnitCostMinor: 95 },
    ],
  },
  {
    supplierRif: "J-31456789-6",
    currency: "USD",
    daysAgo: 18,
    supplierInvoiceNumber: "F-00024510",
    controlNumber: "00-00024510",
    lines: [
      { sku: "CAF-MOL-250", orderedQuantity: "45", orderedUnitCostMinor: 290 },
      { sku: "LEC-POL-400", orderedQuantity: "35", orderedUnitCostMinor: 430 },
      { sku: "ATU-LAT-170", orderedQuantity: "80", orderedUnitCostMinor: 165 },
      { sku: "MAY-FRA-445", orderedQuantity: "40", orderedUnitCostMinor: 255 },
      { sku: "REF-COL-2L", orderedQuantity: "60", orderedUnitCostMinor: 145 },
      { sku: "DET-POL-1K", orderedQuantity: "30", orderedUnitCostMinor: 320 },
      { sku: "PAP-HIG-12", orderedQuantity: "50", orderedUnitCostMinor: 370 },
    ],
  },
  {
    supplierRif: "J-40234567-4",
    currency: "VES",
    daysAgo: 10,
    supplierInvoiceNumber: "F-00089102",
    controlNumber: "00-00089102",
    lines: [
      { sku: "POL-FRE-KG", orderedQuantity: "35.5", orderedUnitCostMinor: 11800 },
      { sku: "QUE-BLA-KG", orderedQuantity: "18.25", orderedUnitCostMinor: 22500 },
      { sku: "ACE-COC-1L", orderedQuantity: "24.5", orderedUnitCostMinor: 8600 },
      { sku: "JAB-LAV-300", orderedQuantity: "40", orderedUnitCostMinor: 4450 },
    ],
  },
];

/**
 * Seeds three issued purchase orders and their issued goods receipts through the real use cases,
 * populating realistic opening stock and payables. Idempotent: skips when any goods receipt exists.
 */
export async function seedGoodsReceipts(
  deps: GoodsReceiptDeps & {
    readonly db: Db;
    readonly exchangeRates: IssuePurchaseOrderExchangeRates;
    readonly inventory: Pick<InventoryModule, "recordInboundMovements">;
    readonly orderRepository: Parameters<typeof createPurchaseOrderUseCase>[0];
  },
  sources: SeedPurchasingSources,
  today: CalendarDate,
): Promise<number> {
  if ((await deps.repository.list({ page: 1, pageSize: 1 })).total > 0) return 0;

  const [suppliers, products] = await Promise.all([
    sources.listSuppliers(),
    sources.listProducts(),
  ]);
  const supplierByRif = new Map(suppliers.map((s) => [s.rif, s.id]));
  const productBySku = new Map(products.map((p) => [p.sku, p.id]));

  let created = 0;
  for (const plan of OPENING_RECEIPTS) {
    const supplierId = supplierByRif.get(plan.supplierRif);
    if (supplierId === undefined) {
      throw new Error(`Demo supplier ${plan.supplierRif} not found for goods receipt seed`);
    }

    const orderDate = addDays(today, -plan.daysAgo);
    const orderLines = plan.lines.map((line) => {
      const productId = productBySku.get(line.sku);
      if (productId === undefined) {
        throw new Error(`Demo product ${line.sku} not found for goods receipt seed`);
      }
      return {
        productId,
        quantity: line.orderedQuantity,
        unitCost: { minorUnits: line.orderedUnitCostMinor, currency: plan.currency },
      };
    });

    const draft = await createPurchaseOrderUseCase(
      deps.orderRepository,
      deps.lookups,
      {
        supplierId,
        currency: plan.currency,
        documentDate: orderDate,
        lines: orderLines,
      },
      today,
    );
    if (!draft.ok) {
      throw new Error(
        `Demo received order ${plan.supplierInvoiceNumber} failed validation: ${JSON.stringify(draft)}`,
      );
    }

    const issuedOrder = await issuePurchaseOrderUseCase(
      {
        db: deps.db,
        repository: deps.orderRepository,
        lookups: deps.lookups,
        exchangeRates: deps.exchangeRates,
      },
      draft.value.order.id,
      today,
    );
    if (!issuedOrder.ok) {
      throw new Error(
        `Demo received order ${plan.supplierInvoiceNumber} failed issue: ${JSON.stringify(issuedOrder)}`,
      );
    }

    const receiptLines = plan.lines.map((line, index) => {
      const poLine = issuedOrder.value.order.lines[index];
      if (poLine === undefined) {
        throw new Error(`Demo order ${plan.supplierInvoiceNumber} lost line ${index}`);
      }
      return {
        purchaseOrderLineId: poLine.id,
        quantity: line.receivedQuantity ?? line.orderedQuantity,
        unitCost: {
          minorUnits: line.receivedUnitCostMinor ?? line.orderedUnitCostMinor,
          currency: plan.currency,
        },
      };
    });

    const receipt = await createGoodsReceiptUseCase(
      deps,
      {
        purchaseOrderId: issuedOrder.value.order.id,
        documentDate: orderDate,
        supplierInvoiceNumber: plan.supplierInvoiceNumber,
        controlNumber: plan.controlNumber,
        lines: receiptLines,
      },
      today,
    );
    if (!receipt.ok) {
      throw new Error(
        `Demo goods receipt ${plan.supplierInvoiceNumber} failed validation: ${JSON.stringify(receipt)}`,
      );
    }

    const issued = await issueGoodsReceiptUseCase(deps, receipt.value.receipt.id, today);
    if (!issued.ok) {
      throw new Error(
        `Demo goods receipt ${plan.supplierInvoiceNumber} failed issue: ${JSON.stringify(issued)}`,
      );
    }
    created += 1;
  }

  return created;
}
