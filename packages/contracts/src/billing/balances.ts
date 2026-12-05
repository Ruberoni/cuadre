import { z } from "zod";
import { CurrencySchema, MoneyDto } from "../money.ts";

/**
 * One issued invoice that still has something to collect (`OutstandingBalance` > 0).
 * `total` is the invoice's issued total and `outstandingBalance` the part not yet settled;
 * both are in the invoice's document currency (ADR-005, ADR-013).
 */
export const ReceivableBalance = z.object({
  invoiceId: z.uuid(),
  /** Gapless sequential number, formatted with 8 digits (`00000001`). */
  invoiceNumber: z.string(),
  documentDate: z.string(),
  /** Customer legal name and RIF frozen when the invoice was issued (ADR-013). */
  customerName: z.string(),
  customerRif: z.string(),
  currency: CurrencySchema,
  total: MoneyDto,
  outstandingBalance: MoneyDto,
});
export type ReceivableBalance = z.infer<typeof ReceivableBalance>;

/**
 * One issued goods receipt that still has something to pay (`OutstandingBalance` > 0), with the
 * supplier's own invoice number (GLOSSARY → `SupplierInvoiceNumber`).
 */
export const PayableBalance = z.object({
  goodsReceiptId: z.uuid(),
  supplierInvoiceNumber: z.string(),
  documentDate: z.string(),
  supplierName: z.string(),
  supplierRif: z.string(),
  currency: CurrencySchema,
  total: MoneyDto,
  outstandingBalance: MoneyDto,
});
export type PayableBalance = z.infer<typeof PayableBalance>;

/**
 * `outstandingByCurrency` sums the outstanding balances per currency, never adding USD and VES
 * together (PLAN → Domain rules). Only currencies with at least one open document appear.
 */
export const ListReceivablesResponse = z.object({
  items: z.array(ReceivableBalance),
  outstandingByCurrency: z.array(MoneyDto),
});
export type ListReceivablesResponse = z.infer<typeof ListReceivablesResponse>;

export const ListPayablesResponse = z.object({
  items: z.array(PayableBalance),
  outstandingByCurrency: z.array(MoneyDto),
});
export type ListPayablesResponse = z.infer<typeof ListPayablesResponse>;
