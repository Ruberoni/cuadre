# AGENTS.md — `sales` module

Sales orders (`SalesOrder`) in `Draft` and `Issued` status: create, edit, delete, get, list, and issue (`/sales-orders`, `/sales-orders/{id}/issue`). Follows the `purchasing` module layout. Root rules in [`/AGENTS.md`](../../../../../AGENTS.md) apply; this file only adds what is local.

## Layout

```
domain/           pure rules, no I/O: sales-order.ts (uses @cuadre/shared-kernel)
application/      one use case per file (create, update, delete, get, list, issue) + repository ports
infrastructure/   sales-orders.table.ts (Drizzle, schema `sales`), Drizzle repository, idempotent demo seeds
http/             Hono/OpenAPI routes (`/sales-orders`, `/sales-orders/{id}/issue`), DTO mappers, exhaustive error-to-status maps
index.ts          the ONLY public API: createSalesModule({ db, partners, catalog, exchangeRates, today }) -> { routes, seed }
```

## Local rules

- **Cross-module lookups (ADR-001, ADR-008):** never query `partners`, `catalog`, or `exchange_rates` tables directly. Customer validation/enrichment goes through `partners.findCustomerById` / `partners.findCustomersByIds`; product validation/enrichment goes through `catalog.findProductsByIds`; BCV rate lookup and freezing goes through `exchangeRates.lookupAndFreezeForDate` inside the `issueDocument` transaction.
- **Currency & money (ADR-005 as amended 2026-11-17):** sales orders are always priced in USD (the currency is chosen later on the invoice). Line unit prices must be `USD` (`CURRENCY_MISMATCH`) and strictly positive (`NOT_POSITIVE`). Quantities follow `UNIT_ALLOWS_DECIMALS` (`QUANTITY_NOT_WHOLE` / `QUANTITY_TOO_PRECISE`). Line subtotals and IVA per rate are computed via `computeDocumentTotals` (IVA on taxable base of each rate, never per line).
- **Document lifecycle (ADR-013):** `Draft` is editable and deletable with no side effects, may have 0 lines, and does **not** check stock (`frozenRate` is `null`). Issuing (`POST /sales-orders/{id}/issue`) uses `issueDocument` with `FOR UPDATE` row locking: requires at least one line (`EMPTY_DOCUMENT`), `DocumentDate <= today` (`DOCUMENT_DATE_IN_FUTURE`), and a BCV rate on or before `DocumentDate` (`MISSING_EXCHANGE_RATE`), freezes that rate, computes `vesTotalEquivalent`, and transitions to `Issued` without moving stock (stock moves when the invoice is issued). `DocumentDate` defaults to today, may be in the past, never in the future (`DOCUMENT_DATE_IN_FUTURE`). Non-draft documents reject edits, deletes, and re-issuing with `DOCUMENT_NOT_DRAFT` (409).
- **Line-level validation issues:** `FieldIssue.field` uses `lines.<index>.productId`, `lines.<index>.quantity`, and `lines.<index>.unitPrice`.
- **Roles (`PLAN → Roles`):** `admin` and `sales` read and write; `warehouse` reads; `purchasing` gets 403 on every route.
