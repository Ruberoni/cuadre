import { z } from "zod";

export const newReceiptSearchSchema = z.object({
  factura: z.string().optional(),
});
