import { z } from "zod";

export const newInvoiceSearchSchema = z.object({
  pedido: z.string().optional().catch(undefined),
});
