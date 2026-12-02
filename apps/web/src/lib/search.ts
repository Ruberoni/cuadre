import { z } from "zod";

export const pagedSearchSchema = z.object({
  page: z.coerce.number().int().min(1).catch(1),
});

export type PagedSearch = z.infer<typeof pagedSearchSchema>;

export const defaultPagedSearch: PagedSearch = {
  page: 1,
};
