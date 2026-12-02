import { z } from "zod";
import { MoneyDto } from "./money.ts";

/** Document lifecycle states (ADR-013, GLOSSARY). */
export const DOCUMENT_STATUSES = ["DRAFT", "ISSUED"] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

/** Totals shared by commercial documents: IVA is computed on the taxable base of each rate. */
export const DocumentTotals = z.object({
  subtotal: MoneyDto,
  ivaByRate: z.object({
    general: MoneyDto,
    reduced: MoneyDto,
    exempt: MoneyDto,
  }),
  ivaTotal: MoneyDto,
  total: MoneyDto,
});
export type DocumentTotals = z.infer<typeof DocumentTotals>;
