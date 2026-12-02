import { z } from "zod";
import { ROLES, type Role } from "../auth/session.ts";

/** Who may read on-hand stock balances (PLAN → Roles): every role reads on-hand. */
export const ON_HAND_ROLES: Readonly<Record<"read", readonly Role[]>> = {
  read: ROLES,
};

export const OnHandBalance = z.object({
  productId: z.uuid(),
  /** Canonical dot-decimal string (e.g. `"5"`, `"12.5"`), never a float. */
  onHand: z.string(),
});
export type OnHandBalance = z.infer<typeof OnHandBalance>;

export const ListOnHandBalancesResponse = z.object({
  items: z.array(OnHandBalance),
});
export type ListOnHandBalancesResponse = z.infer<typeof ListOnHandBalancesResponse>;
