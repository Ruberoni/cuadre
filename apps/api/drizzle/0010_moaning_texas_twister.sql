-- Backfill of the payable balance for goods receipts that were already issued. The totals mirror
-- `computeDocumentTotals` (ADR-005): line total = unit cost * quantity, IVA on the taxable base of
-- each rate (16% general, 8% reduced) with half-away-from-zero rounding. `TAX_RATE_PERCENT` lives in
-- `packages/shared-kernel`; if those percentages change, this one-time migration stays as history.
ALTER TABLE "purchasing"."goods_receipts" ADD COLUMN "outstanding_balance_minor" bigint;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "purchasing"."goods_receipt_lines" AS line
    INNER JOIN "purchasing"."goods_receipts" AS receipt
      ON receipt.id = line.goods_receipt_id AND receipt.status = 'ISSUED'
    LEFT JOIN "catalog"."products" AS product ON product.id = line.product_id
    WHERE product.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot backfill goods receipt balances: an issued receipt line references a missing product';
  END IF;
END $$;--> statement-breakpoint
WITH "line_totals" AS (
  SELECT
    line.goods_receipt_id,
    product.tax_rate,
    ROUND(line.unit_cost_minor * line.quantity) AS line_total
  FROM "purchasing"."goods_receipt_lines" AS line
  INNER JOIN "catalog"."products" AS product ON product.id = line.product_id
),
"receipt_totals" AS (
  SELECT
    goods_receipt_id,
    SUM(line_total) AS subtotal,
    SUM(line_total) FILTER (WHERE tax_rate = 'GENERAL') AS general_base,
    SUM(line_total) FILTER (WHERE tax_rate = 'REDUCED') AS reduced_base
  FROM "line_totals"
  GROUP BY goods_receipt_id
)
UPDATE "purchasing"."goods_receipts" AS receipt
SET "outstanding_balance_minor" = (
  totals.subtotal
  + ROUND(COALESCE(totals.general_base, 0) * 16 / 100)
  + ROUND(COALESCE(totals.reduced_base, 0) * 8 / 100)
)::bigint
FROM "receipt_totals" AS totals
WHERE receipt.id = totals.goods_receipt_id AND receipt.status = 'ISSUED';--> statement-breakpoint
ALTER TABLE "purchasing"."goods_receipts" ADD CONSTRAINT "goods_receipts_outstanding_balance_matches_status" CHECK (("purchasing"."goods_receipts"."status" = 'DRAFT' and "purchasing"."goods_receipts"."outstanding_balance_minor" is null) or ("purchasing"."goods_receipts"."status" = 'ISSUED' and "purchasing"."goods_receipts"."outstanding_balance_minor" is not null and "purchasing"."goods_receipts"."outstanding_balance_minor" >= 0));
