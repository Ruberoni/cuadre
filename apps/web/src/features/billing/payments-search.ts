import { z } from "zod";

export const newPaymentSearchSchema = z.object({
  recepcion: z.string().optional(),
});
