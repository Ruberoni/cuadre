import { addDays, type CalendarDate } from "@cuadre/shared-kernel";
import type { Db } from "../../../db/client.ts";
import { createPurchaseOrderUseCase } from "../application/create-purchase-order.ts";
import {
  type IssuePurchaseOrderExchangeRates,
  issuePurchaseOrderUseCase,
} from "../application/issue-purchase-order.ts";
import type {
  PurchaseOrderRepository,
  PurchasingLookups,
} from "../application/purchase-order-repository.ts";

export type SeedPurchasingSources = {
  readonly listSuppliers: () => Promise<readonly { id: string; rif: string }[]>;
  readonly listProducts: () => Promise<readonly { id: string; sku: string }[]>;
};

/**
 * Seeds 2 realistic demo draft purchase orders and 1 issued purchase order (with frozen BCV rate)
 * through the real use cases. Idempotent: skips if any purchase orders already exist.
 */
export async function seedPurchaseOrders(
  db: Db,
  repository: PurchaseOrderRepository,
  lookups: PurchasingLookups,
  exchangeRates: IssuePurchaseOrderExchangeRates,
  sources: SeedPurchasingSources,
  today: CalendarDate,
): Promise<number> {
  if ((await repository.count()) > 0) return 0;

  const [suppliers, products] = await Promise.all([
    sources.listSuppliers(),
    sources.listProducts(),
  ]);
  const supplierByRif = new Map(suppliers.map((s) => [s.rif, s.id]));
  const productBySku = new Map(products.map((p) => [p.sku, p.id]));

  const andinaId = supplierByRif.get("J-30123456-1");
  const surId = supplierByRif.get("J-40234567-4");
  const llanosId = supplierByRif.get("J-29876543-7");
  const harinaId = productBySku.get("HAR-PAN-1K");
  const atunId = productBySku.get("ATU-LAT-170");
  const polloId = productBySku.get("POL-FRE-KG");
  const arrozId = productBySku.get("ARR-BLA-1K");
  const cafeId = productBySku.get("CAF-MOL-250");

  if (!andinaId || !surId || !llanosId || !harinaId || !atunId || !polloId || !arrozId || !cafeId) {
    return 0;
  }

  let created = 0;
  const drafts = [
    {
      supplierId: andinaId,
      currency: "USD" as const,
      documentDate: addDays(today, -2),
      lines: [
        {
          productId: harinaId,
          quantity: "100",
          unitCost: { minorUnits: 110, currency: "USD" as const },
        },
        {
          productId: atunId,
          quantity: "50",
          unitCost: { minorUnits: 165, currency: "USD" as const },
        },
      ],
    },
    {
      supplierId: surId,
      currency: "VES" as const,
      documentDate: addDays(today, -1),
      lines: [
        {
          productId: polloId,
          quantity: "12.5",
          unitCost: { minorUnits: 12000, currency: "VES" as const },
        },
      ],
    },
  ];

  for (const draft of drafts) {
    const result = await createPurchaseOrderUseCase(repository, lookups, draft, today);
    if (!result.ok) {
      throw new Error(`Demo purchase order failed validation: ${JSON.stringify(result)}`);
    }
    created += 1;
  }

  // Seed 1 open issued USD purchase order dated 3 days ago so warehouse has an order to receive.
  const issuedDraft = await createPurchaseOrderUseCase(
    repository,
    lookups,
    {
      supplierId: llanosId,
      currency: "USD",
      documentDate: addDays(today, -3),
      lines: [
        {
          productId: arrozId,
          quantity: "40",
          unitCost: { minorUnits: 105, currency: "USD" },
        },
        {
          productId: cafeId,
          quantity: "20",
          unitCost: { minorUnits: 290, currency: "USD" },
        },
      ],
    },
    today,
  );
  if (!issuedDraft.ok) {
    throw new Error(`Demo issued purchase order failed validation: ${JSON.stringify(issuedDraft)}`);
  }
  const issued = await issuePurchaseOrderUseCase(
    { db, repository, lookups, exchangeRates },
    issuedDraft.value.order.id,
    today,
  );
  if (!issued.ok) {
    throw new Error(`Demo purchase order failed issue: ${JSON.stringify(issued)}`);
  }
  created += 1;

  return created;
}
