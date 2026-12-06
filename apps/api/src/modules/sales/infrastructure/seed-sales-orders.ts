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
 * Seeds 2 realistic demo draft sales orders and 3 issued sales orders (all dated in the past and
 * using products already stocked by `today - 18`) through the real use cases. Idempotent: skips if
 * any sales orders already exist.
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
  const llanosId = customerByRif.get("J-29876543-7");
  const harina = productBySku.get("HAR-PAN-1K");
  const arroz = productBySku.get("ARR-BLA-1K");
  const atun = productBySku.get("ATU-LAT-170");
  const cafe = productBySku.get("CAF-MOL-250");
  const papel = productBySku.get("PAP-HIG-12");

  if (!esquinaId || !progresoId || !llanosId || !harina || !arroz || !atun || !cafe || !papel) {
    return 0;
  }

  const drafts = [
    {
      customerId: esquinaId,
      documentDate: addDays(today, -2),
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

  // Three issued sales orders: oldest two are invoiced (USD + VES), third stays open to invoice.
  const issuedSpecs = [
    {
      customerId: esquinaId,
      documentDate: addDays(today, -12),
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
    {
      customerId: progresoId,
      documentDate: addDays(today, -7),
      lines: [
        {
          productId: arroz.id,
          quantity: "15",
          unitPrice: { minorUnits: arroz.salePrice.minorUnits, currency: "USD" },
        },
        {
          productId: cafe.id,
          quantity: "10",
          unitPrice: { minorUnits: cafe.salePrice.minorUnits, currency: "USD" },
        },
        {
          productId: papel.id,
          quantity: "5",
          unitPrice: { minorUnits: papel.salePrice.minorUnits, currency: "USD" },
        },
      ],
    },
    {
      customerId: llanosId,
      documentDate: addDays(today, -3),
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
  ];

  for (const spec of issuedSpecs) {
    const draft = await createSalesOrderUseCase(repository, lookups, spec, today);
    if (!draft.ok) {
      throw new Error(`Demo issued sales order failed validation: ${JSON.stringify(draft)}`);
    }
    const issued = await issueSalesOrderUseCase(
      { db, repository, lookups, exchangeRates },
      draft.value.order.id,
      today,
    );
    if (!issued.ok) {
      throw new Error(`Demo sales order failed issue: ${JSON.stringify(issued)}`);
    }
    created += 1;
  }

  return created;
}
