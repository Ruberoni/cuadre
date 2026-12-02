import { addDays, type CalendarDate } from "@cuadre/shared-kernel";
import { createSalesOrderUseCase } from "../application/create-sales-order.ts";
import type { SalesLookups, SalesOrderRepository } from "../application/sales-order-repository.ts";

export type SeedSalesSources = {
  readonly listCustomers: () => Promise<readonly { id: string; rif: string }[]>;
  readonly listProducts: () => Promise<
    readonly { id: string; sku: string; salePrice: { minorUnits: number } }[]
  >;
};

/**
 * Seeds 2 realistic demo draft sales orders through the real use case.
 * Idempotent: skips if any sales orders already exist.
 */
export async function seedSalesOrders(
  repository: SalesOrderRepository,
  lookups: SalesLookups,
  sources: SeedSalesSources,
  today: CalendarDate,
): Promise<number> {
  if ((await repository.count()) > 0) return 0;

  const [customers, products] = await Promise.all([
    sources.listCustomers(),
    sources.listProducts(),
  ]);
  const customerByRif = new Map(customers.map((c) => [c.rif, c.id]));
  const productBySku = new Map(products.map((p) => [p.sku, p]));

  const esquinaId = customerByRif.get("J-40987654-3");
  const progresoId = customerByRif.get("J-30812345-5");
  const harina = productBySku.get("HAR-PAN-1K");
  const atun = productBySku.get("ATU-LAT-170");
  const cafe = productBySku.get("CAF-MOL-250");

  if (!esquinaId || !progresoId || !harina || !atun || !cafe) {
    return 0;
  }

  const drafts = [
    {
      customerId: esquinaId,
      documentDate: today,
      lines: [
        {
          productId: harina.id,
          quantity: "15",
          unitPrice: { minorUnits: harina.salePrice.minorUnits, currency: "USD" },
        },
        {
          productId: atun.id,
          quantity: "10",
          unitPrice: { minorUnits: atun.salePrice.minorUnits, currency: "USD" },
        },
      ],
    },
    {
      customerId: progresoId,
      documentDate: addDays(today, -1),
      lines: [
        {
          productId: cafe.id,
          quantity: "8",
          unitPrice: { minorUnits: cafe.salePrice.minorUnits, currency: "USD" },
        },
      ],
    },
  ];

  let created = 0;
  for (const draft of drafts) {
    const result = await createSalesOrderUseCase(repository, lookups, draft, today);
    if (!result.ok) {
      throw new Error(`Demo sales order failed validation: ${JSON.stringify(result)}`);
    }
    created += 1;
  }

  return created;
}
