# AGENTS.md — `billing` module

Customer receipts (`Receipt` / Cobro) and supplier payments (`Payment` / Pago) in `Draft` and `Issued` status (`/receipts`, `/payments`, plus `/receipts/{id}/issue` and `/payments/{id}/issue`). Root rules in [`/AGENTS.md`](../../../../../AGENTS.md) apply; this file only adds what is local.

## Layout

```
domain/           pure rules, no I/O: receipt.ts, payment.ts (use @cuadre/shared-kernel)
application/      one use case per file (create, update, delete, get, list, issue) + repository ports
infrastructure/   receipts.table.ts & payments.table.ts (Drizzle, schema `billing`), Drizzle repositories, idempotent demo seeds
http/             Hono/OpenAPI routes (`/receipts`, `/payments`, `GET /receivables`, `GET /payables`), DTO mappers, exhaustive error-to-status maps
index.ts          the ONLY public API: createBillingModule({ db, sales, purchasing, exchangeRates, igtfRatePercent, today }) -> { routes, seed }
```

## Local rules

- **Cross-module lookups & writes (ADR-001, ADR-008):** never query `sales`, `purchasing`, `partners`, or `exchange_rates` tables directly. Invoice validation, locking (`FOR UPDATE`), and `outstanding_balance_minor` updates go through `sales` public API ports inside the `issueReceipt` transaction. Goods-receipt validation, locking (`FOR UPDATE`), and `outstanding_balance_minor` updates go through `purchasing` public API ports inside the `issuePayment` transaction. BCV rate lookup and freezing goes through `exchangeRates.lookupAndFreezeForDate` inside the issuing transaction.
- **Receipts (ADR-005, ADR-006, ADR-013):**
  - One receipt settles exactly one `Issued` `Invoice` (`INVOICE_NOT_ISSUED`).
  - `DocumentCurrency` is `USD` or `VES`.
  - `OutstandingBalance` stays in the invoice's currency; a receipt in the other currency converts at the receipt's frozen BCV rate; no exchange-difference entry.
  - `SpecialTaxpayer`: a receipt in foreign currency (`USD`) is charged IGTF (`IGTF_RATE_PERCENT`, default 3%) **on top** of the amount applied (`totalPaid = amount + igtf`); it does not reduce `outstandingBalance`. Receipts in `VES` have `igtf = 0` (`igtfRatePercent = 0`).
  - A receipt cannot apply more than `outstandingBalance` (`RECEIPT_EXCEEDS_BALANCE`). Any failure after freezing the rate rolls back the entire transaction.
- **Payments (ADR-005, ADR-006, ADR-013):**
  - One payment settles exactly one `Issued` `GoodsReceipt` (`GOODS_RECEIPT_NOT_ISSUED`); several partial payments are allowed.
  - `DocumentCurrency` is `USD` or `VES`; the amount converts into the goods receipt's currency at the payment's frozen BCV rate.
  - `OutstandingBalance` stays in the goods receipt's currency. **No IGTF** on payments in the MVP (ADR-006).
  - A payment cannot apply more than `outstandingBalance` (`PAYMENT_EXCEEDS_BALANCE`). Any failure after freezing the rate rolls back the entire transaction, including the balance update.
  - `payments.goods_receipt_id` is a logical reference (no cross-schema FK per ADR-001/004).
- **Outstanding balances (`GET /receivables`, `GET /payables`):** issued invoices and goods receipts with `outstanding_balance_minor > 0`, plus totals per currency that never add USD and VES. Each document's `total` is derived as `outstanding_balance_minor + Σ applied_amount_minor` of its issued receipts/payments: exact while this module is the only writer of balances (ADR-013). A future credit note or manual balance correction must revisit it; the integration test pins the derived total against `GET /invoices/{id}` and `GET /goods-receipts/{id}`.
- **Roles (`PLAN → Roles`):**
  - Receipts: `admin` and `sales` read and write; `purchasing` and `warehouse` get 403 on every route.
  - Payments: `admin` and `purchasing` read and write; `sales` and `warehouse` get 403 on every route.
