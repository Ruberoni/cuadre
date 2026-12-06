import type { CalendarDate } from "@cuadre/shared-kernel";
import type { Db } from "../../../db/client.ts";
import type { InventoryModule } from "../../inventory/index.ts";
import { createInvoiceUseCase } from "../application/create-invoice.ts";
import type { InvoiceDeps } from "../application/invoice-repository.ts";
import { issueInvoiceUseCase } from "../application/issue-invoice.ts";
import type { IssueSalesOrderExchangeRates } from "../application/issue-sales-order.ts";
import type { SalesOrderRepository } from "../application/sales-order-repository.ts";

/**
 * Seeds 2 issued invoices (1 USD from the oldest issued sales order, 1 VES from the second oldest)
 * through the real use cases, leaving the newest issued sales order open to invoice. Idempotent:
 * skips if any invoices already exist.
 */
export async function seedInvoices(
  deps: InvoiceDeps & {
    readonly db: Db;
    readonly exchangeRates: IssueSalesOrderExchangeRates;
    readonly inventory: Pick<InventoryModule, "recordOutboundMovements">;
    readonly orderRepository: SalesOrderRepository;
  },
  today: CalendarDate,
): Promise<number> {
  if ((await deps.repository.count()) > 0) return 0;

  const { items: orders } = await deps.orderRepository.list({ page: 1, pageSize: 25 });
  const issuedOrders = [...orders].reverse().filter((order) => order.status === "ISSUED");
  const currencies: readonly ("USD" | "VES")[] = ["USD", "VES"];

  let created = 0;
  for (const [index, currency] of currencies.entries()) {
    const targetOrder = issuedOrders[index];
    if (targetOrder === undefined) break;

    const draft = await createInvoiceUseCase(
      deps,
      {
        salesOrderId: targetOrder.id,
        currency,
        documentDate: targetOrder.documentDate,
      },
      today,
    );
    if (!draft.ok) {
      throw new Error(`Demo ${currency} invoice failed validation: ${JSON.stringify(draft)}`);
    }

    const issued = await issueInvoiceUseCase(deps, draft.value.invoice.id, today);
    if (!issued.ok) {
      throw new Error(`Demo ${currency} invoice failed issue: ${JSON.stringify(issued)}`);
    }
    created += 1;
  }

  return created;
}
