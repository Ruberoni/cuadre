import { z } from "zod";

export const salesOrdersSearchSchema = z.object({
  page: z.coerce.number().int().min(1).catch(1),
});

export type SalesOrdersSearch = z.infer<typeof salesOrdersSearchSchema>;

export const defaultSalesOrdersSearch: SalesOrdersSearch = { page: 1 };
