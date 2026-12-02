import { ListOnHandBalancesResponse, ON_HAND_ROLES } from "@cuadre/contracts";
import { type Quantity, quantityToString } from "@cuadre/shared-kernel";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { allowRoles } from "../../../auth/roles.ts";
import {
  forbiddenResponse,
  openApiOptions,
  unauthorizedResponse,
} from "../../../http/api-error.ts";
import type { InventoryRepository } from "../application/inventory-repository.ts";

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
          onHand: quantityToString({ scaled: b.onHandScaled } as Quantity),
        })),
      },
      200,
    );
  });

  return routes;
}
