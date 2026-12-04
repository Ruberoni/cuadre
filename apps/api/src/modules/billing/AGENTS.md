# AGENTS.md — `billing` module

Customer receipts (`Receipt` / Cobro) in `Draft` and `Issued` status (`/receipts`, `/receipts/{id}/issue`). Root rules in [`/AGENTS.md`](../../../../../AGENTS.md) apply; this file only adds what is local.

## Layout

```
domain/           pure rules, no I/O: receipt.ts (use @cuadre/shared-kernel)
application/      one use case per file (create, update, delete, get, list, issue) + repository ports
infrastructure/   receipts.table.ts (Drizzle, schema `billing`), Drizzle repository, idempotent demo seeds
http/             Hono/OpenAPI routes (`/receipts`), DTO mappers, exhaustive error-to-status maps
index.ts          the ONLY public API: createBillingModule({ db, sales, exchangeRates, igtfRatePercent, today }) -> { routes, seed }
```

## Local rules

- **Cross-module lookups & writes (ADR-001, ADR-008):** never query `sales`, `partners`, or `exchange_rates` tables directly. Invoice validation, locking (`FOR UPDATE`), and `outstanding_balance_minor` updates go through `sales` public API ports inside the `issueReceipt` transaction. BCV rate lookup and freezing goes through `exchangeRates.lookupAndFreezeForDate` inside the `issueReceipt` transaction.
- **Receipts (ADR-005, ADR-006, ADR-013):**
  - One receipt settles exactly one `Issued` `Invoice` (`INVOICE_NOT_ISSUED`).
  - `DocumentCurrency` is `USD` or `VES`.
  - `OutstandingBalance` stays in the invoice's currency; a receipt in the other currency converts at the receipt's frozen BCV rate; no exchange-difference entry.
  - `SpecialTaxpayer`: a receipt in foreign currency (`USD`) is charged IGTF (`IGTF_RATE_PERCENT`, default 3%) **on top** of the amount applied (`totalPaid = amount + igtf`); it does not reduce `outstandingBalance`. Receipts in `VES` have `igtf = 0` (`igtfRatePercent = 0`).
  - A receipt cannot apply more than `outstandingBalance` (`RECEIPT_EXCEEDS_BALANCE`). Any failure after freezing the rate rolls back the entire transaction.
- **Roles (`PLAN → Roles`):**
  - Receipts: `admin` and `sales` read and write; `purchasing` and `warehouse` get 403 on every route.
