import { ok } from "@cuadre/shared-kernel";
import type { DbTransaction } from "../../../db/client.ts";
import { applyOutboundMovement } from "../domain/stock.ts";
import type {
  InventoryRepository,
  OutboundMovementInput,
  RecordOutboundMovementsResult,
  StockMovementRow,
} from "./inventory-repository.ts";

/**
 * Lowers the stock of every line inside the caller's transaction (ADR-008): it never opens one of
 * its own, so a failure anywhere in the caller leaves no movement behind. Balances are locked in
 * product-id order, so concurrent documents touching the same products cannot deadlock. If any
 * line exceeds on-hand, returns `INSUFFICIENT_STOCK` with the short product's id before writing.
 */
export async function recordOutboundMovementsUseCase(
  repository: InventoryRepository,
  items: readonly OutboundMovementInput[],
  tx: DbTransaction,
): Promise<RecordOutboundMovementsResult> {
  if (items.length === 0) return ok(true);

  const productIds = [...new Set(items.map((item) => item.productId))].sort();
  const balances = await repository.lockBalances(productIds, tx);
  const movements: StockMovementRow[] = [];

  for (const item of items) {
    const current = balances.get(item.productId);
    if (current === undefined) throw new Error(`No stock balance locked for ${item.productId}`);

    const applied = applyOutboundMovement(current, { quantity: item.quantity });
    if (!applied.ok) {
      return { ok: false, error: "INSUFFICIENT_STOCK", productId: item.productId };
    }

    balances.set(item.productId, applied.value.balance);
    movements.push({
      productId: item.productId,
      direction: "OUTBOUND",
      quantityScaled: item.quantity.scaled,
      totalCostUsdMinor: applied.value.totalCostUsd.minorUnits,
      referenceType: item.referenceType,
      referenceId: item.referenceId,
      documentDate: item.documentDate,
    });
  }

  for (const productId of productIds) {
    const balance = balances.get(productId);
    if (balance !== undefined) await repository.saveBalance(balance, tx);
  }
  await repository.insertMovements(movements, tx);
  return ok(true);
}
