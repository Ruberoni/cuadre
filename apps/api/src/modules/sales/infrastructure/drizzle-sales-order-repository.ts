import {
  err,
  money,
  ok,
  parseQuantity,
  quantityToString,
  type Rate,
  rateToString,
} from "@cuadre/shared-kernel";
import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import type { Db, DbTransaction } from "../../../db/client.ts";
import type { SalesOrderRepository } from "../application/sales-order-repository.ts";
import {
  reconstituteSalesOrder,
  type StoredSalesOrder,
  type StoredSalesOrderLine,
  type ValidatedDraftSalesOrder,
} from "../domain/sales-order.ts";
import { salesOrderLinesTable, salesOrdersTable } from "./sales-orders.table.ts";

type OrderRow = typeof salesOrdersTable.$inferSelect;
type LineRow = typeof salesOrderLinesTable.$inferSelect;

function toStoredLine(row: LineRow): StoredSalesOrderLine {
  const quantity = parseQuantity(row.quantity, { allowDecimals: true });
  const unitPrice = money(row.unitPriceMinor, "USD");
  if (!quantity.ok || !unitPrice.ok) {
    throw new Error(`Sales order line ${row.id} in the database breaks domain rules`);
  }
  return {
    id: row.id,
    position: row.position,
    productId: row.productId,
    quantity: quantity.value,
    unitPrice: unitPrice.value,
  };
}

function toStoredOrder(row: OrderRow, lines: readonly LineRow[]): StoredSalesOrder {
  const reconstituted = reconstituteSalesOrder({
    id: row.id,
    customerId: row.customerId,
    documentDate: row.documentDate,
    status: row.status,
    frozenRate: row.frozenRate,
    lines: lines.map(toStoredLine),
  });
  if (!reconstituted.ok) {
    throw new Error(`Sales order ${row.id} in the database breaks domain rules`);
  }
  return reconstituted.value;
}

export function createDrizzleSalesOrderRepository(db: Db): SalesOrderRepository {
  return {
    async insert(order: ValidatedDraftSalesOrder) {
      return db.transaction(async (tx) => {
        const [header] = await tx
          .insert(salesOrdersTable)
          .values({
            customerId: order.customerId,
            documentDate: order.documentDate,
            status: "DRAFT",
          })
          .returning();
        if (header === undefined) throw new Error("Insert sales order returned no row");

        const lineRows =
          order.lines.length === 0
            ? []
            : await tx
                .insert(salesOrderLinesTable)
                .values(
                  order.lines.map((line) => ({
                    salesOrderId: header.id,
                    position: line.position,
                    productId: line.productId,
                    quantity: quantityToString(line.quantity),
                    unitPriceMinor: line.unitPrice.minorUnits,
                  })),
                )
                .returning();

        return toStoredOrder(header, lineRows);
      });
    },

    async updateDraft(id: string, order: ValidatedDraftSalesOrder) {
      return db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ status: salesOrdersTable.status })
          .from(salesOrdersTable)
          .where(eq(salesOrdersTable.id, id))
          .limit(1);
        if (existing === undefined) return err("NOT_FOUND");
        if (existing.status !== "DRAFT") return err("DOCUMENT_NOT_DRAFT");

        const [header] = await tx
          .update(salesOrdersTable)
          .set({
            customerId: order.customerId,
            documentDate: order.documentDate,
            updatedAt: new Date(),
          })
          .where(and(eq(salesOrdersTable.id, id), eq(salesOrdersTable.status, "DRAFT")))
          .returning();
        if (header === undefined) return err("DOCUMENT_NOT_DRAFT");

        await tx.delete(salesOrderLinesTable).where(eq(salesOrderLinesTable.salesOrderId, id));

        const lineRows =
          order.lines.length === 0
            ? []
            : await tx
                .insert(salesOrderLinesTable)
                .values(
                  order.lines.map((line) => ({
                    salesOrderId: id,
                    position: line.position,
                    productId: line.productId,
                    quantity: quantityToString(line.quantity),
                    unitPriceMinor: line.unitPrice.minorUnits,
                  })),
                )
                .returning();

        return ok(toStoredOrder(header, lineRows));
      });
    },

    async deleteDraft(id: string) {
      return db.transaction(async (tx) => {
        const [existing] = await tx
          .select({ status: salesOrdersTable.status })
          .from(salesOrdersTable)
          .where(eq(salesOrdersTable.id, id))
          .limit(1);
        if (existing === undefined) return err("NOT_FOUND");
        if (existing.status !== "DRAFT") return err("DOCUMENT_NOT_DRAFT");

        const deleted = await tx
          .delete(salesOrdersTable)
          .where(and(eq(salesOrdersTable.id, id), eq(salesOrdersTable.status, "DRAFT")))
          .returning({ id: salesOrdersTable.id });
        if (deleted.length === 0) return err("DOCUMENT_NOT_DRAFT");
        return ok(true);
      });
    },

    async lockForIssue(id: string, tx: DbTransaction) {
      const [header] = await tx
        .select()
        .from(salesOrdersTable)
        .where(eq(salesOrdersTable.id, id))
        .for("update")
        .limit(1);
      if (header === undefined) return null;

      const lines = await tx
        .select()
        .from(salesOrderLinesTable)
        .where(eq(salesOrderLinesTable.salesOrderId, header.id))
        .orderBy(asc(salesOrderLinesTable.position));

      return toStoredOrder(header, lines);
    },

    async markIssued(id: string, frozenRate: Rate, tx: DbTransaction) {
      const [header] = await tx
        .update(salesOrdersTable)
        .set({
          status: "ISSUED",
          frozenRate: rateToString(frozenRate),
          updatedAt: new Date(),
        })
        .where(and(eq(salesOrdersTable.id, id), eq(salesOrdersTable.status, "DRAFT")))
        .returning();
      if (header === undefined) {
        throw new Error(`Sales order ${id} could not be marked ISSUED (not found or not DRAFT)`);
      }

      const lines = await tx
        .select()
        .from(salesOrderLinesTable)
        .where(eq(salesOrderLinesTable.salesOrderId, header.id))
        .orderBy(asc(salesOrderLinesTable.position));

      return toStoredOrder(header, lines);
    },

    async findById(id: string) {
      const [header] = await db
        .select()
        .from(salesOrdersTable)
        .where(eq(salesOrdersTable.id, id))
        .limit(1);
      if (header === undefined) return null;

      const lines = await db
        .select()
        .from(salesOrderLinesTable)
        .where(eq(salesOrderLinesTable.salesOrderId, id))
        .orderBy(asc(salesOrderLinesTable.position));

      return toStoredOrder(header, lines);
    },

    async list({ page, pageSize }) {
      const [headers, totalRows] = await Promise.all([
        db
          .select()
          .from(salesOrdersTable)
          .orderBy(desc(salesOrdersTable.documentDate), desc(salesOrdersTable.createdAt))
          .limit(pageSize)
          .offset((page - 1) * pageSize),
        db.select({ total: count() }).from(salesOrdersTable),
      ]);

      const orderIds = headers.map((header) => header.id);
      const lines =
        orderIds.length === 0
          ? []
          : await db
              .select()
              .from(salesOrderLinesTable)
              .where(inArray(salesOrderLinesTable.salesOrderId, orderIds))
              .orderBy(asc(salesOrderLinesTable.position));

      const linesByOrder = new Map<string, LineRow[]>();
      for (const line of lines) {
        const list = linesByOrder.get(line.salesOrderId) ?? [];
        list.push(line);
        linesByOrder.set(line.salesOrderId, list);
      }

      return {
        items: headers.map((header) => toStoredOrder(header, linesByOrder.get(header.id) ?? [])),
        total: totalRows[0]?.total ?? 0,
      };
    },

    async count() {
      const [row] = await db.select({ total: count() }).from(salesOrdersTable);
      return row?.total ?? 0;
    },
  };
}
