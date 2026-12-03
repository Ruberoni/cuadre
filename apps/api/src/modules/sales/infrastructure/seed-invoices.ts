import { addDays, type CalendarDate } from "@cuadre/shared-kernel";
import type { Db } from "../../../db/client.ts";
import type { InventoryModule } from "../../inventory/index.ts";
import { createInvoiceUseCase } from "../application/create-invoice.ts";
import type { InvoiceDeps } from "../application/invoice-repository.ts";
import { issueInvoiceUseCase } from "../application/issue-invoice.ts";
import type { IssueSalesOrderExchangeRates } from "../application/issue-sales-order.ts";
import type { SalesOrderRepository } from "../application/sales-order-repository.ts";

/**
 * Seeds 1 issued USD invoice from the oldest issued sales order through the real use cases,
 * leaving the second issued sales order open to invoice in manual/E2E testing. Idempotent: skips
 * if any invoices already exist.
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
  const targetOrder = [...orders].reverse().find((order) => order.status === "ISSUED");
  if (targetOrder === undefined) return 0;

  const draft = await createInvoiceUseCase(
    deps,
    {
      salesOrderId: targetOrder.id,
      currency: "USD",
      documentDate: addDays(today, -2),
    },
    today,
  );
  if (!draft.ok) {
    throw new Error(`Demo invoice failed validation: ${JSON.stringify(draft)}`);
  }

  const issued = await issueInvoiceUseCase(deps, draft.value.invoice.id, today);
  if (!issued.ok) {
    throw new Error(`Demo invoice failed issue: ${JSON.stringify(issued)}`);
  }

  return 1;
}
