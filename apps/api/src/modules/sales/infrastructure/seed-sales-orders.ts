import { addDays, type CalendarDate } from "@cuadre/shared-kernel";
import type { Db } from "../../../db/client.ts";
import { createSalesOrderUseCase } from "../application/create-sales-order.ts";
import {
  type IssueSalesOrderExchangeRates,
  issueSalesOrderUseCase,
} from "../application/issue-sales-order.ts";
import type { SalesLookups, SalesOrderRepository } from "../application/sales-order-repository.ts";

export type SeedSalesSources = {
  readonly listCustomers: () => Promise<readonly { id: string; rif: string }[]>;
  readonly listProducts: () => Promise<
    readonly { id: string; sku: string; salePrice: { minorUnits: number } }[]
  >;
};

/**
 * Seeds 2 realistic demo draft sales orders and 1 issued sales order (with frozen BCV rate)
 * through the real use cases. Idempotent: skips if any sales orders already exist.
 */
export async function seedSalesOrders(
  db: Db,
  repository: SalesOrderRepository,
  lookups: SalesLookups,
  exchangeRates: IssueSalesOrderExchangeRates,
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

  // Seed 1 issued sales order dated 2 days ago so its rate freezes without locking today's rate.
  const issuedDraft = await createSalesOrderUseCase(
    repository,
    lookups,
    {
      customerId: esquinaId,
      documentDate: addDays(today, -2),
      lines: [
        {
          productId: harina.id,
          quantity: "20",
          unitPrice: { minorUnits: harina.salePrice.minorUnits, currency: "USD" },
        },
        {
          productId: atun.id,
          quantity: "10",
          unitPrice: { minorUnits: atun.salePrice.minorUnits, currency: "USD" },
        },
      ],
    },
    today,
  );
  if (!issuedDraft.ok) {
    throw new Error(`Demo issued sales order failed validation: ${JSON.stringify(issuedDraft)}`);
  }
  const issued = await issueSalesOrderUseCase(
    { db, repository, lookups, exchangeRates },
    issuedDraft.value.order.id,
    today,
  );
  if (!issued.ok) {
    throw new Error(`Demo sales order failed issue: ${JSON.stringify(issued)}`);
  }
  created += 1;

  // Seed a second issued sales order so one issued order remains open to invoice after demo invoice seed.
  const secondIssuedDraft = await createSalesOrderUseCase(
    repository,
    lookups,
    {
      customerId: progresoId,
      documentDate: addDays(today, -2),
      lines: [
        {
          productId: harina.id,
          quantity: "10",
          unitPrice: { minorUnits: harina.salePrice.minorUnits, currency: "USD" },
        },
        {
          productId: atun.id,
          quantity: "5",
          unitPrice: { minorUnits: atun.salePrice.minorUnits, currency: "USD" },
        },
      ],
    },
    today,
  );
  if (!secondIssuedDraft.ok) {
    throw new Error(
      `Second demo issued sales order failed validation: ${JSON.stringify(secondIssuedDraft)}`,
    );
  }
  const secondIssued = await issueSalesOrderUseCase(
    { db, repository, lookups, exchangeRates },
    secondIssuedDraft.value.order.id,
    today,
  );
  if (!secondIssued.ok) {
    throw new Error(`Second demo sales order failed issue: ${JSON.stringify(secondIssued)}`);
  }
  created += 1;

  return created;
}
