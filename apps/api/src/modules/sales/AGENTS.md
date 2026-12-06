# AGENTS.md — `sales` module

Sales orders (`SalesOrder`) and invoices (`Invoice`) in `Draft` and `Issued` status (`/sales-orders`, `/sales-orders/{id}/issue`, `/invoices`, `/invoices/{id}/issue`). Follows the `purchasing` module layout. Root rules in [`/AGENTS.md`](../../../../../AGENTS.md) apply; this file only adds what is local.

## Layout

```
domain/           pure rules, no I/O: sales-order.ts, invoice.ts (use @cuadre/shared-kernel)
application/      one use case per file (create, update, delete, get, list, issue) + repository ports
infrastructure/   sales-orders.table.ts, invoices.table.ts (Drizzle, schema `sales`), Drizzle repositories, idempotent demo seeds
http/             Hono/OpenAPI routes (`/sales-orders`, `/invoices`), DTO mappers, exhaustive error-to-status maps
index.ts          the ONLY public API: createSalesModule({ db, partners, catalog, exchangeRates, inventory, business, today }) -> { routes, findInvoiceNumbersByIds, findInvoiceForReceipt, findInvoicesForReceiptsByIds, listIssuedInvoicesForReceipts, listOutstandingInvoices, lockInvoiceForReceipt, updateInvoiceOutstandingBalance, seed }
```

## Local rules

- **Cross-module lookups (ADR-001, ADR-008):** never query `partners`, `catalog`, `exchange_rates`, or `inventory` tables directly. Customer validation/enrichment goes through `partners.findCustomerById` / `partners.findCustomersByIds`; product validation/enrichment goes through `catalog.findProductsByIds`; BCV rate lookup and freezing goes through `exchangeRates.lookupAndFreezeForDate` inside the `issueDocument` transaction; outbound stock deduction goes through `inventory.recordOutboundMovements` inside the `issueInvoice` transaction.
- **Sales orders (ADR-005 as amended 2026-11-17):** always priced in USD. Line unit prices must be `USD` (`CURRENCY_MISMATCH`) and strictly positive (`NOT_POSITIVE`). Issuing freezes the rate and transitions to `Issued` without moving stock.
- **Invoices (ADR-005, ADR-006, ADR-007, ADR-013):** 1:1 with an `Issued` `SalesOrder` (`SALES_ORDER_NOT_ISSUED`, `INVOICE_ALREADY_EXISTS`). `DocumentCurrency` is `USD` or `VES`. USD invoices compute `vesTotalEquivalent` on totals at the frozen rate; VES invoices convert each line's USD unit price at the frozen rate before multiplying by quantity. Invoices never carry IGTF. Issuing in one transaction: freezes rate, deducts stock (`INSUFFICIENT_STOCK` aborts tx without consuming a number), assigns gapless sequential `invoice_number` (formatted 8-digit `00000001`), snapshots `customer_legal_name` and `customer_rif`, and opens `outstanding_balance_minor`.
- **Roles (`PLAN → Roles`):**
  - Sales orders: `admin` and `sales` read and write; `warehouse` reads; `purchasing` gets 403.
  - Invoices: `admin` and `sales` read and write; `purchasing` and `warehouse` get 403 on every route.
