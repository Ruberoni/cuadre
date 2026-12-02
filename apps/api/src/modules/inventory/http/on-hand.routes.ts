import { ListOnHandBalancesResponse, ON_HAND_ROLES } from "@cuadre/contracts";
import { QUANTITY_DECIMALS, QUANTITY_SCALE } from "@cuadre/shared-kernel";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { allowRoles } from "../../../auth/roles.ts";
import {
  forbiddenResponse,
  openApiOptions,
  unauthorizedResponse,
} from "../../../http/api-error.ts";
import type { InventoryRepository } from "../application/inventory-repository.ts";

function scaledToString(scaled: bigint): string {
  const whole = scaled / QUANTITY_SCALE;
  const frac = scaled % QUANTITY_SCALE;
  if (frac === 0n) return whole.toString();
  const fracText = frac.toString().padStart(QUANTITY_DECIMALS, "0").replace(/0+$/, "");
  return `${whole.toString()}.${fracText}`;
}

const listOnHandRoute = createRoute({
  method: "get",
  path: "/inventory/on-hand",
  tags: ["Inventory"],
  middleware: [allowRoles(ON_HAND_ROLES.read)] as const,
  responses: {
    200: {
      description: "Current on-hand stock quantities by product.",
      content: { "application/json": { schema: ListOnHandBalancesResponse } },
    },
    ...unauthorizedResponse,
    ...forbiddenResponse,
  },
});

export function createInventoryRoutes(repository: InventoryRepository): OpenAPIHono {
  const routes = new OpenAPIHono(openApiOptions);

  routes.openapi(listOnHandRoute, async (c) => {
    const balances = await repository.listAllBalances();
    return c.json(
      {
        items: balances.map((b) => ({
          productId: b.productId,
          onHand: scaledToString(b.onHandScaled),
        })),
      },
      200,
    );
  });

  return routes;
}
