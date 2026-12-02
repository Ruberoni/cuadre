import { z } from "zod";

export const newGoodsReceiptSearchSchema = z.object({
  orden: z.string().optional().catch(undefined),
});
